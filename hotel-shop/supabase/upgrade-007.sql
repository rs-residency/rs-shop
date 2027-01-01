-- Upgrade 007: scheduled delivery, featured items, quick notes, ETA, refunds.
-- Run after upgrade-006.sql. Safe to run more than once.
alter table public.orders   add column if not exists deliver_at   timestamptz;
alter table public.orders   add column if not exists refund_id    text;
alter table public.orders   add column if not exists refunded_at  timestamptz;
alter table public.products add column if not exists featured     boolean not null default false;
alter table public.settings add column if not exists quick_notes  text not null default 'No ice,Leave at the door,Knock softly';
alter table public.settings add column if not exists eta_minutes  integer not null default 15 check (eta_minutes between 1 and 240);
