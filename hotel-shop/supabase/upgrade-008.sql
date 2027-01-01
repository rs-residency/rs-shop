-- Upgrade 008: theme presets and seasonal banner. Safe to run more than once.
alter table public.settings add column if not exists theme       text not null default 'ocean' check (theme in ('ocean','sunset','mint','midnight'));
alter table public.settings add column if not exists banner_text text not null default '';
alter table public.settings add column if not exists banner_from date;
alter table public.settings add column if not exists banner_to   date;
