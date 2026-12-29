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
