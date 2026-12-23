-- Private queue for generated campaign artwork. OPTIONAL: nothing in the website or the release needs it.
-- Apply after executive_publication_release.sql. Reverse with image_generation_queue_rollback.sql.
--
-- WHAT IT DOES: an administrator requests an image; one registered worker claims it for a limited time,
-- uploads one private PNG and reports it. The result becomes a private DRAFT in the campaign's artwork list.
-- It is NOT attached to the campaign's image task: a person must view it and press "attach" as for any other
-- artwork, and the combined review and publishing checks then apply unchanged. No function here can review,
-- approve or publish.
--
-- WORKER CREDENTIAL: a Supabase Auth user of its own that is NOT in shop_admins, listed in
-- rose_image_workers by the owner. It can execute four functions, add one file at the path of the job it
-- holds, and read that file plus (only for a likeness request) that job's one reference photo. It has no
-- table access. Never give a worker the service_role key, a database password or an administrator's account.
--
-- WHAT THE DATABASE CANNOT SEE: it compares Storage's recorded size, type and MD5 with the worker's report,
-- but cannot open the image. Decoding and metadata checks run in the worker. Engine, model and seed are the
-- worker's statement, checked against what the owner configured; they are not independent proof.
--
-- ENGINES ARE OFF until the owner enables a row from the management connection. "cloud" also needs a written
-- spending authorization, and this repository contains no cloud provider code.
--
-- LOCK ORDER: worker, campaign, product, job. Recovery skips locked jobs, so it cannot deadlock.
begin;
set local lock_timeout='3s';
do $$ begin
 if to_regprocedure('public.rose_exec_release_prepare(uuid,text)') is null then raise exception 'Apply executive_publication_release.sql first'; end if;
end $$;

create table if not exists public.rose_image_workers(
 user_id uuid primary key, label text not null check(length(trim(label)) between 3 and 80),
 active boolean not null default true, created_at timestamptz not null default clock_timestamp(), last_seen_at timestamptz
);
create table if not exists public.rose_image_engines(
 id text primary key check(id ~ '^[a-z][a-z0-9-]{1,40}$'),
 kind text not null check(kind in ('test','comfyui','cloud')),
 model text not null check(length(trim(model)) between 1 and 200),
 licence text not null check(length(trim(licence)) between 1 and 200),
 commercial_use boolean not null default false,
 workflow_sha256 text not null check(workflow_sha256 ~ '^[0-9a-f]{64}$'),
 accepts_reference boolean not null default false,
 enabled boolean not null default false,
 spending_authorization text,
 check(not enabled or kind='test' or commercial_use),
 check(not enabled or kind<>'cloud' or length(trim(coalesce(spending_authorization,'')))>=20)
);
insert into public.rose_image_engines(id,kind,model,licence,workflow_sha256)
 values('test','test','test-pattern-1','none: test pattern, not generated artwork',encode(sha256('rose-test-pattern-1'),'hex')) on conflict(id) do nothing;

create table if not exists public.rose_image_jobs(
 id uuid primary key default gen_random_uuid(),
 request_key text not null unique check(request_key ~ '^[A-Za-z0-9_-]{16,80}$'),
 request_hash text not null,
 campaign_id uuid not null references public.rose_exec_campaigns(id),
 product jsonb not null, product_fingerprint text not null,
 reference_id uuid not null references public.rose_exec_assets(id),
 engine_id text not null references public.rose_image_engines(id), engine jsonb not null,
 subject text not null check(subject in ('no_person','authorized_likeness')),
 prompt text not null, width integer not null, height integer not null, seed bigint not null,
 image_type text not null default 'ai_generated' check(image_type='ai_generated'),
 disclosure text not null default 'AI-generated image, for illustration only.',
 confirmations jsonb not null, evidence text not null,
 requested_by uuid not null, created_at timestamptz not null default clock_timestamp(),
 status text not null default 'queued' check(status in ('queued','running','succeeded','failed','stale','cancelled')),
 attempts integer not null default 0, max_attempts integer not null default 3 check(max_attempts between 1 and 5),
 next_attempt_at timestamptz not null default clock_timestamp(),
 lease_worker uuid, lease_token_hash text, lease_expires_at timestamptz, deadline_at timestamptz, result_path text,
 result jsonb, result_md5 text, result_size bigint, asset_id uuid references public.rose_exec_assets(id),
 error_code text, finished_at timestamptz,
 check(attempts<=max_attempts),
 check(status<>'running' or (lease_worker is not null and lease_token_hash is not null and lease_expires_at is not null and deadline_at is not null and result_path is not null)),
 check(status<>'succeeded' or result is not null)
);
create unique index if not exists rose_image_jobs_open_idx on public.rose_image_jobs(campaign_id) where status in ('queued','running');
create index if not exists rose_image_jobs_ready_idx on public.rose_image_jobs(status,next_attempt_at,created_at);
create table if not exists public.rose_image_audit(
 id bigint generated always as identity primary key, job_id uuid not null references public.rose_image_jobs(id),
 event text not null, actor uuid, attempt integer not null, detail jsonb not null default '{}', at timestamptz not null default clock_timestamp()
);
create index if not exists rose_image_audit_job_idx on public.rose_image_audit(job_id,id);
create index if not exists rose_image_audit_path_idx on public.rose_image_audit((detail->>'path')) where event='claimed';

