-- READ-ONLY check to run BEFORE executive_publication_gate.sql and executive_publication_release.sql.
-- Paste all of it into the SQL editor and run it as "postgres". It is one SELECT: it creates and changes nothing.
-- First row: OVERALL. Apply the files only when it says PASS.
--   STOP = do not apply; the detail says why.   WAIT = nothing is wrong, do what it says and run this again.
--   NOTE = read it.   RECORD = keep it, to compare with executive_publication_verify.sql afterwards.
-- PASS does not prove that a backup exists or restores, that hosted Storage records checksums for new files,
-- or that sign-in works. See EXECUTIVE_PUBLICATION_RUNBOOK.md. Tested by tests/db/rehearsal-checks.sh.
with fn(sig,want,acl) as (values -- functions before this release, as created by the files in database/
  ('rose_exec_assert_admin()','cbf44186023a8b79cfd3269058ab8119','nyy'),
  ('rose_exec_attach_affiliate(uuid,text,text)','399b46141d368bcb96b523902f32ab7e','nyy'),
  ('rose_exec_attach_asset(uuid,uuid,text)','fdd603e8dccd1e6c4a8c218868456d8c','nyy'),
  ('rose_exec_capture_mobile(jsonb,text)','6ccaaec5cdb31cf03e6ce34729599a5f','nyy'),
  ('rose_exec_current_campaign(uuid)','bc41fdfa344548029ef3d9c90d969532','nyy'),
  ('rose_exec_enqueue(uuid)','8d7c65b91ef315486722468ba2fc3133','nyy'),
  ('rose_exec_record_output(uuid,text,text,text)','2a2108340e3ab237df79feeb4e0de872','nyy'),
  ('rose_exec_register(text,text,text,text)','99b427234201280d7ea03f0749481f30','nyy'),
  ('rose_exec_register_asset(text,text,uuid,uuid,text)','f28acebeafd11d5ae3415c81dc24dff9','nyy'),
  ('rose_exec_specialist(text)','1659839ff689785a59381047f35b6976','nyy'),
  ('rose_exec_task_state(uuid,text,text,jsonb)','60cd8c4846ac274e08bc212257944ef6','nyy'),
  ('rose_exec_tick()','5853d9d17b0e46289b07f4f69de54f80','nyy')
),
have as (select p.oid,p.proname,md5(regexp_replace(p.prosrc,'\s','','g')||'|'||p.prosecdef||'|'||p.provolatile::text||'|'||coalesce(array_to_string(p.proconfig,','),'')) as got
 from pg_proc p where p.pronamespace='public'::regnamespace and (p.proname like 'rose\_exec\_%' or p.proname='rose_public_campaign')),
