-- READ-ONLY check to run AFTER executive_publication_gate.sql and executive_publication_release.sql.
-- Paste all of it into the SQL editor and run it as "postgres". It is one SELECT: it creates and changes nothing.
-- First row: OVERALL.
--   STOP = something is wrong or only partly applied. Do not release the frontend.
--   WAIT = correct so far, do what it says and run this again. Expected until the worker is resumed and has run.
--   RECORD = compare with the RECORD rows of executive_publication_preflight.sql.
-- Function fingerprints cover the body, security mode and search path, without white space. After changing a
-- migration file, tests/db/rehearsal-checks.sh fails here; its --fingerprints option prints the new list.
with fn(sig,want,acl) as (values -- every function after this release; acl = anon, authenticated, service_role
  ('rose_exec_assert_admin()','cbf44186023a8b79cfd3269058ab8119','nyy'),
  ('rose_exec_attach_affiliate(uuid,text,text)','399b46141d368bcb96b523902f32ab7e','nyy'),
  ('rose_exec_attach_asset(uuid,uuid,text)','fdd603e8dccd1e6c4a8c218868456d8c','nyy'),
  ('rose_exec_binding_fingerprint(jsonb)','e95852d69678c3aa378c3514ecc4fd68','nnn'),
  ('rose_exec_capture_mobile(jsonb,text)','6ccaaec5cdb31cf03e6ce34729599a5f','nyy'),
  ('rose_exec_content(jsonb)','15cd1b3ac609ab38e8a7cfa6852b3e60','nyy'),
  ('rose_exec_current_campaign(uuid)','f3245fd316b881880e6d5f9a6cb7e5aa','nyy'),
  ('rose_exec_demote_campaign()','0851b0293fb76f96ba1a93e7c65d2b8f','nnn'),
  ('rose_exec_enqueue(uuid)','9b755ec6855eeb758cebd79e04a08b29','nyy'),
  ('rose_exec_evidence_ok(text)','7587c66835ffdb5ed12ea8ac1e060ebe','nyy'),
  ('rose_exec_guard_caller()','903bf296e48d091055592caa3891f45d','nnn'),
  ('rose_exec_guard_campaign()','e333c4deeeda5ba5d99623ac2bca5f81','nnn'),
  ('rose_exec_guard_task()','017c9dd9f3398ee846cf8621ebda91d8','nnn'),
  ('rose_exec_offer_available(jsonb)','d235bba19c3da202107f048ce5095f50','nnn'),
  ('rose_exec_plain_text(text)','575ce895ea07287d2c614c310adc4563','nyy'),
  ('rose_exec_publication_admin(uuid)','c27c7c5cec857cb8ea4052fe920e6bbd','nyn'),
  ('rose_exec_publication_approved(uuid)','9fee62e3e58fad7812e67fddca1e4421','nnn'),
  ('rose_exec_publication_binding(uuid)','bf73b0f4e30a855d7265aca0ce2f680c','nnn'),
  ('rose_exec_publication_queue(uuid[])','cce4975256128ecb4b6f2da58d12e684','nyy'),
  ('rose_exec_publication_ready(uuid)','76cda985a309693c225479502a0814c0','nnn'),
  ('rose_exec_publication_state(uuid)','4cda5d61bccc0dc25d6cdaa4df389c10','nny'),
  ('rose_exec_publication_status(uuid)','73d8c329ca19e8192aee9e45151ef8c9','nyy'),
  ('rose_exec_record_output(uuid,text,text,text)','79d409bfa97176bb6436248b75153441','nyy'),
  ('rose_exec_register(text,text,text,text)','99b427234201280d7ea03f0749481f30','nyy'),
  ('rose_exec_register_asset(text,text,uuid,uuid,text)','f28acebeafd11d5ae3415c81dc24dff9','nyy'),
  ('rose_exec_release_actor()','3b9e3751521b130d4658251c0f6e3b2f','nnn'),
  ('rose_exec_release_check(uuid,text)','668e1182406b8eabe6fe9b407735d690','nnn'),
  ('rose_exec_release_ended()','3581298780358933c553cfa4202a56c7','nnn'),
  ('rose_exec_release_file_ok(rose_exec_releases)','074b9ad04927cdef1fb3ba93cd41852c','nyy'),
  ('rose_exec_release_guard()','ba0299cbc5984386e61615530d199bfa','nnn'),
  ('rose_exec_release_info(uuid,jsonb)','bf30abc176940ae1bada60db797df44e','nyy'),
  ('rose_exec_release_prepare(uuid,text)','74c4755752b47a311c8543a5b7c336ad','nyn'),
  ('rose_exec_release_problems(uuid)','531bb9691705493fb19b548ee7401c54','nyy'),
  ('rose_exec_release_publish(uuid,text)','9e458fa15643a759703f56f2be054481','nyn'),
  ('rose_exec_release_reason()','b1f6b3dbda288c18953b3d23c39f6627','nnn'),
  ('rose_exec_release_receipt(rose_exec_releases)','1b159bd667d34bfd01c830da76fd2af2','nnn'),
  ('rose_exec_release_takedown(uuid)','24ab6bd62fdb2e0ecaececcf941c85e8','nyn'),
  ('rose_exec_review_campaign(uuid,text,text,jsonb,text)','d703cc65d5fd66210a5aa25b168adcb3','nyn'),
  ('rose_exec_safe_time(text)','f702dbef0c816ed3724df2dd899d5e7c','nyy'),
  ('rose_exec_same_product(jsonb,shopping_offers)','c2912edc7e394f9ce51797689945862e','nyy'),
  ('rose_exec_specialist(text)','1659839ff689785a59381047f35b6976','nyy'),
  ('rose_exec_task_state(uuid,text,text,jsonb)','60cd8c4846ac274e08bc212257944ef6','nyy'),
  ('rose_exec_tick()','0a7b283fc2f4f48e0737b74e52d270d8','nyy'),
  ('rose_exec_try_same_product(jsonb,shopping_offers)','b38104233edb73121f8e1135d5dd21bd','nyy'),
  ('rose_exec_valid_review(uuid)','84211a5d0cf7ed84d935559be8b8b6ad','nnn'),
  ('rose_exec_worker_failed(uuid,text,text)','e38986eb338dfde6924cb1e9be91b827','nyy'),
  ('rose_public_campaign(uuid)','54b5c295650bb2b028a023dc5ed90ac0','yyn')
),
have as (select p.oid,p.proname,p.proowner,md5(regexp_replace(p.prosrc,'\s','','g')||'|'||p.prosecdef||'|'||p.provolatile::text||'|'||coalesce(array_to_string(p.proconfig,','),'')) as got
 from pg_proc p where p.pronamespace='public'::regnamespace and (p.proname like 'rose\_exec\_%' or p.proname='rose_public_campaign')),
