-- Shared recipes, favorites, and sync codes (docs/decisions.md #15).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun.
--
-- Only the backend talks to this database, with the project's secret key,
-- which bypasses row level security. RLS is on with no policies, so the
-- public (anon/publishable) key can read or write nothing.

-- Finished extractions, shared by everyone. One row per video
-- (tiktok:<id> or instagram:<code>); pasted text is never stored here.
create table if not exists public.recipes (
  key            text primary key,
  version        integer     not null,  -- app/cache.py CACHE_VERSION
  data           jsonb       not null,  -- recipe, steps, products, macros_total
  title          text        not null,
  creator        text,
  source_url     text        not null,
  favorite_count integer     not null default 0 check (favorite_count >= 0),
  created_at     timestamptz not null default now(),
  last_used_at   timestamptz not null default now()
);
create index if not exists recipes_popular on public.recipes (favorite_count desc, last_used_at desc)
  where favorite_count > 0;

-- One row per browser. No names, emails, or IPs: just a random id and the
-- two-word sync code (e.g. CrispyBasil) that restores it on another device.
create table if not exists public.devices (
  id           uuid        primary key default gen_random_uuid(),
  sync_code    text        not null,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create unique index if not exists devices_sync_code on public.devices (lower(sync_code));

create table if not exists public.favorites (
  device_id  uuid        not null references public.devices (id) on delete cascade,
  recipe_key text        not null references public.recipes (key) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (device_id, recipe_key)
);
create index if not exists favorites_recipe on public.favorites (recipe_key);

-- Keep recipes.favorite_count in step with the favorites table.
create or replace function public.bump_favorite_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update recipes set favorite_count = favorite_count + 1, last_used_at = now() where key = new.recipe_key;
  elsif tg_op = 'DELETE' then
    update recipes set favorite_count = greatest(favorite_count - 1, 0) where key = old.recipe_key;
  end if;
  return null;
end $$;

drop trigger if exists favorites_count on public.favorites;
create trigger favorites_count after insert or delete on public.favorites
  for each row execute function public.bump_favorite_count();

alter table public.recipes   enable row level security;
alter table public.devices   enable row level security;
alter table public.favorites enable row level security;
revoke all on public.recipes, public.devices, public.favorites from anon, authenticated;
-- service_role's access is granted in 0002 (newer projects don't grant it by default).

-- Retention: every night, delete what nobody is using.
-- - Recipes not opened for 30 days that nobody has saved. Saved recipes stay,
--   so the Popular list never loses anything. Demo videos live in committed
--   files (backend/app/fixtures/demo/), so they're never lost either.
-- - Browsers not seen for 30 days that have no favorites.
create extension if not exists pg_cron;

select cron.unschedule('breaking-bread-retention')
  where exists (select 1 from cron.job where jobname = 'breaking-bread-retention');
select cron.schedule(
  'breaking-bread-retention',
  '17 8 * * *',  -- 08:17 UTC daily
  $$
    delete from public.recipes
      where last_used_at < now() - interval '30 days' and favorite_count = 0;
    delete from public.devices d
      where d.last_seen_at < now() - interval '30 days'
        and not exists (select 1 from public.favorites f where f.device_id = d.id);
  $$
);