offer as (select a.attname::text as col,format_type(a.atttypid,a.atttypmod) as typ from pg_attribute a where a.attrelid=to_regclass('public.shopping_offers') and a.attnum>0 and not a.attisdropped),
me as (select * from pg_roles where rolname=current_user),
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
 ('admins',array['public.shop_admins.user_id'],'select count(*) from public.shop_admins'),
 ('private bucket',array['storage.buckets.public'],$q$select public from storage.buckets where id='rose-executive-assets'$q$),
 ('public bucket',array['storage.buckets.public','storage.buckets.file_size_limit','storage.buckets.allowed_mime_types'],$q$select case when file_size_limit is distinct from 10485760 or allowed_mime_types is distinct from array['image/jpeg','image/png','image/webp'] then 'other limits' else 'same limits' end from storage.buckets where id='rose-campaign-public'$q$),
 ('public files',array['storage.objects.bucket_id'],$q$select count(*) from storage.objects where bucket_id='rose-campaign-public'$q$),
 ('no checksum',array['storage.objects.bucket_id','storage.objects.metadata'],$q$select count(*) filter(where coalesce(metadata->>'eTag','') !~ '^"?[0-9a-f]{32}(-[0-9]+)?"?$' or coalesce(metadata->>'size','') !~ '^[1-9][0-9]{0,8}$' or coalesce(metadata->>'mimetype','') not in ('image/png','image/jpeg','image/webp'))||' of '||count(*) from storage.objects where bucket_id='rose-executive-assets'$q$),
 ('ready',array['public.rose_exec_campaigns.status'],$q$select count(*) from public.rose_exec_campaigns where status='ready'$q$),
 ('quality',array['public.rose_exec_tasks.kind','public.rose_exec_tasks.status'],$q$select count(*) from public.rose_exec_tasks where kind='quality' and status='done'$q$),
 ('distribution',array['public.rose_exec_tasks.kind','public.rose_exec_tasks.status'],$q$select count(*) from public.rose_exec_tasks where kind='distribution' and status='done'$q$),
 ('changed',array['public.rose_exec_campaigns.product','public.shopping_offers.catalog','public.shopping_offers.image','public.shopping_offers.description','public.shopping_offers.url'],$q$select count(*) from public.rose_exec_campaigns c join public.shopping_offers p on p.id=c.product_id where c.status<>'archived' and c.product-'source_updated_at' is distinct from jsonb_build_object('name',p.name,'category',p.category,'url',p.url,'image',p.image,'description',p.description,'catalog',p.catalog)$q$),
 ('assigned',array['rose_ops.commands.status'],$q$select count(*) from rose_ops.commands where status='assigned'$q$)
),
val as materialized (
 -- Each query runs only when every table and column it names exists, and may be read, so a problem is reported
 -- instead of stopping this check. query_to_xml is only a way to run them without creating anything.
 select k,case when not exists(select 1 from unnest(needs) n where not exists(select 1 from pg_attribute a
   where a.attrelid=to_regclass(split_part(n,'.',1)||'.'||split_part(n,'.',2)) and a.attname=split_part(n,'.',3) and not a.attisdropped and has_table_privilege(a.attrelid,'SELECT')))
  then substring(query_to_xml('select ('||q||') as v',false,true,'')::text from '<v>([^<]*)</v>') end as v from dyn
),
checks(n,item,result,detail) as (
 select 1,'PostgreSQL version',case when current_setting('server_version_num')::int between 160000 and 179999 then 'PASS' else 'STOP' end,
  current_setting('server_version')||'. The migrations are tested on 16 and 17 only'
 union all select 2,'Account running this',case when (select rolname='postgres' or rolname='rose_test_owner' from me) and (select rolsuper or rolbypassrls from me) then 'PASS' else 'STOP' end,
  current_user||case when (select rolsuper or rolbypassrls from me) then '' else ' does not bypass row security' end||'. Must be postgres and bypass row security'
 union all select 3,'Roles',case when count(*)=4 then 'PASS' else 'STOP' end,'Found '||coalesce(string_agg(rolname,', ' order by rolname),'none')||'; anon, authenticated, authenticator and service_role are needed'
  from pg_roles where rolname in ('anon','authenticated','service_role','authenticator')
 union all select 4,'Tables and columns this needs',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Missing: '||string_agg(x,', '),'All present')
  from unnest(array['public.shop_admins.user_id','public.rose_exec_settings.paused','public.rose_exec_settings.last_tick','public.rose_exec_settings.capture_from','public.rose_exec_agents.id','public.rose_exec_agents.active','public.rose_exec_campaigns.id','public.rose_exec_campaigns.product_id','public.rose_exec_campaigns.product','public.rose_exec_campaigns.status','public.rose_exec_campaigns.updated_at','public.rose_exec_tasks.id','public.rose_exec_tasks.campaign_id','public.rose_exec_tasks.kind','public.rose_exec_tasks.agent_id','public.rose_exec_tasks.status','public.rose_exec_tasks.reason','public.rose_exec_tasks.output','public.rose_exec_tasks.updated_at','public.rose_exec_events.campaign_id','public.rose_exec_events.event','public.rose_exec_events.detail','public.rose_exec_assets.id','public.rose_exec_assets.object_path','public.rose_exec_assets.kind','public.rose_exec_assets.campaign_id','public.rose_exec_assets.source_revision','public.rose_exec_assets.reference_id','public.rose_exec_assets.source_note','public.rose_public_catalog.id','storage.buckets.id','storage.buckets.public','storage.buckets.file_size_limit','storage.buckets.allowed_mime_types','storage.objects.id','storage.objects.bucket_id','storage.objects.name','storage.objects.metadata','storage.objects.version','storage.objects.created_at','storage.objects.updated_at']) x
  where not exists(select 1 from pg_attribute a where a.attrelid=to_regclass(split_part(x,'.',1)||'.'||split_part(x,'.',2)) and a.attname=split_part(x,'.',3) and not a.attisdropped)
 union all select 5,'Unexpected columns on shopping_offers',case when count(*)=0 then 'PASS' else 'STOP' end,
  coalesce(string_agg(col||' '||typ,', ')||'. Every extra column becomes part of an approval. Stop until someone confirms that none changes by itself, such as a view counter','None') from offer where col not in ('id','name','category','url','image','code','description','featured','status','expires','created_at','updated_at','brand_logo','promo_genre','publish_at','unpublish_at','catalog','catalog_brand_name','catalog_brand_slug','catalog_search_document')
 union all select 6,'Missing or different columns on shopping_offers',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce(string_agg(w.col||case when o.col is null then ' is missing' else ' should be '||w.typ||', is '||o.typ end,'; '),'None')
  from (values('id','uuid'),('name','any'),('category','any'),('url','any'),('image','any'),('code','any'),('description','any'),('featured','any'),('status','any'),('expires','any'),('created_at','timestamp with time zone'),('updated_at','timestamp with time zone'),
   ('publish_at','timestamp with time zone'),('unpublish_at','timestamp with time zone'),('catalog','jsonb'),('brand_logo','any'),('promo_genre','any'),('catalog_brand_name','any'),('catalog_brand_slug','any'),('catalog_search_document','any')) w(col,typ) left join offer o using(col)
  where o.col is null or (w.typ<>'any' and w.typ<>o.typ)
 union all select 7,'Triggers on shopping_offers',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce(string_agg(tgname||' runs '||tgfoid::regproc,', ')||'. Stop until someone has read what it changes: anything it alters after a review cancels the approval','None')
  from pg_trigger where tgrelid=to_regclass('public.shopping_offers') and not tgisinternal
 union all select 8,'Triggers on campaign tables',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Unexpected: '||string_agg(tgname||' on '||tgrelid::regclass,', '),'None')
  from pg_trigger where not tgisinternal and tgrelid in (select to_regclass(x) from unnest(array['public.rose_exec_settings','public.rose_exec_agents','public.rose_exec_campaigns','public.rose_exec_tasks','public.rose_exec_events','public.rose_exec_assets']) x)
 union all select 9,'Missing functions',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Missing: '||string_agg(sig,', '),'All 12 present') from fn where to_regprocedure('public.'||sig) is null
 union all select 10,'Functions match this repository',case when count(*)=0 then 'PASS' else 'STOP' end,
  coalesce('Different from the repository: '||string_agg(sig,', ')||'. Applying would replace a version nobody has compared, and the rollback would not bring it back','The rollback restores what is live now') from fn join have on have.oid=to_regprocedure('public.'||sig) where got<>want
 union all select 11,'Release not applied yet',case when count(*)=0 then 'PASS' else 'STOP' end,
  case when count(*)=0 then 'None of its functions exist' else count(*)||' unknown or newer functions exist'||case when bool_or(proname='rose_public_campaign') and bool_or(proname='rose_exec_publication_status') then ' (both files look applied: use executive_publication_verify.sql)'
   when bool_or(proname='rose_public_campaign') then ' (the gate was rolled back before the release file: set every live publication to down before applying, see the runbook)'
   when bool_or(proname='rose_exec_publication_status') then ' (the gate file looks applied without the release file)' else '' end||': '||left(string_agg(have.oid::regprocedure::text,', '),300) end
  from have where not exists(select 1 from fn where to_regprocedure('public.'||sig)=have.oid)
 union all select 12,'Leftover tables',case when count(*) filter(where bad)>0 then 'STOP' when count(*)>0 then 'NOTE' else 'PASS' end,
  coalesce(string_agg(t||case when bad then ' is partly created, open to visitors or has another shape' else ' is kept history from an earlier rollback' end,', '),'None') from (
   select t,cols is distinct from (select string_agg(a.attname,',' order by a.attnum) from pg_attribute a where a.attrelid=to_regclass('public.'||t) and a.attnum>0 and not a.attisdropped)
     or not (select c.relrowsecurity from pg_class c where c.oid=to_regclass('public.'||t)) or has_table_privilege('anon',to_regclass('public.'||t),'SELECT') as bad from (values
    ('rose_exec_reviews','id,campaign_id,decision,fingerprint,binding,checks,evidence,offer_status,reviewer,created_at'),('rose_exec_worker_failures','removed by the rollback'),
    ('rose_exec_releases','id,campaign_id,product_id,review_id,fingerprint,source_path,public_path,size,etag,mimetype,shop_url,retailer_url,state,public_object,prepared_by,prepared_at,published_by,published_at,ended_by,ended_at,end_reason')) w(t,cols) where to_regclass('public.'||t) is not null
   union all select 'column gate_checked_at',true from pg_attribute where attrelid=to_regclass('public.rose_exec_campaigns') and attname='gate_checked_at' and not attisdropped) y
 union all select 13,'Bulk image intake is not installed',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Found '||string_agg(x,', '),'Correct: it is not part of this release')
  from (select relname::text x from pg_class where relkind='r' and relnamespace='public'::regnamespace and relname ~ 'intake|original_images' union all select 'function '||proname from pg_proc where pronamespace='public'::regnamespace and proname ~ '^rose_(image_)?intake') z
 union all select 14,'Ownership of tables and functions',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Not owned by this account: '||string_agg(x,', '),'This account can change them')
  from (select c.oid::regclass::text x from pg_class c where c.oid in (select to_regclass(t) from unnest(array['public.rose_exec_settings','public.rose_exec_agents','public.rose_exec_campaigns','public.rose_exec_tasks','public.rose_exec_events','public.rose_exec_assets']) t) and not pg_has_role(c.relowner,'USAGE')
   union all select sig from fn join pg_proc p on p.oid=to_regprocedure('public.'||sig) where not pg_has_role(p.proowner,'USAGE')) z
 union all select 15,'Row security is on',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('OFF for '||string_agg(c.oid::regclass::text,', '),'On for products, administrators, campaign tables and stored files')
  from pg_class c where not c.relrowsecurity and c.oid in (select to_regclass(t) from unnest(array['public.rose_exec_settings','public.rose_exec_agents','public.rose_exec_campaigns','public.rose_exec_tasks','public.rose_exec_events','public.rose_exec_assets','public.shopping_offers','public.shop_admins','storage.objects']) t)
 union all select 16,'Nobody can edit products without being an administrator',case when x is null then 'PASS' else 'STOP' end,coalesce('Open rule: '||x,'No open rule found') from (select string_agg(tablename||': '||policyname,', ') from pg_policies where schemaname='public' and tablename in ('shopping_offers','shop_admins') and cmd<>'SELECT'
    and roles&&array['public','anon','authenticated']::name[] and coalesce(qual,'true')='true' and coalesce(with_check,'true')='true') z(x)
 union all select 17,'Storage privileges',case when to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then 'STOP' when count(*)=0 then 'PASS' else 'STOP' end,
  coalesce('This account lacks '||string_agg(pr||' on '||t,', '),'This account can read and lock stored files and create the public bucket') from (values('storage.objects','SELECT'),('storage.objects','UPDATE'),('storage.buckets','SELECT'),('storage.buckets','INSERT'),('storage.buckets','UPDATE')) w(t,pr)
  where to_regclass(t) is not null and not has_table_privilege(to_regclass(t),pr)
 union all select 18,'May create storage policies',case when pg_has_role(c.relowner,'USAGE') then 'PASS' when exists(select 1 from pg_policies where schemaname='storage' and policyname='rose_exec_storage_read') then 'NOTE' else 'STOP' end,
  case when pg_has_role(c.relowner,'USAGE') then 'Yes' else 'This account does not own storage.objects. Hosted projects usually allow it anyway, and the existing campaign policies '||case when exists(select 1 from pg_policies where schemaname='storage' and policyname='rose_exec_storage_read') then 'show that it worked before' else 'are missing' end||'. If it is refused, the release file changes nothing' end
  from pg_class c where c.oid=to_regclass('storage.objects')
 union all select 19,'Storage policies are limited to one bucket',case when x is null then 'PASS' else 'STOP' end,coalesce('Read these, they may reach every bucket: '||x,'Every client policy names one bucket') from (select string_agg(policyname||' ('||cmd||')',', ') from pg_policies where schemaname='storage' and tablename='objects' and permissive='PERMISSIVE'
    and roles&&array['public','anon','authenticated']::name[] and (coalesce(qual,'bucket_id = ''') !~ '\(?bucket_id = ''' or coalesce(with_check,'bucket_id = ''') !~ '\(?bucket_id = ''' or concat(qual,with_check) ~ ' OR ')) z(x)
 union all select 20,'Private artwork bucket is private',case when v='false' then 'PASS' else 'STOP' end,case v when 'false' then 'Yes' when 'true' then 'It is PUBLIC' else 'Bucket rose-executive-assets not found' end from val where k='private bucket'
 union all select 21,'Public campaign bucket',case when (select v from val where k='public bucket') is null then 'PASS' when (select v from val where k='public bucket')='same limits' and (select v from val where k='public files')='0' then 'PASS' else 'STOP' end,
  case when (select v from val where k='public bucket') is null then 'Not there yet; the release file creates it' else 'Exists with '||(select v from val where k='public bucket')||' and '||(select v from val where k='public files')||' files. The release file needs the same limits and no files' end
 union all select 22,'Administrators',case when v::int>0 then 'PASS' else 'STOP' end,coalesce(v,'0')||' found. At least one is needed to review and publish' from val where k='admins'
 union all select 23,'Worker schedule',case when (select v from val where k='jobs')='1' and (select v from val where k='good jobs')='1' then 'PASS' else 'STOP' end,
  case when (select v from val where k='jobs') is null then 'pg_cron is not installed or not readable, so the worker schedule cannot be confirmed'
   when (select v from val where k='jobs')='0' then 'No scheduled job runs rose_exec_tick, or it belongs to a role this account cannot see'
   else 'Expected exactly one active job owned by postgres. Found: '||(select v from val where k='job list') end
 union all select 24,'Worker is paused',case v when 'true' then 'PASS' when 'false' then 'WAIT' else 'STOP' end,case v when 'true' then 'Yes' when 'false' then 'Not yet. Pause it just before applying, then run this check again' else 'The settings row is missing' end from val where k='paused'
 union all select 25,'Worker is not running now',case when count(*)=0 then 'PASS' else 'WAIT' end,case when count(*)=0 then 'Not running' else 'A run is in progress. Wait for it to finish and run this again' end
  from pg_locks where locktype='advisory' and classid=0 and objid=76230291 and database=(select oid from pg_database where datname=current_database())
 union all select 26,'Tables are not in use',case when count(*)=0 then 'PASS' else 'WAIT' end,case when count(*)=0 then 'No other session is using the campaign tables' else count(*)||' other session(s) are using them. Run this again; if it stays, close other editor tabs. Applying would give up after 3 seconds and change nothing' end
  from (select distinct pid from pg_locks where locktype='relation' and pid<>pg_backend_pid() and database=(select oid from pg_database where datname=current_database()) and relation in (select to_regclass(t) from unnest(array['public.rose_exec_settings','public.rose_exec_agents','public.rose_exec_campaigns','public.rose_exec_tasks','public.rose_exec_events','public.rose_exec_assets','public.shop_admins','public.shopping_offers']) t)) z
 union all select 27,'Distribution not already marked done',case when v='0' then 'PASS' else 'STOP' end,coalesce(v,'unknown')||' task(s). Nothing could publish before this release, and the migration does not correct them' from val where k='distribution'
 union all select 40,'Backup','NOTE','Not checked here. Confirm one was taken today and has been restored somewhere, and that stored files were copied separately'
 union all select 41,'Approvals that will be cleared','NOTE',(select v from val where k='ready')||' campaign(s) marked ready and '||(select v from val where k='quality')||' completed quality task(s). They go back to queued, and the old values are kept in the activity log'
 union all select 42,'Campaigns whose product changed','NOTE','Up to '||v||'. The new worker notices edits the old one missed: on its first runs these lose their artwork, link and review evidence and must be prepared again' from val where k='changed'
 union all select 43,'Stored artwork without a usable checksum','NOTE',v||'. Campaigns using those files cannot be published' from val where k='no checksum'
 union all select 44,'Functions that write to products','NOTE',coalesce(string_agg(p.oid::regprocedure::text,', '),'None')||'. Check that none runs by itself' from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname not in ('pg_catalog','information_schema') and p.prosrc ~* '(insert[[:space:]]+into|update|delete[[:space:]]+from)[[:space:]]+(only[[:space:]]+)?(public[.])?shopping_offers'
 union all select 45,'Coordination ledger','NOTE',case when to_regclass('rose_ops.commands') is null then 'Not installed' else coalesce(v,'?')||' active assignment(s). While the worker is paused, no new assignment can be claimed' end from val where k='assigned'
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
  count(*) filter(where result='STOP')||' stop, '||count(*) filter(where result='WAIT')||' wait, '||count(*) filter(where result='PASS')||' pass. Apply only on PASS' as detail from checks
 union all select array_position(array['STOP','WAIT','PASS','NOTE','RECORD'],result),n,result,item,coalesce(detail,'cannot be read') from checks) r order by grp,n;