do $$ declare t text; begin
 foreach t in array array['rose_image_workers','rose_image_engines','rose_image_jobs','rose_image_audit'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('drop policy if exists rose_image_admin_read on public.%I',t);
  execute format('create policy rose_image_admin_read on public.%I for select to authenticated using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())))',t);
 end loop;
end $$;
revoke all on sequence public.rose_image_audit_id_seq from public,anon,authenticated,service_role;

-- History can only grow. A database owner could still remove this trigger deliberately.
create or replace function public.rose_image_audit_guard() returns trigger language plpgsql set search_path=pg_catalog,pg_temp as $$
begin raise exception 'Image generation history cannot be changed'; end $$;
drop trigger if exists rose_image_audit_fixed on public.rose_image_audit;
create trigger rose_image_audit_fixed before update or delete or truncate on public.rose_image_audit for each statement execute function public.rose_image_audit_guard();

create or replace function public.rose_image_log(p_job public.rose_image_jobs,p_event text,p_detail jsonb default '{}') returns void
language sql security invoker set search_path=pg_catalog,pg_temp as $$
 insert into public.rose_image_audit(job_id,event,actor,attempt,detail) values(p_job.id,p_event,(select auth.uid()),p_job.attempts,p_detail);
$$;
create or replace function public.rose_image_admin() returns uuid language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare me uuid:=(select auth.uid()); begin
 if me is null or not exists(select 1 from public.shop_admins a where a.user_id=me) then raise exception 'A signed-in administrator is required' using errcode='42501'; end if;
 return me; end $$;
create or replace function public.rose_image_worker() returns uuid language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare me uuid:=(select auth.uid()); begin
 if me is null or not exists(select 1 from public.rose_image_workers w where w.user_id=me and w.active)
  or exists(select 1 from public.shop_admins a where a.user_id=me) then raise exception 'A registered image worker is required' using errcode='42501'; end if;
 return me; end $$;
-- Does the request still describe the campaign and the live product exactly?
create or replace function public.rose_image_current(p_job public.rose_image_jobs) returns boolean
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$ begin
 return exists(select 1 from public.rose_exec_campaigns c join public.shopping_offers o on o.id=c.product_id
  where c.id=p_job.campaign_id and c.status<>'archived' and c.product=p_job.product
   and public.rose_exec_offer_available(to_jsonb(o)) and coalesce(public.rose_exec_try_same_product(c.product,o),false));
end $$;
-- Ends one running attempt: another try after a growing delay, or a final failure.
create or replace function public.rose_image_end_attempt(p_job public.rose_image_jobs,p_code text,p_retry boolean) returns text
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare again boolean:=p_retry and p_job.attempts<p_job.max_attempts; wait interval:=least(interval '30 seconds'*power(2,greatest(p_job.attempts,1)-1),interval '1 hour'); begin
 update public.rose_image_jobs set status=case when again then 'queued' else 'failed' end,error_code=p_code,
  next_attempt_at=clock_timestamp()+wait,finished_at=case when again then null else clock_timestamp() end,
  lease_worker=null,lease_token_hash=null,lease_expires_at=null,deadline_at=null,result_path=null where id=p_job.id;
 perform public.rose_image_log(p_job,case when again then 'retry_scheduled' else 'failed' end,jsonb_build_object('code',p_code));
 return case when again then 'queued' else 'failed' end;
end $$;
create or replace function public.rose_image_mark_stale(p_job public.rose_image_jobs) returns void
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$ begin
 update public.rose_image_jobs set status='stale',error_code='product_changed',finished_at=clock_timestamp(),
  lease_worker=null,lease_token_hash=null,lease_expires_at=null,deadline_at=null,result_path=null where id=p_job.id;
 perform public.rose_image_log(p_job,'stale'); end $$;
-- Workers that vanished or ran too long, and waiting requests whose product changed.
create or replace function public.rose_image_recover() returns void language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs; begin
 for j in select * from public.rose_image_jobs where status='running' and least(lease_expires_at,deadline_at)<=clock_timestamp() order by id limit 50 for update skip locked loop
  perform public.rose_image_end_attempt(j,case when j.deadline_at<=clock_timestamp() then 'timed_out' else 'lease_expired' end,true); end loop;
 for j in select * from public.rose_image_jobs where status='queued' order by id limit 50 for update skip locked loop
  if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); end if; end loop;
