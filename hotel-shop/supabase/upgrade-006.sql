-- Upgrade 006: feature switches. Run after upgrade-005.sql. Safe to run more than once.
-- features is a list like {"tracking": false}. A feature that is missing from the list is ON.
alter table public.settings add column if not exists features jsonb not null default '{}'::jsonb;
