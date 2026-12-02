-- Groceries: share a list by link (docs/decisions.md #28).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun. Only the backend (secret key) reads or writes; RLS on, no policies.

-- One link per browser's list. Anyone with the link can change the list (Sahil's
-- call), without getting the owner's sync code, favorites, or history. Stopping
-- sharing deletes the row, so the old link stops working; sharing again makes a new one.
create table if not exists public.grocery_shares (
  token      text        primary key check (char_length(token) between 16 and 64),
  device_id  uuid        not null unique references public.devices (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.grocery_shares enable row level security;
grant select, insert, update, delete on public.grocery_shares to service_role;

-- Retention: no change. A link goes with its browser when the nightly cleanup
-- removes the device; opening a shared list counts as the owner being seen.
