-- Keep the Render backend awake from Supabase (docs/decisions.md #29).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run. Safe to rerun.
--
-- Render's free tier stops the backend after 15 minutes without requests, and the
-- next visitor waits about a minute for it to start. GitHub's scheduled Action
-- (.github/workflows/keep-awake.yml) turned out to start late and skip runs, so
-- Supabase's own scheduler, which already runs the nightly cleanup, pings the
-- backend's health check every 5 minutes. pg_net sends the request in the
-- background; nothing waits on the answer.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('breaking-bread-keep-awake')
  where exists (select 1 from cron.job where jobname = 'breaking-bread-keep-awake');
select cron.schedule(
  'breaking-bread-keep-awake',
  '*/5 * * * *',  -- every 5 minutes
  $$ select net.http_get('https://breaking-bread-api.onrender.com/api/health', timeout_milliseconds := 60000); $$
);

-- To check it's working (pg_net keeps responses for about 6 hours):
--   select status_code, created from net._http_response order by created desc limit 5;
