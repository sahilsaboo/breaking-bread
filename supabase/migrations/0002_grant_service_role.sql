-- Give the backend's role access to the tables (docs/decisions.md #15).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun.
--
-- Newer Supabase projects don't grant table access to service_role (the role
-- behind the secret key) automatically, so 0001's tables answered every
-- backend request with "permission denied" (403). The public anon and
-- authenticated roles still get nothing.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.recipes, public.devices, public.favorites to service_role;