trg(name,tbl) as (values('rose_exec_a_caller','rose_exec_campaigns'),('rose_exec_a_caller','rose_exec_tasks'),('rose_exec_guard_campaign','rose_exec_campaigns'),('rose_exec_guard_task','rose_exec_tasks'),
 ('rose_exec_demote_campaign','rose_exec_tasks'),('rose_exec_release_guard','rose_exec_releases'),('rose_exec_release_ended','rose_exec_releases')),
dyn(k,needs,q) as (values
 ('jobs',array['cron.job.command','cron.job.username','cron.job.active','cron.job.database','cron.job.schedule'],$q$select count(*) from cron.job where command ilike '%rose_exec_tick%'$q$),
 ('good jobs',array['cron.job.command','cron.job.username','cron.job.active','cron.job.database','cron.job.schedule'],$q$select count(*) from cron.job where command ilike '%rose_exec_tick%' and active and username in ('postgres','supabase_admin') and database=current_database()$q$),
 ('job list',array['cron.job.command','cron.job.username','cron.job.active','cron.job.database','cron.job.schedule'],$q$select string_agg(schedule||', runs as '||username||case when active then '' else ', INACTIVE' end||case when database=current_database() then '' else ', other database' end,'; ') from cron.job where command ilike '%rose_exec_tick%'$q$),
 ('sum offers',array['public.shopping_offers.id'],$q$select count(*)||' rows, '||coalesce(left(md5(string_agg(md5(x::text),'' order by x.id)),12),'-') from public.shopping_offers x$q$),
 ('sum admins',array['public.shop_admins.user_id'],$q$select count(*)||' rows, '||coalesce(left(md5(string_agg(md5(x::text),'' order by x.user_id)),12),'-') from public.shop_admins x$q$),
 ('sum agents',array['public.rose_exec_agents.id'],$q$select count(*)||' rows, '||coalesce(left(md5(string_agg(md5(x::text),'' order by x.id collate "C")),12),'-') from public.rose_exec_agents x$q$),
 ('sum assets',array['public.rose_exec_assets.id'],$q$select count(*)||' rows, '||coalesce(left(md5(string_agg(md5(x::text),'' order by x.id)),12),'-') from public.rose_exec_assets x$q$),
 ('sum files',array['storage.objects.id','storage.objects.bucket_id','storage.objects.name','storage.objects.metadata'],$q$select count(*)||' rows, '||coalesce(left(md5(string_agg(md5(concat_ws('|',x.id,x.name,x.metadata)),'' order by x.id)),12),'-') from storage.objects x where bucket_id<>'rose-campaign-public'$q$),
 ('n campaigns',array['public.rose_exec_campaigns.id'],'select count(*) from public.rose_exec_campaigns'),
 ('n tasks',array['public.rose_exec_tasks.id'],'select count(*) from public.rose_exec_tasks'),
 ('n events',array['public.rose_exec_events.id'],'select count(*) from public.rose_exec_events'),
 ('last tick',array['public.rose_exec_settings.last_tick'],$q$select to_char(last_tick at time zone 'UTC','YYYY-MM-DD HH24:MI:SS "UTC"') from public.rose_exec_settings$q$),
 ('paused',array['public.rose_exec_settings.paused'],'select paused from public.rose_exec_settings'),
 ('tick age',array['public.rose_exec_settings.last_tick'],'select floor(extract(epoch from now()-last_tick)/60) from public.rose_exec_settings'),
 ('last run',array['cron.job_run_details.status','cron.job_run_details.jobid','cron.job_run_details.start_time','cron.job.command'],$q$select status||coalesce(': '||left(return_message,120),'') from cron.job_run_details where status in ('succeeded','failed') and jobid in (select jobid from cron.job where command ilike '%rose_exec_tick%') order by start_time desc limit 1$q$),
 ('failures',array['public.rose_exec_worker_failures.product_id'],'select count(*) from public.rose_exec_worker_failures'),
 ('false ready',case when to_regprocedure('public.rose_exec_publication_approved(uuid)') is null then array['missing.missing.missing'] else array['public.rose_exec_campaigns.status'] end,
  $q$select count(*) from public.rose_exec_campaigns c where (c.status='ready' or exists(select 1 from public.rose_exec_tasks t where t.campaign_id=c.id and t.kind='quality' and t.status='done')) and not public.rose_exec_publication_approved(c.id)$q$),
 ('live',array['public.rose_exec_releases.state'],$q$select count(*) from public.rose_exec_releases where state='live'$q$),
 ('unfinished',array['public.rose_exec_releases.state'],$q$select count(*) from public.rose_exec_releases where state='preparing'$q$),
 ('false done',array['public.rose_exec_releases.state'],$q$select count(*) from public.rose_exec_tasks t where t.kind='distribution' and t.status='done' and not exists(select 1 from public.rose_exec_releases r where r.campaign_id=t.campaign_id and r.state='live')$q$),
 ('cleared',array['public.rose_exec_events.event'],$q$select count(*) from public.rose_exec_events where event='review_gate_reset'$q$),
 ('private bucket',array['storage.buckets.public'],$q$select public from storage.buckets where id='rose-executive-assets'$q$),
 ('public bucket',array['storage.buckets.public'],$q$select case when public and file_size_limit=10485760 and allowed_mime_types=array['image/jpeg','image/png','image/webp'] then 'ok' else 'wrong settings' end from storage.buckets where id='rose-campaign-public'$q$)
),
val as materialized (
 -- Each query runs only when every table and column it names exists, and may be read, so a problem is reported
 -- instead of stopping this check. query_to_xml is only a way to run them without creating anything.
 select k,case when not exists(select 1 from unnest(needs) n where not exists(select 1 from pg_attribute a
   where a.attrelid=to_regclass(split_part(n,'.',1)||'.'||split_part(n,'.',2)) and a.attname=split_part(n,'.',3) and not a.attisdropped and has_table_privilege(a.attrelid,'SELECT')))
  then substring(query_to_xml('select ('||q||') as v',false,true,'')::text from '<v>([^<]*)</v>') end as v from dyn
),
checks(n,item,result,detail) as (
 select 1,'All functions installed',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Missing: '||left(string_agg(sig,', '),400),'All 47 present') from fn where to_regprocedure('public.'||sig) is null
 union all select 2,'Functions are the released versions',case when count(*)=0 then 'PASS' else 'STOP' end,
  coalesce('Different: '||string_agg(sig,', ')||case when bool_or(sig like 'rose_exec_publication_status%') and count(*)=2 then '. The gate file was applied after the release file: apply executive_publication_release.sql now' else '. An older file may have been applied again' end,'All match')
  from fn join have on have.oid=to_regprocedure('public.'||sig) where got<>want
 union all select 3,'No unknown functions',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce(left(string_agg(have.oid::regprocedure::text,', '),300),'None') from have where not exists(select 1 from fn where to_regprocedure('public.'||sig)=have.oid)
 union all select 4,'Who may call each function',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Wrong access: '||left(string_agg(sig||' '||got||' instead of '||acl,', '),400),'Exactly as intended') from (
   select sig,acl,concat(case when has_function_privilege('anon',o,'execute') then 'y' else 'n' end,case when has_function_privilege('authenticated',o,'execute') then 'y' else 'n' end,case when has_function_privilege('service_role',o,'execute') then 'y' else 'n' end) got
   from (select sig,acl,to_regprocedure('public.'||sig) o from fn) y where o is not null) z where got<>acl
 union all select 5,'Function owner',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Owned by an account that cannot bypass row security: '||left(string_agg(have.oid::regprocedure::text,', '),300),'Every owner bypasses row security') from have join pg_roles r on r.oid=proowner where not (rolsuper or rolbypassrls)
 union all select 6,'Guards are active',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Missing or disabled: '||string_agg(name||' on '||tbl,', '),'All 7 triggers on') from trg where not exists(select 1 from pg_trigger t where t.tgname=name and t.tgrelid=to_regclass('public.'||tbl) and t.tgenabled in ('O','A'))
 union all select 7,'New tables, indexes and rules',case when (select count(*) from pg_constraint where conrelid in (select to_regclass(t) from unnest(array['public.rose_exec_reviews','public.rose_exec_releases','public.rose_exec_worker_failures']) t) and contype in ('p','f','u','c'))=20
   and (select count(*) from pg_index where indisvalid and indrelid in (select to_regclass(t) from unnest(array['public.rose_exec_reviews','public.rose_exec_releases','public.rose_exec_worker_failures']) t))=9 and exists(select 1 from pg_attribute where attrelid=to_regclass('public.rose_exec_campaigns') and attname='gate_checked_at' and not attisdropped) then 'PASS' else 'STOP' end,'3 tables, 20 rules, 9 indexes and the gate_checked_at column are expected'
 union all select 8,'Clients can only read the review and publication history',case when count(*)=0 and (select count(*) from pg_class where relrowsecurity and oid in (select to_regclass(t) from unnest(array['public.rose_exec_reviews','public.rose_exec_releases','public.rose_exec_worker_failures']) t))=3 then 'PASS' else 'STOP' end,coalesce('Too much access: '||string_agg(r||' '||pr||' '||t,', ')||'. ','')||'Row security must be on for all 3 new tables, and only signed-in administrators and the service may read'
  from unnest(array['public.rose_exec_reviews','public.rose_exec_releases']) t,unnest(array['anon','authenticated','service_role']) r,unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) pr where to_regclass(t) is not null and (pr<>'SELECT' or r='anon') and has_table_privilege(r,to_regclass(t),pr)
 union all select 9,'Public bucket policies',case when count(*)=3 and string_agg(cmd,',' order by cmd)='DELETE,INSERT,SELECT' and bool_and(roles=array['authenticated']::name[]) then 'PASS' else 'STOP' end,coalesce('Found: '||string_agg(policyname||' ('||cmd||')',', '),'None found')||'. Exactly one each for read, upload and delete, for signed-in users only'
  from pg_policies where schemaname='storage' and tablename='objects' and concat(qual,with_check) like '%rose-campaign-public%'
 union all select 10,'Storage policies are limited to one bucket',case when x is null then 'PASS' else 'STOP' end,coalesce('Read these, they may reach every bucket: '||x,'Every client policy names one bucket') from (select string_agg(policyname||' ('||cmd||')',', ') from pg_policies where schemaname='storage' and tablename='objects' and permissive='PERMISSIVE'
    and roles&&array['public','anon','authenticated']::name[] and policyname not like 'rose\_campaign\_public\_%' and (coalesce(qual,'bucket_id = ''') !~ '\(?bucket_id = ''' or coalesce(with_check,'bucket_id = ''') !~ '\(?bucket_id = ''' or concat(qual,with_check) ~ ' OR ')) z(x)
 union all select 11,'Public campaign bucket',case when v='ok' then 'PASS' else 'STOP' end,case v when 'ok' then 'Public, images only, 10 MB at most' else coalesce(v,'Missing') end from val where k='public bucket'
 union all select 12,'Private artwork bucket is private',case when v='false' then 'PASS' else 'STOP' end,case v when 'false' then 'Yes' when 'true' then 'It is PUBLIC' else 'Bucket rose-executive-assets not found' end from val where k='private bucket'
 union all select 13,'No approval without a valid review',case when v='0' then 'PASS' else case when (select v from val where k='paused')='false' and v is not null then 'WAIT' else 'STOP' end end,coalesce(v||' campaign(s) marked ready or reviewed without a current approval. The worker corrects changed evidence on its next run','The approval check is missing') from val where k='false ready'
 union all select 14,'Distribution only done while live',case when v='0' then 'PASS' else 'STOP' end,coalesce(v,'?')||' task(s) say done without a live publication' from val where k='false done'
 union all select 15,'Worker schedule',case when (select v from val where k='jobs')='1' and (select v from val where k='good jobs')='1' then 'PASS' else 'STOP' end,
  case when (select v from val where k='jobs') is null then 'pg_cron is not installed or not readable, so the worker schedule cannot be confirmed'
   when (select v from val where k='jobs')='0' then 'No scheduled job runs rose_exec_tick, or it belongs to a role this account cannot see'
   else 'Expected exactly one active job owned by postgres. Found: '||(select v from val where k='job list') end
 union all select 16,'Worker is running again',case v when 'false' then 'PASS' when 'true' then 'WAIT' else 'STOP' end,case v when 'false' then 'Not paused' when 'true' then 'Still paused. Resume it when every other row passes, wait ten minutes, then run this again' else 'The settings row is missing' end from val where k='paused'
 union all select 17,'Worker has run recently',case when v::numeric between -1 and 9 then 'PASS' else 'WAIT' end,coalesce('Last completed run '||v||' minute(s) ago','It has never completed a run')||'. It must be later than the time recorded before the release. It runs every 5 minutes; if this stays above 9 once resumed, stop and investigate' from val where k='tick age'
 union all select 18,'Last scheduled run succeeded',case when v like 'succeeded%' then 'PASS' when v is null then 'WAIT' else 'STOP' end,coalesce(v,'No finished run is recorded yet') from val where k='last run'
 union all select 19,'Products the worker could not process',case when v='0' then 'PASS' else 'STOP' end,coalesce(v,'?')||'. Details: select * from public.rose_exec_worker_failures' from val where k='failures'
 union all select 40,'Live on the website now','NOTE',coalesce(v,'?')||' campaign(s), and '||coalesce((select v from val where k='unfinished'),'?')||' unfinished. Must be 0 straight after the first apply' from val where k='live'
 union all select 41,'Approvals cleared by the migration','NOTE',coalesce(v,'?')||' campaign(s); old values are in the activity log as review_gate_reset' from val where k='cleared'
 union all select 90,'Compare: products','RECORD',v from val where k='sum offers'
 union all select 91,'Compare: administrators','RECORD',v from val where k='sum admins'
 union all select 92,'Compare: agents','RECORD',v from val where k='sum agents'
 union all select 93,'Compare: private artwork records','RECORD',v from val where k='sum assets'
 union all select 94,'Compare: stored files, public campaign copies excluded','RECORD',v from val where k='sum files'
 union all select 95,'Compare: campaigns','RECORD',v||' rows' from val where k='n campaigns'
 union all select 96,'Compare: tasks','RECORD',v||' rows' from val where k='n tasks'
 union all select 97,'Compare: activity log (grows)','RECORD',v||' rows' from val where k='n events'
 union all select 98,'Compare: last worker run (must be later after the release)','RECORD',v from val where k='last tick'
)
select result,item,detail from (
 select 0 as grp,0 as n,case when bool_or(result='STOP') then 'STOP' when bool_or(result='WAIT') then 'WAIT' else 'PASS' end as result,'OVERALL' as item,
  count(*) filter(where result='STOP')||' stop, '||count(*) filter(where result='WAIT')||' wait, '||count(*) filter(where result='PASS')||' pass. The release is healthy only on PASS' as detail from checks
 union all select array_position(array['STOP','WAIT','PASS','NOTE','RECORD'],result),n,result,item,coalesce(detail,'cannot be read') from checks) r order by grp,n;
