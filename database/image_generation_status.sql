-- READ-ONLY look at the image queue: the $0 limits, the switches and the last results. One SELECT; it changes nothing.
-- Paste all of it into the SQL editor and run it as "postgres". First row: OVERALL.
--   STOP = switch the engine off and find out why.  LOOK = a person should read this row.  PASS / NOTE = fine.
--   An error instead of a table means STOP too: a part of the queue is missing or cannot be read.
-- Rows 13 to 17 prove that the queue's own eight tables are as installed: rights, row security, triggers, columns and
-- constraints. The queue's functions, and its trigger and file rules on the release's tables, are proven by
-- executive_artwork_people_verify.sql. Run both.
-- To add a table: one line in "expected"; bash tests/db/image-status.sh --rebuild fills in its checksum.
-- It cannot see Cloudflare's own plan or usage. Compare row 4 with Workers AI in Cloudflare's dashboard.
with expected(tbl,parts) as (values
  -- checksums start
  ('rose_image_workers','62774ae9f79dde00324332da7fe96658'),
  ('rose_image_engines','5c9e6c9da72d0b823a4149b88a7f3f03'),
  ('rose_image_limits','3db40db3987acffc88dea729513fffd1'),
  ('rose_image_usage','b8c2f77c6f7975526c4a9475248f5c6f'),
  ('rose_image_brand_rules','873924a690d180be24ef5e84e53ed8f5'),
  ('rose_image_references','1aa1aed5e7dd5837879a22b2032f8fdd'),
  ('rose_image_jobs','a4a75c77adc5e26e68a6eb72ca0eb626'),
  ('rose_image_audit','b10fb4151eaf235a053e1cba009f1343')
  -- checksums end
),
t as (select x.tbl,x.parts,c.oid,c.relowner,c.relacl,c.relrowsecurity and not c.relforcerowsecurity as guarded from expected x left join pg_class c on c.oid=to_regclass('public.'||x.tbl) and c.relkind='r'),
-- Signed-in people may read, and row security then shows rows to administrators only. Nobody but the owner has more.
rights as (select t.tbl||': '||coalesce(r.rolname::text,'everyone')||' may '||lower(a.privilege_type) as v from t cross join lateral aclexplode(coalesce(t.relacl,acldefault('r',t.relowner))) a left join pg_roles r on r.oid=a.grantee
   where a.grantee<>t.relowner and not (coalesce(r.rolname,'')='authenticated' and a.privilege_type='SELECT' and not a.is_grantable)
  union all select t.tbl||'.'||c.attname||': '||coalesce(r.rolname::text,'everyone')||' may '||lower(a.privilege_type) from t join pg_attribute c on c.attrelid=t.oid cross join lateral aclexplode(c.attacl) a left join pg_roles r on r.oid=a.grantee where a.grantee<>t.relowner
  union all select 'history counter: '||coalesce(r.rolname::text,'everyone')||' may '||lower(a.privilege_type) from pg_class c cross join lateral aclexplode(c.relacl) a left join pg_roles r on r.oid=a.grantee where c.oid=to_regclass('public.rose_image_audit_id_seq') and a.grantee<>c.relowner
  union all select t.tbl||': administrators cannot read it' from t where t.oid is not null and not has_table_privilege('authenticated',t.oid,'select')
  union all select t.tbl||': belongs to another role than the functions' from t where t.relowner is distinct from (select proowner from pg_proc where oid=to_regprocedure('public.rose_image_wake()'))
  union all select t.tbl||': '||v.oid::regclass::text||' shows it' from t join pg_depend d on d.refclassid='pg_class'::regclass and d.refobjid=t.oid and d.classid='pg_rewrite'::regclass join pg_rewrite w on w.oid=d.objid join pg_class v on v.oid=w.ev_class),
rules as (select t.tbl||': row security is off or changed' as v from t where t.guarded is not true
  union all select t.tbl||': no rule for administrators' from t where not exists(select 1 from pg_policy p where p.polrelid=t.oid and p.polname='rose_image_admin_read')
  union all select t.tbl||': rule '||p.polname from t join pg_policy p on p.polrelid=t.oid where not (p.polname='rose_image_admin_read' and p.polcmd='r' and p.polpermissive and p.polroles=array[(select oid from pg_roles where rolname='authenticated')] and p.polwithcheck is null
   and replace(regexp_replace(pg_get_expr(p.polqual,p.polrelid),'\s','','g'),'public.','')='(EXISTS(SELECT1FROMshop_adminsaWHERE(a.user_id=(SELECTauth.uid()ASuid))))')),
