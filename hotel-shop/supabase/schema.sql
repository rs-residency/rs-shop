-- Run this whole file once in Supabase: SQL Editor > New query > paste > Run.

-- ---------- Tables ----------
create table if not exists public.admins (
  email text primary key
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  category text not null default 'Cool drinks',
  price integer not null check (price >= 0),          -- rupees
  stock integer not null default 0 check (stock >= 0),
  image_url text,
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no bigint generated always as identity,
  status text not null default 'pending' check (status in ('pending','paid','delivered','cancelled')),
  customer_name text not null,
  phone text not null,
  room text not null,
  note text not null default '',
  total integer not null check (total >= 0),           -- rupees
  razorpay_order_id text unique,
  razorpay_payment_id text,
  wa_status text,                                      -- 'sent' or 'failed: reason'
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  delivered_at timestamptz
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null,
  price integer not null,
  qty integer not null check (qty > 0)
);

create index if not exists orders_status_created on public.orders (status, created_at desc);
create index if not exists order_items_order on public.order_items (order_id);

-- ---------- Admin check ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- ---------- Mark paid + reduce stock (called only by the server) ----------
create or replace function public.mark_order_paid(p_rzp_order text, p_payment text)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  update public.orders
     set status = 'paid', razorpay_payment_id = p_payment, paid_at = now()
   where razorpay_order_id = p_rzp_order and status = 'pending'
  returning * into o;
  if not found then
    return null;            -- already processed (prevents double stock cut and double WhatsApp)
  end if;
  update public.products p
     set stock = greatest(p.stock - oi.qty, 0)
    from public.order_items oi
   where oi.order_id = o.id and oi.product_id = p.id;
  return o;
end $$;

revoke all on function public.mark_order_paid(text, text) from public, anon, authenticated;
grant execute on function public.mark_order_paid(text, text) to service_role;

-- ---------- Row level security ----------
alter table public.admins enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

drop policy if exists "shop reads active products" on public.products;
create policy "shop reads active products" on public.products
  for select using (active = true or public.is_admin());

drop policy if exists "admin writes products" on public.products;
create policy "admin writes products" on public.products
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin reads orders" on public.orders;
create policy "admin reads orders" on public.orders
  for select using (public.is_admin());

drop policy if exists "admin updates orders" on public.orders;
create policy "admin updates orders" on public.orders
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin reads order items" on public.order_items;
create policy "admin reads order items" on public.order_items
  for select using (public.is_admin());

-- admins table has no policies: nobody can read it from the browser.

-- ---------- Photo storage ----------
insert into storage.buckets (id, name, public)
values ('product-photos', 'product-photos', true)
on conflict (id) do nothing;

drop policy if exists "admin uploads photos" on storage.objects;
create policy "admin uploads photos" on storage.objects
  for insert to authenticated with check (bucket_id = 'product-photos' and public.is_admin());

drop policy if exists "admin updates photos" on storage.objects;
create policy "admin updates photos" on storage.objects
  for update to authenticated using (bucket_id = 'product-photos' and public.is_admin());

drop policy if exists "admin deletes photos" on storage.objects;
create policy "admin deletes photos" on storage.objects
  for delete to authenticated using (bucket_id = 'product-photos' and public.is_admin());

-- ---------- Your admin login ----------
-- 1) Supabase > Authentication > Users > Add user (tick "Auto confirm user").
-- 2) Replace the email below with that same email and run this line:
-- insert into public.admins (email) values ('you@example.com');

-- ---------- Sample products (delete or edit later in the admin page) ----------
insert into public.products (name, description, category, price, stock, sort) values
  ('Cola 750 ml', 'Chilled cola, 750 ml bottle.', 'Cool drinks', 45, 24, 1),
  ('Lemon soda 600 ml', 'Sparkling lemon drink, served cold.', 'Cool drinks', 40, 24, 2),
  ('Orange drink 600 ml', 'Orange flavoured soft drink.', 'Cool drinks', 40, 18, 3),
  ('Mineral water 1 L', 'Packaged drinking water.', 'Cool drinks', 20, 48, 4),
  ('Toothpaste 100 g', 'Fluoride toothpaste, 100 g tube.', 'Paste & brush', 60, 20, 5),
  ('Toothbrush medium', 'Soft grip toothbrush, medium bristles.', 'Paste & brush', 30, 30, 6),
  ('Travel brush + paste set', 'Toothbrush with a small paste tube, ready for travel.', 'Paste & brush', 55, 15, 7)
on conflict do nothing;
-- Upgrade 001: product details, categories, store settings, optional name/phone.
-- If you already ran schema.sql earlier, run ONLY this file (SQL Editor > New query > paste > Run).
-- Safe to run more than once.

alter table public.products add column if not exists details text not null default '';
alter table public.products add column if not exists unit text not null default '';

-- name and phone are optional now
alter table public.orders alter column phone set default '';
alter table public.orders alter column customer_name set default 'Guest';

