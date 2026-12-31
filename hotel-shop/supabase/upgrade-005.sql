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
revoke all on table public.coupons from anon;
grant select, insert, update, delete on table public.coupons to authenticated;
grant all on table public.coupons to service_role;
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
