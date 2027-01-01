-- Upgrade 011: put stock back in one atomic step (used by refunds). Safe to run more than once.
create or replace function public.restock_order(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.products p set stock = p.stock + oi.q
  from (select product_id, sum(qty)::int as q from public.order_items where order_id = p_id and product_id is not null group by product_id) oi
  where p.id = oi.product_id;
$$;
revoke all on function public.restock_order(uuid) from public, anon, authenticated;
grant execute on function public.restock_order(uuid) to service_role;
notify pgrst, 'reload schema';
