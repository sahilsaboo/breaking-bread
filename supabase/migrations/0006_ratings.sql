-- Star ratings after cooking, for the Dish of the week (docs/decisions.md #21).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun. Only the backend (secret key) reads or writes; RLS on, no policies.

-- One rating per browser (favorites device) per recipe; rating again replaces it.
create table if not exists public.ratings (
  device_id  uuid        not null references public.devices (id) on delete cascade,
  recipe_key text        not null references public.recipes (key) on delete cascade,
  stars      integer     not null check (stars between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (device_id, recipe_key)
);
-- Dish of the week reads the ratings given since Monday.
create index if not exists ratings_updated on public.ratings (updated_at desc);

alter table public.ratings enable row level security;
grant select, insert, update, delete on public.ratings to service_role;
