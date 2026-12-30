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