end $$;

create or replace function public.rose_image_request(p_key text,p_campaign uuid,p_reference uuid,p_engine text,p_subject text,p_prompt text,
 p_width integer,p_height integer,p_seed bigint,p_confirmations jsonb,p_evidence text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_image_admin(); c public.rose_exec_campaigns; e public.rose_image_engines; j public.rose_image_jobs; k text; need text[]; h text; confirmed jsonb:='{}'; begin
 if coalesce(p_key,'') !~ '^[A-Za-z0-9_-]{16,80}$' then raise exception 'A request key of 16 to 80 letters or digits is required'; end if;
 h:=encode(sha256(convert_to(jsonb_build_array(p_campaign,p_reference,p_engine,p_subject,p_prompt,p_width,p_height,p_seed,p_confirmations,p_evidence)::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended('rose-image:'||p_key,0));
 select * into j from public.rose_image_jobs where request_key=p_key;
 if found then
  if j.request_hash<>h or j.requested_by<>me then raise exception 'This request key was already used for a different request'; end if;
  return jsonb_build_object('job_id',j.id,'status',j.status,'repeated',true);
 end if;
 if p_subject is null or p_subject not in ('no_person','authorized_likeness') then raise exception 'State whether the image shows an authorized likeness or no person'; end if;
 if length(coalesce(public.rose_exec_plain_text(p_prompt),'')) not between 20 and 2000 or length(p_prompt)>2000 then raise exception 'Describe the image in 20 to 2000 characters'; end if;
 if p_prompt ~* '(https?:|www[.])' or p_evidence ~* '(https?:|www[.])' then raise exception 'Do not put links in an image request'; end if;
 if p_width is null or p_height is null or p_width not between 256 and 2048 or p_height not between 256 and 2048 or p_width%64<>0 or p_height%64<>0 then raise exception 'Choose a size from 256 to 2048 in steps of 64'; end if;
 if p_seed is null or p_seed not between 0 and 4294967295 then raise exception 'Choose a seed from 0 to 4294967295'; end if;
 need:=array['rights','exact_product','ai_disclosure','brand_rules']; if p_subject='authorized_likeness' then need:=need||'likeness_consent'::text; end if;
 foreach k in array need loop
  if (p_confirmations->k) is distinct from 'true'::jsonb then raise exception 'Confirm before requesting: %',k; end if;
  confirmed:=confirmed||jsonb_build_object(k,true);
 end loop;
 if not public.rose_exec_evidence_ok(p_evidence) or length(p_evidence)>1500 then raise exception 'Document consent, rights and the retailer rules you checked'; end if;
 select * into e from public.rose_image_engines where id=p_engine and enabled;
 if not found then raise exception 'That image engine is not enabled'; end if;
 if p_subject='authorized_likeness' and not e.accepts_reference then raise exception 'That image engine cannot use a likeness reference'; end if;
 select * into c from public.rose_exec_campaigns where id=p_campaign for share;
 if not found or c.status='archived' then raise exception 'Unknown or archived campaign'; end if;
 if not exists(select 1 from public.rose_exec_assets a join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=a.object_path where a.id=p_reference and a.kind='likeness') then
  raise exception 'An existing authorized likeness reference is required'; end if;
 perform public.rose_image_recover();
 insert into public.rose_image_jobs(request_key,request_hash,campaign_id,product,product_fingerprint,reference_id,engine_id,engine,subject,prompt,width,height,seed,confirmations,evidence,requested_by)
  values(p_key,h,c.id,c.product,encode(sha256(convert_to(c.product::text,'UTF8')),'hex'),p_reference,e.id,to_jsonb(e)-'spending_authorization',p_subject,btrim(p_prompt),p_width,p_height,p_seed,confirmed,btrim(p_evidence),me)
  returning * into j;
 if not public.rose_image_current(j) then raise exception 'Product details changed; refresh the campaign first'; end if;
 perform public.rose_image_log(j,'requested',jsonb_build_object('engine',j.engine_id,'subject',j.subject,'product',j.product_fingerprint,'confirmed',confirmed));
 return jsonb_build_object('job_id',j.id,'status',j.status,'repeated',false);
exception when unique_violation then raise exception 'This campaign already has an image request in progress';
end $$;

create or replace function public.rose_image_cancel(p_job uuid) returns text
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs; begin
 perform public.rose_image_admin();
 select * into j from public.rose_image_jobs where id=p_job for update;
 if not found then raise exception 'Unknown image request'; end if;
 if j.status not in ('queued','running') then return j.status; end if;
 update public.rose_image_jobs set status='cancelled',finished_at=clock_timestamp(),lease_worker=null,lease_token_hash=null,lease_expires_at=null,deadline_at=null,result_path=null where id=j.id;
 perform public.rose_image_log(j,'cancelled'); return 'cancelled';
end $$;

-- One job at a time per worker identity. The token is returned once and only its hash is stored.
create or replace function public.rose_image_claim(p_engines text[],p_lease_seconds integer default 120) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_image_worker(); j public.rose_image_jobs; token text; begin
 if p_lease_seconds is null or p_lease_seconds not between 30 and 600 then raise exception 'Choose a lease from 30 to 600 seconds'; end if;
 perform 1 from public.rose_image_workers where user_id=me for update;
 update public.rose_image_workers set last_seen_at=clock_timestamp() where user_id=me;
 if (select paused from public.rose_exec_settings where id) then return null; end if;
 perform public.rose_image_recover();
 if exists(select 1 from public.rose_image_jobs where status='running' and lease_worker=me) then return null; end if;
 select x.* into j from public.rose_image_jobs x join public.rose_image_engines e on e.id=x.engine_id and e.enabled
  where x.status='queued' and x.next_attempt_at<=clock_timestamp() and x.engine_id=any(p_engines) order by x.created_at,x.id limit 1 for update of x skip locked;
 if not found then return null; end if;
 -- Rechecked under the lock: recovery looks at a bounded batch.
 if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); return null; end if;
 token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 update public.rose_image_jobs set status='running',attempts=attempts+1,lease_worker=me,lease_token_hash=encode(sha256(convert_to(token,'UTF8')),'hex'),
  lease_expires_at=clock_timestamp()+make_interval(secs=>p_lease_seconds),deadline_at=clock_timestamp()+interval '30 minutes',error_code=null,
  -- Test output lives outside every folder that artwork can be registered from.
  result_path=case when engine->>'kind'='test' then 'generation-tests/' else 'campaigns/' end||campaign_id||'/'||gen_random_uuid()||'.png'
  where id=j.id returning * into j;
 perform public.rose_image_log(j,'claimed',jsonb_build_object('path',j.result_path));
 return jsonb_build_object('job_id',j.id,'token',token,'attempt',j.attempts,'lease_expires_at',j.lease_expires_at,'deadline_at',j.deadline_at,'engine',j.engine,
  'prompt',j.prompt,'width',j.width,'height',j.height,'seed',j.seed,'subject',j.subject,'product',j.product,'product_fingerprint',j.product_fingerprint,'result_path',j.result_path,
  'reference_path',case when j.subject='authorized_likeness' then (select object_path from public.rose_exec_assets where id=j.reference_id) end);
end $$;

-- The job row, locked, if this worker holds it right now.
create or replace function public.rose_image_held(p_job uuid,p_token text) returns public.rose_image_jobs
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_image_worker(); j public.rose_image_jobs; begin
 select * into j from public.rose_image_jobs where id=p_job for update;
 if not found or j.lease_worker is distinct from me or j.lease_token_hash is distinct from encode(sha256(convert_to(coalesce(p_token,''),'UTF8')),'hex')
  or (j.status<>'succeeded' and (j.status<>'running' or least(j.lease_expires_at,j.deadline_at)<=clock_timestamp())) then raise exception 'Lease lost' using errcode='55000'; end if;
 return j; end $$;

create or replace function public.rose_image_heartbeat(p_job uuid,p_token text,p_lease_seconds integer default 120) returns text
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs:=public.rose_image_held(p_job,p_token); begin
 if p_lease_seconds is null or p_lease_seconds not between 30 and 600 then raise exception 'Choose a lease from 30 to 600 seconds'; end if;
 if j.status<>'running' then return j.status; end if;
 if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); return 'stale'; end if;
 update public.rose_image_jobs set lease_expires_at=least(deadline_at,clock_timestamp()+make_interval(secs=>p_lease_seconds)) where id=j.id;
 return 'running'; end $$;

-- Only known codes are accepted, so nothing private can be written here. The database decides what is retried.
create or replace function public.rose_image_fail(p_job uuid,p_token text,p_code text) returns text
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs:=public.rose_image_held(p_job,p_token);
 again text[]:=array['engine_unavailable','engine_error','engine_timeout','invalid_image','reference_unavailable','upload_failed','worker_stopped'];
 final text[]:=array['oversized','wrong_dimensions','unsupported_request','engine_mismatch','engine_disabled','result_refused']; begin
 if p_code is null or not p_code=any(again||final) then raise exception 'Unknown failure code'; end if;
 if j.status<>'running' then return j.status; end if;
 return public.rose_image_end_attempt(j,p_code,p_code=any(again)); end $$;

create or replace function public.rose_image_complete(p_job uuid,p_token text,p_result jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs; o storage.objects; asset uuid; cid uuid; clean jsonb; k text; begin
 perform public.rose_image_worker();
 -- Lock order: campaign, product, job. The product cannot change between this check and the saved draft.
 select campaign_id into cid from public.rose_image_jobs where id=p_job;
 perform 1 from public.shopping_offers where id=(select product_id from public.rose_exec_campaigns where id=cid for share) for share;
 j:=public.rose_image_held(p_job,p_token);
 if j.status='succeeded' then
  if j.result->>'sha256' is distinct from p_result->>'sha256' then raise exception 'This request already has a different result'; end if;
  return jsonb_build_object('status','succeeded','asset_id',j.asset_id,'repeated',true);
 end if;
 if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); return jsonb_build_object('status','stale','asset_id',null,'repeated',false); end if;
 if p_result->>'product_fingerprint' is distinct from j.product_fingerprint then raise exception 'The result is for a different product'; end if;
 if p_result->>'engine' is distinct from j.engine_id or p_result->>'model' is distinct from j.engine->>'model' or p_result->>'licence' is distinct from j.engine->>'licence'
  or p_result->>'workflow_sha256' is distinct from j.engine->>'workflow_sha256' or p_result->>'seed' is distinct from j.seed::text
  or not exists(select 1 from public.rose_image_engines e where e.id=j.engine_id and e.enabled) then raise exception 'The result does not match the approved engine settings'; end if;
 if p_result->>'width' is distinct from j.width::text or p_result->>'height' is distinct from j.height::text then raise exception 'The result has the wrong dimensions'; end if;
 if coalesce(p_result->>'sha256','') !~ '^[0-9a-f]{64}$' or coalesce(p_result->>'md5','') !~ '^[0-9a-f]{32}$' or coalesce(p_result->>'size','') !~ '^[1-9][0-9]{0,7}$' then raise exception 'The result has no usable checksum'; end if;
 select x.* into o from storage.objects x join storage.buckets b on b.id=x.bucket_id and b.public is false where x.bucket_id='rose-executive-assets' and x.name=j.result_path;
 if not found then raise exception 'Private upload not found'; end if;
 if (p_result->>'size')::bigint>10485760 or o.metadata->>'size' is distinct from p_result->>'size' or o.metadata->>'mimetype' is distinct from 'image/png'
  or btrim(o.metadata->>'eTag','"') is distinct from p_result->>'md5' then raise exception 'The stored file is not the reported image'; end if;
 if exists(select 1 from storage.objects r where r.bucket_id=o.bucket_id and r.name like 'references/%' and r.metadata->>'eTag'=o.metadata->>'eTag' and r.metadata->>'size'=o.metadata->>'size') then
  raise exception 'The result is identical to a private reference photo'; end if;
 clean:='{}'; foreach k in array array['engine','model','licence','workflow_sha256','seed','sha256','md5','size','width','height','product_fingerprint'] loop clean:=clean||jsonb_build_object(k,p_result->>k); end loop;
 if j.engine->>'kind'<>'test' then
  insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,reference_id,source_note,created_by)
   values(j.result_path,'campaign_image',j.campaign_id,(j.product->>'source_updated_at')::timestamptz,j.reference_id,
    'AI-generated image. Unreviewed draft from the image worker. '||case j.subject when 'no_person' then 'Requested without any person; the likeness reference was not used.' else 'Requested with the authorized likeness reference.' end
    ||' Engine: '||j.engine_id||'. Model: '||(j.engine->>'model')||'. Licence: '||(j.engine->>'licence')||'. Seed: '||j.seed||'. Workflow: '||(j.engine->>'workflow_sha256')||'. SHA-256: '||(p_result->>'sha256')||'. Request: '||j.id||'.',j.lease_worker)
   returning id into asset;
  insert into public.rose_exec_events(campaign_id,event,detail) values(j.campaign_id,'ai_image_draft_saved','AI-generated draft saved privately. Not reviewed, attached or published.');
 end if;
 update public.rose_image_jobs set status='succeeded',result=clean,result_md5=p_result->>'md5',result_size=(p_result->>'size')::bigint,asset_id=asset,error_code=null,finished_at=clock_timestamp() where id=j.id;
 perform public.rose_image_log(j,case when asset is null then 'test_completed' else 'draft_saved' end,clean||jsonb_build_object('path',j.result_path,'asset',asset));
 return jsonb_build_object('status','succeeded','asset_id',asset,'repeated',false);
