-- Reverses image_generation_queue.sql and image_generation_schedule.sql. A picture being made at that moment is not
-- saved; its file stays private and unused.
-- Drafts stay as they are, attached or not, and typed 'ai'. But nothing in the database then stops an administrator from
-- changing that type, or from linking a likeness reference in place of saying who is shown. The pages still ask for it.
-- The history is kept, readable by administrators and still protected; the tables are removed only if nothing was
-- ever recorded, apart from the remembered checksums of private files ('private_file'). When the tables go, so do those: a new
-- install remembers the files that exist then, not the ones deleted before. Sending likeness photos to the provider is switched off and stays off if the queue is applied again.
begin;
set local lock_timeout='3s';
do $$ begin
 if to_regclass('cron.job') is not null then
  if exists(select 1 from cron.job where jobname='rose-image-worker') then perform cron.unschedule('rose-image-worker'); end if; end if;
end $$;
-- executive_artwork_people_verify.sql expects the queue's rules and trigger exactly while this index exists.
drop index if exists public.rose_image_jobs_ready_idx;
drop policy if exists rose_image_worker_insert on storage.objects;
drop policy if exists rose_image_worker_read on storage.objects;
drop trigger if exists rose_image_private_note on public.rose_private_images;
drop trigger if exists rose_image_private_note on public.rose_private_image_references;
drop trigger if exists rose_image_asset_source on public.rose_exec_assets;
drop trigger if exists rose_image_step on public.rose_exec_tasks;
drop trigger if exists rose_image_step on public.rose_exec_reviews;
drop trigger if exists rose_image_step on public.rose_exec_releases;
do $$ declare f regprocedure; begin
 for f in select p.oid::regprocedure from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'rose\_image\_%' and p.proname<>'rose_image_audit_guard' loop
  execute format('drop function %s',f); end loop;
 if to_regclass('public.rose_image_jobs') is not null then
  if exists(select 1 from public.rose_image_audit where event<>'private_file') then
   update public.rose_image_jobs set status='cancelled',finished_at=clock_timestamp(),lease_worker=null,lease_token_hash=null,lease_expires_at=null,deadline_at=null,result_path=null where status in ('queued','running');
   update public.rose_image_engines set enabled=false,automatic=false; update public.rose_image_workers set active=false;
   -- An earlier version of the tables has no such column.
   if exists(select 1 from pg_attribute where attrelid=to_regclass('public.rose_image_limits') and attname='likeness_transfer') then update public.rose_image_limits set likeness_transfer=false; end if;
  else drop table if exists public.rose_image_audit,public.rose_image_jobs,public.rose_image_references,public.rose_image_brand_rules,public.rose_image_usage,public.rose_image_limits,public.rose_image_engines,public.rose_image_workers; drop function public.rose_image_audit_guard(); end if;
 end if;
end $$;
commit;
