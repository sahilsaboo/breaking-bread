-- Groceries: one shopping list per browser (docs/decisions.md #25, GitHub issue #52).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun. Only the backend (secret key) reads or writes; RLS on, no policies.

create table if not exists public.grocery_items (
  id           uuid        primary key default gen_random_uuid(),
  device_id    uuid        not null references public.devices (id) on delete cascade,
  -- 'week' (My week), 'recipe:<key>' (one recipe), or 'extra' (typed in).
  source       text        not null,
  source_title text,
  -- Which ingredient this is within its source, so re-sending a source keeps check-offs.
  item_key     text        not null,
  name         text        not null check (char_length(name) between 1 and 200),
  -- What to buy and its price source (store_id, store_name, price_type); null for extras.
  product      jsonb,
  packages     integer,
  line_total   numeric(10, 2),
  recipes      jsonb       not null default '[]'::jsonb,
  position     integer     not null default 0,
  checked      boolean     not null default false,
  -- Store the user plans to buy it at, for splitting the list by store (issue #53).
  store        text        check (store is null or char_length(store) <= 40),
  created_at   timestamptz not null default now(),
  unique (device_id, source, item_key)
);
create index if not exists grocery_items_device on public.grocery_items (device_id, created_at, position);

alter table public.grocery_items enable row level security;
grant select, insert, update, delete on public.grocery_items to service_role;

-- Retention: no change. A browser's list goes with it when the nightly cleanup
-- removes a device unseen for 30 days with no favorites or history; opening the
-- list counts as being seen.