end $$;

-- Storage rule: a worker may add one file at its job's path, and read only that file and that job's reference.
create or replace function public.rose_image_object_allowed(p_name text,p_write boolean) returns boolean
language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from public.rose_image_jobs j join public.rose_image_workers w on w.user_id=j.lease_worker and w.active
  where j.lease_worker=(select auth.uid()) and j.status='running' and least(j.lease_expires_at,j.deadline_at)>clock_timestamp()
   and not exists(select 1 from public.shop_admins a where a.user_id=j.lease_worker)
   and (j.result_path=p_name or (not p_write and j.subject='authorized_likeness' and exists(select 1 from public.rose_exec_assets a where a.id=j.reference_id and a.object_path=p_name))));
$$;
drop policy if exists rose_image_worker_insert on storage.objects;
create policy rose_image_worker_insert on storage.objects for insert to authenticated with check(bucket_id='rose-executive-assets' and public.rose_image_object_allowed(name,true));
drop policy if exists rose_image_worker_read on storage.objects;
create policy rose_image_worker_read on storage.objects for select to authenticated using(bucket_id='rose-executive-assets' and public.rose_image_object_allowed(name,false));

-- Refuses test output as artwork, including a copy of the same file imported by hand, and refuses any file a
-- worker was given a path for unless it arrives through rose_image_complete with its provenance.
create or replace function public.rose_image_asset_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
 if new.object_path like 'generation-tests/%' or exists(select 1 from storage.objects o join public.rose_image_jobs j on j.engine->>'kind'='test' and j.result_md5=btrim(o.metadata->>'eTag','"') and j.result_size::text=o.metadata->>'size'
   where o.bucket_id='rose-executive-assets' and o.name=new.object_path) then raise exception 'Test pattern images cannot be used as artwork'; end if;
 if exists(select 1 from public.rose_image_audit a where a.event='claimed' and a.detail->>'path'=new.object_path)
  and not exists(select 1 from public.rose_image_jobs j where j.result_path=new.object_path and j.status='running' and j.lease_worker=(select auth.uid())) then
  raise exception 'This file belongs to an unfinished image request'; end if;
 return new; end $$;
drop trigger if exists rose_image_asset_source on public.rose_exec_assets;
create trigger rose_image_asset_source before insert or update of object_path on public.rose_exec_assets for each row execute function public.rose_image_asset_guard();

do $$ declare f regprocedure; begin
 for f in select p.oid::regprocedure from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'rose\_image\_%' loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f); end loop;
end $$;
grant execute on function public.rose_image_request(text,uuid,uuid,text,text,text,integer,integer,bigint,jsonb,text),public.rose_image_cancel(uuid),
 public.rose_image_claim(text[],integer),public.rose_image_heartbeat(uuid,text,integer),public.rose_image_fail(uuid,text,text),public.rose_image_complete(uuid,text,jsonb),
 public.rose_image_object_allowed(text,boolean) to authenticated;
commit;