fixed as (select tgrelid from pg_trigger g where g.tgname='rose_image_audit_fixed' and g.tgenabled='O' and g.tgfoid=to_regprocedure('public.rose_image_audit_guard()')
   and replace(pg_get_triggerdef(g.oid),'public.','')='CREATE TRIGGER rose_image_audit_fixed BEFORE DELETE OR UPDATE OR TRUNCATE ON rose_image_audit FOR EACH STATEMENT EXECUTE FUNCTION rose_image_audit_guard()'),
triggers as (select 'rose_image_audit: the history is not protected' as v where not exists(select 1 from fixed where tgrelid=to_regclass('public.rose_image_audit'))
  union all select t.tbl||': '||case when g.tgisinternal then 'links to other tables are not enforced' else 'trigger '||g.tgname end from t join pg_trigger g on g.tgrelid=t.oid
   where case when g.tgisinternal then g.tgenabled<>'O' else g.tgname<>'rose_image_audit_fixed' end group by 1
  union all select t.tbl||': rewrite rule '||w.rulename from t join pg_rewrite w on w.ev_class=t.oid),
-- Columns, constraints and unique indexes of each table, as one checksum.
found as (select t.tbl,t.parts,t.oid,(select md5(string_agg(p,'|' order by p collate "C")) from (
   select 'column '||a.attname||' '||format_type(a.atttypid,a.atttypmod)||' '||a.attnotnull||' '||a.attidentity::text||' '||coalesce(pg_get_expr(d.adbin,d.adrelid),'-') as p from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid=t.oid and a.attnum>0 and not a.attisdropped
   union all select 'constraint '||c.convalidated||' '||replace(pg_get_constraintdef(c.oid),'public.','') from pg_constraint c where c.conrelid=t.oid and c.contype<>'n'
   union all select 'index '||i.indisvalid||' '||replace(pg_get_indexdef(i.indexrelid),'public.','') from pg_index i where i.indrelid=t.oid and i.indisunique) x) as now from t),
l as (select * from public.rose_image_limits where provider='cloudflare'),e as (select * from public.rose_image_engines where kind='cloudflare'),
s as (select coalesce(paused,false) as paused from public.rose_exec_settings where id),
u as (select coalesce(sum(neurons) filter(where day=public.rose_image_day(clock_timestamp())),0) as today,coalesce(sum(calls) filter(where day=public.rose_image_day(clock_timestamp())),0) as calls,coalesce(sum(neurons),0) as ever,coalesce(sum(calls),0) as ever_calls,coalesce(max(neurons),0) as highest from public.rose_image_usage),
w as (select x.*,exists(select 1 from public.shop_admins a where a.user_id=x.user_id) as admin from public.rose_image_workers x),
job as (select case when to_regclass('cron.job') is null then 'pg_cron is not here' else coalesce(substring(query_to_xml('select schedule||case when active then '''' else '' but switched off'' end as v from cron.job where jobname=''rose-image-worker''',false,true,'')::text from '<v>([^<]*)</v>'),'not scheduled') end as v),
q as (select count(*) filter(where status='queued') as waiting,count(*) filter(where status='running') as running,count(*) filter(where status='succeeded') as made,count(*) filter(where status='failed') as failed,count(*) filter(where status in ('stale','cancelled')) as dropped,
  count(*) filter(where status='failed' and finished_at>clock_timestamp()-interval '1 day') as failed_today,count(*) filter(where status='queued' and next_attempt_at<clock_timestamp()-interval '30 minutes') as late,
  (select string_agg(c||' x'||n,', ' order by c) from (select error_code c,count(*) n from public.rose_image_jobs where error_code is not null and created_at>clock_timestamp()-interval '7 days' group by 1) z) as codes from public.rose_image_jobs),
-- Saved files that a worker made, and exact copies of them.
copies as (select a.kind,a.image_type,a.people,exists(select 1 from public.rose_image_jobs j where j.asset_id=a.id) as drafted,
   a.people='amanda' and not exists(select 1 from public.rose_image_jobs j where j.subject='authorized_likeness' and j.asset_id is not null and j.result_md5=btrim(o.metadata->>'eTag','"') and j.result_size::text=o.metadata->>'size') as invented,
   exists(select 1 from public.rose_exec_tasks k where k.kind='image' and k.status='done' and k.output->>'asset_id'=a.id::text) as attached,
   exists(select 1 from public.rose_exec_releases r where r.state='live' and r.source_path=a.object_path) as live
  from public.rose_exec_assets a join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=a.object_path where public.rose_image_worker_copy(btrim(o.metadata->>'eTag','"'),o.metadata->>'size')),
