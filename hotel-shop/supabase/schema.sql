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
