-- Recipe card pictures: each video's cover image (docs/decisions.md #14).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Safe to rerun. Until it's run, the app keeps working without pictures.

-- Public URL of the stored cover, set by backend/app/thumbnails.py.
alter table public.recipes add column if not exists thumbnail_url text;

-- Public bucket: anyone can view a picture by its URL; only the backend's
-- secret key can add or replace one. Covers are small (usually under 200 KB).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('thumbnails', 'thumbnails', true, 2097152, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do nothing;
