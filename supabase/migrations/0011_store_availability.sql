-- Groceries: does a store likely carry an item? (docs/decisions.md #27, GitHub issue #53)
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun. Only the backend (secret key) reads or writes; RLS on, no policies.

-- Claude's guess per item and store, shared by every browser: whether a store
-- carries an item doesn't depend on who asks, so each pair is asked about once.
-- There is no store inventory data yet (decision #1), so these are estimates and
-- the page says so.
create table if not exists public.store_availability (
  -- The item's name, lowercased with single spaces ("chicken breast").
  item_name  text        not null check (char_length(item_name) between 1 and 200),
  -- The store's name, lowercased ("trader joe's").
  store      text        not null check (char_length(store) between 1 and 40),
  carries    text        not null check (carries in ('likely', 'unlikely', 'unsure')),
  -- A few words on why, shown when it's unlikely ("usually no fresh fish counter").
  note       text        check (note is null or char_length(note) <= 120),
  -- Bumped when the prompt changes, so older guesses are asked again.
  version    integer     not null,
  checked_at timestamptz not null default now(),
  primary key (item_name, store)
);

alter table public.store_availability enable row level security;
grant select, insert, update, delete on public.store_availability to service_role;

-- Retention: none needed. One short row per item and store, shared by everyone.
