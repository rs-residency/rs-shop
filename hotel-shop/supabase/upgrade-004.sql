-- Upgrade 004: opening hours, meal time slots, room list, staff with limited rights,
-- low-stock alerts and the daily summary. Run after upgrade-003.sql. Safe to run more than once.

-- ---------- Settings ----------
alter table public.settings
  add column if not exists timezone text not null default 'Asia/Kolkata',
  add column if not exists hours_enabled boolean not null default false,
  add column if not exists open_time time not null default '07:00',
  add column if not exists close_time time not null default '23:00',
  add column if not exists open_days text not null default '0123456',      -- 0 = Sunday ... 6 = Saturday
  add column if not exists closed_message text not null default '',
  add column if not exists restrict_rooms boolean not null default false,
  add column if not exists low_stock_alert boolean not null default true,
  add column if not exists low_stock_level integer not null default 5,
  add column if not exists summary_enabled boolean not null default false,
  add column if not exists summary_hour integer not null default 22 check (summary_hour between 0 and 23),
  add column if not exists last_summary_date date;

-- ---------- Time slots (Breakfast, Lunch, Snacks, Dinner ...) ----------
create table if not exists public.time_slots (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  start_time time not null,
  end_time time not null,                       -- may be earlier than start_time to cross midnight
  days text not null default '0123456',
  sort integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.products   add column if not exists slot_id uuid references public.time_slots(id) on delete set null;
alter table public.products   add column if not exists paused boolean not null default false;
alter table public.categories add column if not exists slot_id uuid references public.time_slots(id) on delete set null;

-- ---------- Rooms ----------
create table if not exists public.rooms (
  room text primary key,
  floor text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- Staff ----------
alter table public.admins
  add column if not exists role text not null default 'owner' check (role in ('owner','staff')),
  add column if not exists name text not null default '',
  add column if not exists perms text[] not null default '{}',
  add column if not exists active boolean not null default true,
  add column if not exists created_at timestamptz not null default now();
alter table public.admins enable row level security;     -- no policies: only the server and the functions below can read it

create or replace function public.me() returns public.admins
language sql stable security definer set search_path = public as $$
  select a from public.admins a
   where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and a.active limit 1;
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where active and lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where active and role = 'owner' and lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
-- perms: orders, cancel, delete, stock, products, revenue, rooms, settings. Owners have all of them.
create or replace function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins
                  where active and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
                    and (role = 'owner' or p = any(perms)));
$$;
create or replace function public.my_access() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('email', a.email, 'name', a.name, 'role', a.role,
                           'perms', case when a.role = 'owner' then array['orders','cancel','delete','stock','products','revenue','rooms','settings'] else a.perms end)
    from public.me() a where a.email is not null;
$$;
grant execute on function public.is_admin(), public.is_owner(), public.has_perm(text), public.my_access() to anon, authenticated;
revoke all on function public.me() from public, anon, authenticated;

-- ---------- Security rules by permission ----------
alter table public.time_slots enable row level security;
alter table public.rooms enable row level security;

drop policy if exists "shop reads slots" on public.time_slots;
create policy "shop reads slots" on public.time_slots for select using (active or public.is_admin());
drop policy if exists "admin writes slots" on public.time_slots;
create policy "admin writes slots" on public.time_slots for all using (public.has_perm('products')) with check (public.has_perm('products'));

drop policy if exists "admin reads rooms" on public.rooms;
create policy "admin reads rooms" on public.rooms for select using (public.is_admin());
drop policy if exists "admin writes rooms" on public.rooms;
create policy "admin writes rooms" on public.rooms for all using (public.has_perm('rooms')) with check (public.has_perm('rooms'));

drop policy if exists "admin writes products" on public.products;
create policy "admin writes products" on public.products for all using (public.has_perm('products')) with check (public.has_perm('products'));
drop policy if exists "admin writes categories" on public.categories;
create policy "admin writes categories" on public.categories for all using (public.has_perm('products')) with check (public.has_perm('products'));
drop policy if exists "admin writes settings" on public.settings;
create policy "admin writes settings" on public.settings for all using (public.has_perm('settings')) with check (public.has_perm('settings'));

drop policy if exists "admin reads orders" on public.orders;
create policy "admin reads orders" on public.orders for select using (public.has_perm('orders') or public.has_perm('revenue'));
drop policy if exists "admin reads order items" on public.order_items;
create policy "admin reads order items" on public.order_items for select using (public.has_perm('orders') or public.has_perm('revenue'));
drop policy if exists "admin updates orders" on public.orders;       -- staff change orders only through the functions below
create policy "admin updates orders" on public.orders for update using (public.is_owner()) with check (public.is_owner());
drop policy if exists "admin deletes orders" on public.orders;
create policy "admin deletes orders" on public.orders for delete using (public.has_perm('delete'));

drop policy if exists "admin uploads photos" on storage.objects;
create policy "admin uploads photos" on storage.objects for insert to authenticated with check (bucket_id = 'product-photos' and public.has_perm('products'));
drop policy if exists "admin updates photos" on storage.objects;
create policy "admin updates photos" on storage.objects for update to authenticated using (bucket_id = 'product-photos' and public.has_perm('products'));
drop policy if exists "admin deletes photos" on storage.objects;
create policy "admin deletes photos" on storage.objects for delete to authenticated using (bucket_id = 'product-photos' and public.has_perm('products'));

-- ---------- Narrow functions for staff ----------
create or replace function public.deliver_order(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('orders') then raise exception 'not allowed'; end if;
  update public.orders set status = 'delivered', delivered_at = now() where id = p_id and status = 'paid';
end $$;

create or replace function public.set_order_note(p_id uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('orders') then raise exception 'not allowed'; end if;
  update public.orders set admin_note = left(coalesce(p_note, ''), 500) where id = p_id;
end $$;

-- stock count and the "unavailable right now" switch; needs the stock or products permission
create or replace function public.set_product_flags(p_id uuid, p_stock integer default null, p_paused boolean default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.has_perm('stock') or public.has_perm('products')) then raise exception 'not allowed'; end if;
  update public.products set stock = coalesce(greatest(p_stock, 0), stock), paused = coalesce(p_paused, paused) where id = p_id;
end $$;

create or replace function public.cancel_order(p_id uuid, p_restock boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('cancel') then raise exception 'not allowed'; end if;
  update public.orders set status = 'cancelled' where id = p_id and status in ('paid','delivered');
  if not found then return; end if;
  if p_restock then
    update public.products p set stock = p.stock + oi.qty
      from public.order_items oi where oi.order_id = p_id and oi.product_id = p.id;
  end if;
end $$;

-- the shop asks this when a guest types a room by hand
create or replace function public.room_ok(p_room text) returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce((select restrict_rooms from public.settings where id = 1), false)
      or exists (select 1 from public.rooms where active and lower(room) = lower(trim(p_room)));
$$;

revoke all on function public.deliver_order(uuid), public.set_order_note(uuid, text), public.set_product_flags(uuid, integer, boolean),
  public.cancel_order(uuid, boolean) from public, anon;
grant execute on function public.deliver_order(uuid), public.set_order_note(uuid, text), public.set_product_flags(uuid, integer, boolean),
  public.cancel_order(uuid, boolean) to authenticated;
grant execute on function public.room_ok(text) to anon, authenticated;

-- ---------- Sample slots (edit or delete them in Admin > Settings) ----------
insert into public.time_slots (name, start_time, end_time, sort)
select * from (values ('Breakfast','06:30'::time,'11:00'::time,1), ('Lunch','12:00'::time,'15:30'::time,2),
                      ('Snacks','16:00'::time,'19:00'::time,3), ('Dinner','19:00'::time,'23:00'::time,4)) v(a,b,c,d)
where not exists (select 1 from public.time_slots);