-- ---------- Categories ----------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.categories (name, sort)
select category, coalesce(min(sort), 0) from public.products group by category
on conflict (name) do nothing;

-- ---------- Store settings (one row) ----------
create table if not exists public.settings (
  id integer primary key default 1 check (id = 1),
  hotel_name text not null default 'RS Hotels',
  store_name text not null default 'RS Hotels Shop',
  tagline text not null default 'Cold drinks and daily essentials, delivered to your room.',
  phone text not null default '',
  email text not null default '',
  address text not null default '',
  support_hours text not null default '',
  announcement text not null default '',
  accepting_orders boolean not null default true,
  min_order integer not null default 0,
  accent text not null default '#0071e3',
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;

-- ---------- Security rules ----------
alter table public.categories enable row level security;
alter table public.settings enable row level security;

drop policy if exists "shop reads categories" on public.categories;
create policy "shop reads categories" on public.categories
  for select using (active = true or public.is_admin());

drop policy if exists "admin writes categories" on public.categories;
create policy "admin writes categories" on public.categories
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "everyone reads settings" on public.settings;
create policy "everyone reads settings" on public.settings
  for select using (true);

drop policy if exists "admin writes settings" on public.settings;
create policy "admin writes settings" on public.settings
  for all using (public.is_admin()) with check (public.is_admin());
-- Upgrade 002: receipts (GSTIN), category on order lines, staff notes, delete and cancel for admins.
-- Run after upgrade-001.sql (SQL Editor > New query > paste > Run). Safe to run more than once.

alter table public.settings add column if not exists gstin text not null default '';
alter table public.order_items add column if not exists category text;
alter table public.orders add column if not exists admin_note text not null default '';

-- fill the category on old order lines so the overview can filter them
update public.order_items oi set category = p.category
  from public.products p where oi.product_id = p.id and oi.category is null;

-- admins may delete orders (their lines are deleted with them)
drop policy if exists "admin deletes orders" on public.orders;
create policy "admin deletes orders" on public.orders for delete using (public.is_admin());

-- cancel an order, optionally putting the items back in stock
create or replace function public.cancel_order(p_id uuid, p_restock boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.orders set status = 'cancelled' where id = p_id and status in ('paid','delivered');
  if not found then return; end if;
  if p_restock then
    update public.products p set stock = p.stock + oi.qty
      from public.order_items oi where oi.order_id = p_id and oi.product_id = p.id;
  end if;
end $$;
revoke all on function public.cancel_order(uuid, boolean) from public, anon;
grant execute on function public.cancel_order(uuid, boolean) to authenticated;
-- Upgrade 003: flag an order when two guests paid for the last item at the same time.
-- Run after upgrade-002.sql. Safe to run more than once.
create or replace function public.mark_order_paid(p_rzp_order text, p_payment text)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare o public.orders; short boolean;
begin
  update public.orders
     set status = 'paid', razorpay_payment_id = p_payment, paid_at = now()
   where razorpay_order_id = p_rzp_order and status = 'pending'
  returning * into o;
  if not found then
    return null;            -- already processed (prevents double stock cut and double WhatsApp)
  end if;
  select exists (select 1 from public.order_items oi join public.products p on p.id = oi.product_id
                  where oi.order_id = o.id and p.stock < oi.qty) into short;
  update public.products p
     set stock = greatest(p.stock - oi.qty, 0)
    from public.order_items oi
   where oi.order_id = o.id and oi.product_id = p.id;
  if short then
    update public.orders
       set admin_note = trim(admin_note || ' STOCK WAS SHORT when this was paid. Check the items and refund if you cannot deliver.')
     where id = o.id returning * into o;
  end if;
  return o;
end $$;
revoke all on function public.mark_order_paid(text, text) from public, anon, authenticated;
grant execute on function public.mark_order_paid(text, text) to service_role;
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
-- Upgrade 005: live order tracking, guest ratings, coupons. Run after upgrade-004.sql. Safe to run more than once.

alter table public.orders
  add column if not exists stage text not null default 'received' check (stage in ('received','preparing','on_the_way','delivered')),
  add column if not exists rating integer check (rating between 1 and 5),
  add column if not exists feedback text,
  add column if not exists discount integer not null default 0,
  add column if not exists coupon text;

-- ---------- Coupons ----------
create table if not exists public.coupons (
  code text primary key,
  kind text not null check (kind in ('percent','flat')),
  value integer not null check (value > 0),
  max_discount integer,                         -- cap for percent coupons (rupees), optional
  min_order integer not null default 0,
  uses_limit integer,                           -- null = unlimited
  used integer not null default 0,
  expires_at timestamptz,
  note text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.coupons enable row level security;       -- guests never read this table; the server checks codes
drop policy if exists "admin reads coupons" on public.coupons;
create policy "admin reads coupons" on public.coupons for select using (public.has_perm('products'));
drop policy if exists "admin writes coupons" on public.coupons;
create policy "admin writes coupons" on public.coupons for all using (public.has_perm('products')) with check (public.has_perm('products'));

-- ---------- Paid: cut stock, flag shortages, count the coupon use ----------
create or replace function public.mark_order_paid(p_rzp_order text, p_payment text)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare o public.orders; short boolean;
begin
  update public.orders
     set status = 'paid', razorpay_payment_id = p_payment, paid_at = now(), stage = 'received'
   where razorpay_order_id = p_rzp_order and status = 'pending'
  returning * into o;
  if not found then return null; end if;
  select exists (select 1 from public.order_items oi join public.products p on p.id = oi.product_id
                  where oi.order_id = o.id and p.stock < oi.qty) into short;
  update public.products p set stock = greatest(p.stock - oi.qty, 0)
    from public.order_items oi where oi.order_id = o.id and oi.product_id = p.id;
  if o.coupon is not null then update public.coupons set used = used + 1 where code = o.coupon; end if;
  if short then
    update public.orders
       set admin_note = trim(admin_note || ' STOCK WAS SHORT when this was paid. Check the items and refund if you cannot deliver.')
     where id = o.id returning * into o;
  end if;
  return o;
end $$;
revoke all on function public.mark_order_paid(text, text) from public, anon, authenticated;
grant execute on function public.mark_order_paid(text, text) to service_role;

-- ---------- Staff move an order along: received > preparing > on the way > delivered ----------
create or replace function public.set_order_stage(p_id uuid, p_stage text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('orders') then raise exception 'not allowed'; end if;
  if p_stage not in ('received','preparing','on_the_way','delivered') then raise exception 'bad stage'; end if;
  if p_stage = 'delivered' then
    update public.orders set stage = 'delivered', status = 'delivered', delivered_at = now() where id = p_id and status = 'paid';
  else
    update public.orders set stage = p_stage where id = p_id and status = 'paid';
  end if;
end $$;
revoke all on function public.set_order_stage(uuid, text) from public, anon;
grant execute on function public.set_order_stage(uuid, text) to authenticated;

create or replace function public.deliver_order(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('orders') then raise exception 'not allowed'; end if;
  update public.orders set status = 'delivered', stage = 'delivered', delivered_at = now() where id = p_id and status = 'paid';
end $$;
-- Upgrade 006: feature switches. Run after upgrade-005.sql. Safe to run more than once.
-- features is a list like {"tracking": false}. A feature that is missing from the list is ON.
alter table public.settings add column if not exists features jsonb not null default '{}'::jsonb;

-- ===== Upgrade 007 =====
-- Upgrade 007: scheduled delivery, featured items, quick notes, ETA, refunds.
-- Run after upgrade-006.sql. Safe to run more than once.
alter table public.orders   add column if not exists deliver_at   timestamptz;
alter table public.orders   add column if not exists refund_id    text;
alter table public.orders   add column if not exists refunded_at  timestamptz;
alter table public.products add column if not exists featured     boolean not null default false;
alter table public.settings add column if not exists quick_notes  text not null default 'No ice,Leave at the door,Knock softly';
alter table public.settings add column if not exists eta_minutes  integer not null default 15 check (eta_minutes between 1 and 240);

-- Upgrade 008
alter table public.settings add column if not exists theme       text not null default 'ocean' check (theme in ('ocean','sunset','mint','midnight'));
alter table public.settings add column if not exists banner_text text not null default '';
alter table public.settings add column if not exists banner_from date;
alter table public.settings add column if not exists banner_to   date;

-- Upgrade 010
-- Row level security still decides what each person can actually read or change.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.products, public.categories, public.settings, public.time_slots, public.rooms to anon;
grant select, insert, update, delete on public.products, public.categories, public.settings, public.time_slots, public.rooms,
  public.coupons, public.orders, public.order_items, public.admins to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
-- guests may read every category row (names are not secret); the shop hides the inactive ones
drop policy if exists "shop reads categories" on public.categories;
create policy "shop reads categories" on public.categories for select using (true);
notify pgrst, 'reload schema';

-- Upgrade 011
create or replace function public.restock_order(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.products p set stock = p.stock + oi.q
  from (select product_id, sum(qty)::int as q from public.order_items where order_id = p_id and product_id is not null group by product_id) oi
  where p.id = oi.product_id;
$$;
revoke all on function public.restock_order(uuid) from public, anon, authenticated;
grant execute on function public.restock_order(uuid) to service_role;
notify pgrst, 'reload schema';

-- Upgrade 013: item translations
-- Shape: {"te":{"name":"..","desc":".."},"ta":{..},"hi":{..}}
alter table public.products   add column if not exists i18n jsonb not null default '{}'::jsonb;
alter table public.categories add column if not exists i18n jsonb not null default '{}'::jsonb;
notify pgrst, 'reload schema';
