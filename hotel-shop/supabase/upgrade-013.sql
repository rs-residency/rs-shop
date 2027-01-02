-- Upgrade 013: item names and descriptions in Telugu, Tamil and Hindi. Safe to run more than once.
-- Shape: {"te":{"name":"..","desc":".."},"ta":{..},"hi":{..}}
alter table public.products   add column if not exists i18n jsonb not null default '{}'::jsonb;
alter table public.categories add column if not exists i18n jsonb not null default '{}'::jsonb;
notify pgrst, 'reload schema';
