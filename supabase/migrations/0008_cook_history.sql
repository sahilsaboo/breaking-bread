-- Cooking history: the dishes a browser cooked, with dates (docs/decisions.md #23).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun. Only the backend (secret key) reads or writes; RLS on, no policies.

-- One row per finished cook ("You cooked it!"), under the browser's favorites device.
create table if not exists public.cooks (
  id         uuid        primary key default gen_random_uuid(),
  device_id  uuid        not null references public.devices (id) on delete cascade,
  recipe_key text        not null references public.recipes (key) on delete cascade,
  servings   integer     check (servings is null or servings between 1 and 24),
  cooked_at  timestamptz not null default now()
);
create index if not exists cooks_device on public.cooks (device_id, cooked_at desc);
create index if not exists cooks_recipe on public.cooks (recipe_key);

alter table public.cooks enable row level security;
grant select, insert, update, delete on public.cooks to service_role;

-- Nightly cleanup: keep recipes that are in someone's history (as well as saved
-- or commented ones), and browsers with a history (as well as ones with favorites).
select cron.unschedule('breaking-bread-retention')
  where exists (select 1 from cron.job where jobname = 'breaking-bread-retention');
select cron.schedule(
  'breaking-bread-retention',
  '17 8 * * *',  -- 08:17 UTC daily
  $$
    delete from public.recipes r
      where r.last_used_at < now() - interval '30 days' and r.favorite_count = 0
        and not exists (select 1 from public.comments c where c.recipe_key = r.key)
        and not exists (select 1 from public.cooks k where k.recipe_key = r.key);
    delete from public.devices d
      where d.last_seen_at < now() - interval '30 days'
        and not exists (select 1 from public.favorites f where f.device_id = d.id)
        and not exists (select 1 from public.cooks k where k.device_id = d.id);
  $$
);
