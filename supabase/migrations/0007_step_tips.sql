-- Step-by-step tips: a cook's tip pinned to one cooking step, shown to later
-- cooks at that step (docs/decisions.md #22).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun. Only the backend (secret key) reads or writes; RLS on, no policies.

create table if not exists public.step_tips (
  id            uuid        primary key default gen_random_uuid(),
  recipe_key    text        not null references public.recipes (key) on delete cascade,
  -- Which version of the recipe's steps `step` refers to (backend STEPS_VERSION).
  -- When the backend rewrites a recipe's steps, it moves each tip to its new step.
  steps_version integer     not null,
  step          integer     not null check (step >= 1),
  device_id     uuid        references public.devices (id) on delete set null,
  name          text        check (name is null or char_length(name) <= 30),
  body          text        not null check (char_length(body) between 3 and 200),
  created_at    timestamptz not null default now()
);
create index if not exists step_tips_recipe on public.step_tips (recipe_key, steps_version, step, created_at desc);
create index if not exists step_tips_device on public.step_tips (device_id, created_at desc);

alter table public.step_tips enable row level security;
grant select, insert, update, delete on public.step_tips to service_role;
