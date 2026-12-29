-- Starts the automatic image worker: every five minutes the database looks for work and wakes the worker if there is any.
-- NOT APPLIED. The last step of workers/image-generation/RUNBOOK.md, after one image was made and checked by hand.
-- Apply as "postgres". Repeating it is safe. Stop it with: select cron.unschedule('rose-image-worker');
-- Needs the extensions pg_cron, pg_net and Vault, and two Vault secrets:
--   rose_image_worker_url   https://<project>.supabase.co/functions/v1/rose-image-worker
--   rose_image_worker_key   the same random text as ROSE_WORKER_KEY in the function's secrets
begin;
set local lock_timeout='3s';
do $$ declare good integer; begin
 if to_regprocedure('public.rose_image_wake()') is null then raise exception 'Apply image_generation_queue.sql first'; end if;
 if to_regclass('cron.job') is null then raise exception 'pg_cron is not enabled'; end if;
 if not exists(select 1 from pg_proc where pronamespace=to_regnamespace('net') and proname='http_post') then raise exception 'pg_net is not enabled'; end if;
 if to_regclass('vault.decrypted_secrets') is null then raise exception 'Vault is not enabled'; end if;
 select count(*) into good from vault.decrypted_secrets where (name='rose_image_worker_url' and decrypted_secret ~ '^https://[a-z0-9]{20}[.]supabase[.]co/functions/v1/rose-image-worker$') or (name='rose_image_worker_key' and decrypted_secret ~ '^[A-Za-z0-9_-]{43,100}$');
 if good<>2 then raise exception 'Save rose_image_worker_url and rose_image_worker_key in Vault first'; end if;
end $$;
-- Two minutes after the Executive worker, which runs at every fifth minute.
select cron.schedule('rose-image-worker','2-59/5 * * * *','select public.rose_image_wake()');
commit;
