-- Recipe comments: what cooks learned or did differently (docs/decisions.md #18).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun. Only the backend (secret key) reads or writes; RLS on, no policies.

create table if not exists public.comments (
  id          uuid        primary key default gen_random_uuid(),
  recipe_key  text        not null references public.recipes (key) on delete cascade,
  -- Who can delete it. Kept as null if the device is cleaned up.
  device_id   uuid        references public.devices (id) on delete set null,
  name        text        check (name is null or char_length(name) <= 30),
  body        text        not null check (char_length(body) between 3 and 500),
  created_at  timestamptz not null default now()
);
create index if not exists comments_recipe on public.comments (recipe_key, created_at desc);
create index if not exists comments_device on public.comments (device_id, created_at desc);

alter table public.comments enable row level security;
grant select, insert, update, delete on public.comments to service_role;

-- Keep recipes that have comments, like recipes someone saved.
select cron.unschedule('breaking-bread-retention')
  where exists (select 1 from cron.job where jobname = 'breaking-bread-retention');
select cron.schedule(
  'breaking-bread-retention',
  '17 8 * * *',  -- 08:17 UTC daily
  $$
    delete from public.recipes r
      where r.last_used_at < now() - interval '30 days' and r.favorite_count = 0
        and not exists (select 1 from public.comments c where c.recipe_key = r.key);
    delete from public.devices d
      where d.last_seen_at < now() - interval '30 days'
        and not exists (select 1 from public.favorites f where f.device_id = d.id);
  $$
);
