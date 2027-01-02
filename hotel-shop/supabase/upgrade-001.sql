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
