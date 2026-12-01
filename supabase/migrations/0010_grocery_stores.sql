-- Groceries by store: the store each browser buys an item at (docs/decisions.md #26, GitHub issue #53).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun. Only the backend (secret key) reads or writes; RLS on, no policies.

-- One row per item name a browser has picked a store for, so the item lands at
-- that store again the next time it's on the list (a new week, the same recipe).
create table if not exists public.grocery_store_prefs (
  device_id  uuid        not null references public.devices (id) on delete cascade,
  -- The item's name, lowercased with single spaces ("chicken breast").
  item_name  text        not null check (char_length(item_name) between 1 and 200),
  store      text        not null check (char_length(store) between 1 and 40),
  updated_at timestamptz not null default now(),
  primary key (device_id, item_name)
);

alter table public.grocery_store_prefs enable row level security;
grant select, insert, update, delete on public.grocery_store_prefs to service_role;

-- Retention: no change. Store picks go with the browser when the nightly cleanup
-- removes a device unseen for 30 days with no favorites or history.