prints as materialized (select public.rose_image_private_print(o) as p,coalesce(btrim(o.metadata->>'eTag','"') ~ '^[0-9a-f]{32}$',false) as sum from storage.objects o where o.bucket_id='rose-private-originals'),
rows(n,item,result,detail) as (
 select 1,'Likeness photos stay here',case when likeness_transfer then 'STOP' else 'PASS' end,case when likeness_transfer then 'Sending likeness photos to Cloudflare is ON. Note: '||coalesce(likeness_transfer_note,'none') else 'No likeness photo can be sent' end from l
 union all select 2,'Daily limit',case when daily_neurons>4500 then 'STOP' when daily_neurons>2000 then 'LOOK' else 'PASS' end,daily_neurons||' neurons a day, about '||daily_neurons/110||' images. Cloudflare gives 10,000 a day free; this database never allows more than 4,500, so that two days together stay below it' from l
 union all select 3,'Never above the free allowance',case when highest>4500 then 'STOP' else 'PASS' end,'Highest day so far: '||highest||' neurons, counted before each call' from u
 union all select 4,'Counted today (UTC) and in total','NOTE',today||' neurons in '||calls||' calls today; '||ever||' in '||ever_calls||' calls in total. Cloudflare must not show more than this, unless the account is used elsewhere too' from u
 union all select 5,'Engine',case when enabled and on_now>1 then 'STOP' when enabled then 'NOTE' else 'PASS' end,case when enabled then 'ON'||case when automatic then ', automatic' else ', on request only' end else 'Off' end||'. Free plan: '||coalesce(free_plan_confirmation,'not confirmed')||'. Terms: '||coalesce(terms_confirmation,'not confirmed') from (select *,count(*) filter(where enabled) over() as on_now from e) z
 union all select 6,'Test pattern engine',case when enabled then 'STOP' else 'PASS' end,case when enabled then 'It is on. It must stay off here' else 'Off' end from public.rose_image_engines where kind='test'
 union all select 7,'Provider pause',case when stopped_until>clock_timestamp() and stop_reason='provider_configuration' then 'STOP' when stopped_until>clock_timestamp() then 'LOOK' else 'PASS' end,
  case when stopped_until>clock_timestamp() then 'No calls until '||to_char(stopped_until at time zone 'UTC','YYYY-MM-DD HH24:MI "UTC"')||': '||coalesce(stop_reason,'?')||case when stop_reason='provider_configuration' then '. Cloudflare refused the token or the account' else '' end else 'None' end from l
 union all select 8,'Worker account',case when count(*) filter(where admin)>0 or count(*) filter(where active)>1 then 'STOP' when count(*) filter(where active)=0 then 'LOOK' else 'PASS' end,
  count(*) filter(where active)||' active, last seen '||coalesce(to_char(max(last_seen_at) at time zone 'UTC','YYYY-MM-DD HH24:MI "UTC"'),'never')||case when count(*) filter(where admin)>0 then '. ONE IS ALSO AN ADMINISTRATOR' else '' end from w
 union all select 9,'Requests',case when late>0 and exists(select 1 from e where enabled) and not (select paused from s) and not exists(select 1 from l where stopped_until>clock_timestamp()) then 'STOP' when failed_today>0 then 'LOOK' else 'PASS' end,
  format('%s waiting (%s for over 30 minutes), %s running, %s made, %s failed (%s in the last day), %s dropped. Codes this week: %s',waiting,late,running,made,failed,failed_today,dropped,coalesce(codes,'none')) from q
 union all select 10,'Drafts from the worker','NOTE',count(*)||' saved, all private, typed AI and not attached until a person has looked. '||count(*) filter(where a.people is null)||' still without an answer to who is shown' from public.rose_image_jobs j join public.rose_exec_assets a on a.id=j.asset_id
 union all select 11,'Every worker picture is typed AI',case when count(*)=0 then 'PASS' else 'STOP' end,count(*)||' with another type' from public.rose_image_jobs j join public.rose_exec_assets a on a.id=j.asset_id where a.image_type is distinct from 'ai'
 union all select 11.5,'No copy of a worker picture has another type',case when count(*)=0 then 'PASS' else 'STOP' end,count(*)||' saved by hand as a photo, a layout or a reference, or without a type; '||count(*) filter(where attached)||' attached, '||count(*) filter(where live)||' live. Way out: correct the type to AI, or take it down' from copies where kind<>'campaign_image' or image_type is distinct from 'ai'
 union all select 11.7,'Who is shown was answered before use',case when count(*) filter(where attached or live)>0 then 'STOP' when count(*) filter(where not drafted)>0 then 'LOOK' else 'PASS' end,count(*) filter(where attached)||' worker pictures or copies attached and '||count(*) filter(where live)||' live without an answer; '||count(*) filter(where not drafted)||' of all copies saved by hand have none' from copies where kind='campaign_image' and people is null
 union all select 11.8,'Nothing made without her likeness is recorded as Amanda',case when count(*)=0 then 'PASS' else 'STOP' end,count(*)||' such pictures; '||count(*) filter(where attached)||' attached, '||count(*) filter(where live)||' live. Way out: correct who is shown, or take it down' from copies where kind='campaign_image' and invented
 union all select 11.9,'Files of the photo library are remembered',case when missing>0 then 'STOP' when unknown+sizeless>0 then 'LOOK' else 'PASS' end,case when missing>0 then 'The library was installed or changed after the queue. Run image_generation_queue.sql again' else unknown||' private files not remembered (an upload in progress counts). If it stays, run image_generation_queue.sql again' end
  ||case when sizeless>0 then '. '||sizeless||' more have no size and cannot be remembered: repair or delete them in Storage' else '' end from (select (select count(*) from (values('rose_private_images'),('rose_private_image_references')) v(x) where to_regclass('public.'||x) is not null and not exists(select 1 from pg_trigger g where g.tgrelid=to_regclass('public.'||x) and g.tgname='rose_image_private_note' and g.tgenabled='O' and g.tgfoid=to_regprocedure('public.rose_image_private_note()'))) as missing,
   (select count(*) from prints f where f.p is not null and not exists(select 1 from public.rose_image_audit a where a.event='private_file' and a.detail->>'size'=f.p->>'size' and a.detail->>'md5' is not distinct from f.p->>'md5' and (f.p->>'md5' is not null or a.detail->>'upload' is not distinct from f.p->>'upload'))) as unknown,
   (select count(*) from prints f where f.p is null) as sizeless) z
 union all select 11.95,'Product pictures can be compared',case when gone or every+same+was>0 then 'LOOK' else 'PASS' end,
  case when gone then 'EVERY product picture is stopped: the bucket rose-private-originals is missing' when every>0 then 'EVERY product picture is stopped: '||every||' private files have neither a usable checksum nor a size. Repair or delete them in Storage' else 'No private file stops every product picture' end
  ||case when same>0 then '. '||same||' private files without a usable checksum stop pictures of exactly the same size: repair or delete them, then run image_generation_queue.sql again' else '' end
  ||case when was>0 then '. '||was||' such files are remembered and stop pictures of exactly the same size. If they were repaired, run image_generation_queue.sql again. Otherwise only saving the product picture again helps' else '' end
  from (select to_regclass('public.rose_private_images') is not null and not exists(select 1 from storage.buckets where id='rose-private-originals') as gone,(select count(*) from prints f where f.p is null and not f.sum) as every,
   (select count(*) from prints f where f.p is not null and not f.sum) as same,public.rose_image_private_unclear() as was) z
 union all select 12,'Schedule','NOTE',v||case when (select paused from s) then '. The Executive worker is paused, so nothing is made' else '' end from job
 union all select 13,'All eight tables are here',case when count(*) filter(where oid is null)=0 then 'PASS' else 'STOP' end,coalesce('Missing: '||string_agg(tbl,', ' order by tbl) filter(where oid is null),count(*)||' tables') from t
 union all select 14,'Only administrators can read them, nobody can write',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce(string_agg(v,'; ' order by v),'As installed') from rights
 union all select 15,'Row security and its rules',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce(string_agg(v,'; ' order by v),'As installed') from rules
 union all select 16,'History protection and triggers',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce(string_agg(v,'; ' order by v),'As installed') from triggers
 union all select 17,'Columns, limits and constraints',case when count(*) filter(where now is distinct from parts)=0 then 'PASS' else 'STOP' end,coalesce('Different from this repository: '||string_agg(tbl,', ' order by tbl) filter(where now is distinct from parts),'As installed') from found
)
select result,item,detail from (select 0 as n,'OVERALL' as item,case when bool_or(result='STOP') then 'STOP' when bool_or(result='LOOK') then 'LOOK' else 'PASS' end as result,'Checked '||to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD HH24:MI "UTC"') as detail from rows
 union all select n,item,result,detail from rows) x order by n;
