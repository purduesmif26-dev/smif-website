-- Move the cron hook secret out of cron.job and into Supabase Vault.
-- Project jtbqmipikzrjnlxxgpjj. RUN MANUALLY in the Supabase SQL Editor. Nothing
-- in the app or CI runs this file.
--
-- Why: all three jobs (refresh-quotes, refresh-etf-weights, compute-risk) carry
-- REFRESH_HOOK_SECRET as a literal inside their command text, so anyone with
-- dashboard or SQL access, or a pg_dump, can read it from cron.job. After this
-- script the commands read the secret from vault.decrypted_secrets at run time
-- and cron.job holds no secret.
--
-- ROTATE THE SECRET while you do this. The old value has been sitting in
-- cron.job in plain text, so treat it as exposed:
--   1. Generate a new value:  openssl rand -hex 32
--   2. Put it in Vercel: Settings, Environment Variables, REFRESH_HOOK_SECRET
--      (Production), then redeploy so the hooks see it.
--   3. Replace <NEW_REFRESH_HOOK_SECRET> below with the same value and run this
--      whole file. Between steps 2 and 3 the jobs will 401; do it between runs
--      (runs are at 12:00-12:30 and 16:00-16:30 UTC, Tuesday to Saturday).
--   4. Never commit the real value. This file must keep the placeholder.
--
-- Idempotent: re-running updates the Vault secret and re-creates each job with
-- the same name, schedule and URL as the runbooks in this folder.
-- Requires the vault (supabase_vault), pg_cron and pg_net extensions, all enabled
-- by default on Supabase projects.

-- 1) Store or update the secret in Vault.
do $$
declare existing uuid;
begin
  select id into existing from vault.secrets where name = 'refresh_hook_secret';
  if existing is null then
    perform vault.create_secret(
      '<NEW_REFRESH_HOOK_SECRET>',
      'refresh_hook_secret',
      'x-refresh-secret for the /api/public/hooks/* cron jobs (must equal Vercel REFRESH_HOOK_SECRET)'
    );
  else
    perform vault.update_secret(existing, '<NEW_REFRESH_HOOK_SECRET>');
  end if;
end $$;

-- Guard: refuse to schedule jobs while the placeholder is still in place.
do $$
begin
  if (select decrypted_secret from vault.decrypted_secrets where name = 'refresh_hook_secret')
     = '<NEW_REFRESH_HOOK_SECRET>' then
    raise exception 'Replace <NEW_REFRESH_HOOK_SECRET> with the real secret before running this file';
  end if;
end $$;

-- 2) Remove the existing jobs (by name and by URL, as the other runbooks do).
do $$
declare j record;
begin
  for j in
    select jobid from cron.job
    where jobname in ('refresh-quotes', 'refresh-etf-weights', 'compute-risk')
       or command ilike '%/api/public/hooks/refresh-quotes%'
       or command ilike '%/api/public/hooks/refresh-etf-weights%'
       or command ilike '%/api/public/hooks/compute-risk%'
  loop
    perform cron.unschedule(j.jobid);
  end loop;
end $$;

-- 3) Re-create them, reading the secret from Vault when each run starts.
--    Schedules match reschedule-crons.sql: the morning after each session,
--    Tuesday to Saturday, with a second run as the retry.
select cron.schedule(
  'refresh-quotes',
  '0 12,16 * * 2-6',
  $job$
  select net.http_post(
    url     := 'https://www.purduesmif.org/api/public/hooks/refresh-quotes',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-refresh-secret',
                 (select decrypted_secret from vault.decrypted_secrets where name = 'refresh_hook_secret')
               ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $job$
);

select cron.schedule(
  'refresh-etf-weights',
  '15 12,16 * * 2-6',
  $job$
  select net.http_post(
    url     := 'https://www.purduesmif.org/api/public/hooks/refresh-etf-weights',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-refresh-secret',
                 (select decrypted_secret from vault.decrypted_secrets where name = 'refresh_hook_secret')
               ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $job$
);

select cron.schedule(
  'compute-risk',
  '30 12,16 * * 2-6',
  $job$
  select net.http_post(
    url     := 'https://www.purduesmif.org/api/public/hooks/compute-risk',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-refresh-secret',
                 (select decrypted_secret from vault.decrypted_secrets where name = 'refresh_hook_secret')
               ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $job$
);

-- 4) Verify no job command contains a literal secret any more (expect 0 rows):
--    select jobname from cron.job
--    where command ilike '%x-refresh-secret'', ''%';
--    After the next run:
--    select jobid, status, return_message, start_time
--    from cron.job_run_details order by start_time desc limit 10;
