-- Upgrade 010: explicit table permissions (newer Supabase projects do not grant them by default),
-- and let the shop see which categories are hidden so it can hide their items. Safe to run more than once.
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
