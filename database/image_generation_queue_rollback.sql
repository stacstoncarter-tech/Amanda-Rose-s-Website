-- Reverses image_generation_queue.sql. Stop the worker first.
-- Drafts already attached stay attached as type 'ai', but nothing then stops an administrator changing that type.
-- The history is kept, readable by administrators and still protected; the tables are removed only if nothing was
-- ever recorded.
begin;
set local lock_timeout='3s';
drop policy if exists rose_image_worker_insert on storage.objects;
drop policy if exists rose_image_worker_read on storage.objects;
drop trigger if exists rose_image_asset_source on public.rose_exec_assets;
do $$ declare f regprocedure; begin
 for f in select p.oid::regprocedure from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'rose\_image\_%' and p.proname<>'rose_image_audit_guard' loop
  execute format('drop function %s',f); end loop;
 if to_regclass('public.rose_image_jobs') is not null then
  if exists(select 1 from public.rose_image_audit) then
   update public.rose_image_jobs set status='cancelled',finished_at=clock_timestamp(),lease_worker=null,lease_token_hash=null,lease_expires_at=null,deadline_at=null,result_path=null where status in ('queued','running');
   update public.rose_image_engines set enabled=false,automatic=false; update public.rose_image_workers set active=false;
  else drop table public.rose_image_audit,public.rose_image_jobs,public.rose_image_references,public.rose_image_brand_rules,public.rose_image_usage,public.rose_image_limits,public.rose_image_engines,public.rose_image_workers; drop function public.rose_image_audit_guard(); end if;
 end if;
end $$;
commit;
