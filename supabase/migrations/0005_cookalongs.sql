-- Social cook-along: friends cook the same recipe at the same time, each at
-- their own pace, and see each other's progress (docs/decisions.md #20).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun. Only the backend (secret key) reads or writes; RLS on, no policies.

create table if not exists public.cookalongs (
  code        text        primary key check (code ~ '^[A-Z2-9]{6}$'),
  recipe_key  text        not null references public.recipes (key) on delete cascade,
  servings    integer     check (servings between 1 and 24),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '1 day'
);

create table if not exists public.cookalong_members (
  id           uuid        primary key default gen_random_uuid(),
  code         text        not null references public.cookalongs (code) on delete cascade,
  name         text        not null check (char_length(name) between 1 and 30),
  step         integer     not null default 1 check (step >= 1),
  done         boolean     not null default false,
  reaction     text        check (reaction in ('done', 'help', 'nice')),
  reaction_at  timestamptz,
  joined_at    timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists cookalong_members_code on public.cookalong_members (code, joined_at);

alter table public.cookalongs        enable row level security;
alter table public.cookalong_members enable row level security;
grant select, insert, update, delete on public.cookalongs, public.cookalong_members to service_role;

-- Expired rooms (and their members) go away hourly.
select cron.unschedule('breaking-bread-cookalongs')
  where exists (select 1 from cron.job where jobname = 'breaking-bread-cookalongs');
select cron.schedule(
  'breaking-bread-cookalongs',
  '41 * * * *',
  $$ delete from public.cookalongs where expires_at < now(); $$
);
