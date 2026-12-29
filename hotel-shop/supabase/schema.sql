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
