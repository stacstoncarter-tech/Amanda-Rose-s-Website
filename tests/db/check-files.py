#!/usr/bin/env python3
# Writes database/executive_publication_preflight.sql and _verify.sql. Do not edit those two by hand.
# Run it through: bash tests/db/rehearsal-checks.sh --rebuild
# That applies the repository's own files to a disposable database, records every function, rule, grant,
# trigger, constraint, index, column and view they create, and passes the lists here. Read the diff
# afterwards: whatever is recorded becomes what production is compared with.
import os,sys
L=sys.argv[1]+'/'; OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../database/')
def lines(f): return '' if len(sys.argv)>2 else ',\n'.join(x for x in open(L+f,encoding='utf-8').read().splitlines() if x)
pre=lines('fn-pre'); post=lines('fn-post')
FP="md5(regexp_replace(p.prosrc,'\\s','','g')||'|'||p.prosecdef||'|'||p.provolatile::text||'|'||coalesce(array_to_string(p.proconfig,','),''))"
VAL="""val as materialized (
 -- Each query runs only when every table and column it names exists, and may be read, so a problem is reported
 -- instead of stopping this check. query_to_xml is only a way to run them without creating anything.
 select k,case when not exists(select 1 from unnest(needs) n where not exists(select 1 from pg_attribute a
   where a.attrelid=to_regclass(split_part(n,'.',1)||'.'||split_part(n,'.',2)) and a.attname=split_part(n,'.',3) and not a.attisdropped and has_table_privilege(a.attrelid,'SELECT')))
  then substring(query_to_xml('select ('||q||') as v',false,true,'')::text from '<v>([^<]*)</v>') end as v from dyn
),"""
RECORD="""
 ('sum offers',array['public.shopping_offers.id'],$q$select count(*)||' rows, '||coalesce(left(md5(string_agg(md5(x::text),'' order by x.id)),12),'-') from public.shopping_offers x$q$),
 ('sum admins',array['public.shop_admins.user_id'],$q$select count(*)||' rows, '||coalesce(left(md5(string_agg(md5(x::text),'' order by x.user_id)),12),'-') from public.shop_admins x$q$),
 ('sum agents',array['public.rose_exec_agents.id'],$q$select count(*)||' rows, '||coalesce(left(md5(string_agg(md5(x::text),'' order by x.id collate \"C\")),12),'-') from public.rose_exec_agents x$q$),
 ('sum assets',array['public.rose_exec_assets.id'],$q$select count(*)||' rows, '||coalesce(left(md5(string_agg(md5(x::text),'' order by x.id)),12),'-') from public.rose_exec_assets x$q$),
 ('sum files',array['storage.objects.id','storage.objects.bucket_id','storage.objects.name','storage.objects.metadata'],$q$select count(*)||' rows, '||coalesce(left(md5(string_agg(md5(concat_ws('|',x.id,x.name,x.metadata)),'' order by x.id)),12),'-') from storage.objects x where bucket_id<>'rose-campaign-public'$q$),
 ('n campaigns',array['public.rose_exec_campaigns.id'],'select count(*) from public.rose_exec_campaigns'),
 ('n tasks',array['public.rose_exec_tasks.id'],'select count(*) from public.rose_exec_tasks'),
 ('n events',array['public.rose_exec_events.id'],'select count(*) from public.rose_exec_events'),
 ('last tick',array['public.rose_exec_settings.last_tick'],$q$select to_char(last_tick at time zone 'UTC','YYYY-MM-DD HH24:MI:SS "UTC"') from public.rose_exec_settings$q$),"""
RECROWS=""" union all select 90,'Compare: products','RECORD',v from val where k='sum offers'
 union all select 91,'Compare: administrators','RECORD',v from val where k='sum admins'
 union all select 92,'Compare: agents','RECORD',v from val where k='sum agents'
 union all select 93,'Compare: private artwork records','RECORD',v from val where k='sum assets'
 union all select 94,'Compare: stored files, public campaign copies excluded','RECORD',v from val where k='sum files'
 union all select 95,'Compare: campaigns','RECORD',v||' rows' from val where k='n campaigns'
 union all select 96,'Compare: tasks','RECORD',v||' rows' from val where k='n tasks'
 union all select 97,'Compare: activity log (grows)','RECORD',v||' rows' from val where k='n events'
 union all select 98,'Compare: last worker run (must be later after the release)','RECORD',v from val where k='last tick'
"""
TAIL="""select result,item,detail from (
 select 0 as grp,0 as n,case when bool_or(result='STOP') then 'STOP' when bool_or(result='REVIEW') then 'REVIEW' when bool_or(result='WAIT') then 'WAIT' else 'PASS' end as result,'OVERALL' as item,
  count(*) filter(where result='STOP')||' stop, '||count(*) filter(where result='REVIEW')||' to review, '||count(*) filter(where result='WAIT')||' wait, '||count(*) filter(where result='PASS')||' pass. %s' as detail from checks
 union all select array_position(array['STOP','REVIEW','WAIT','PASS','NOTE','RECORD'],result),n,result,item,coalesce(detail,'cannot be read') from checks) r order by grp,n;
"""
KNOWN="'id','name','category','url','image','code','description','featured','status','expires','created_at','updated_at','brand_logo','promo_genre','publish_at','unpublish_at','catalog','catalog_brand_name','catalog_brand_slug','catalog_search_document'"
def may(r): return "(select case when has_function_privilege(oid,%s,'execute') then 'y' else 'n' end from pg_roles where rolname='"+r+"')"
ACL="concat("+",".join(may(r)%"p.oid" for r in ('anon','authenticated','service_role'))+")"
# ---- Access rules, shared by both files ----
def nrm(x):
    # Line breaks differ between versions; the repeated administrator test is shortened so a person can read it.
    return "replace(regexp_replace("+x+",'\\s+',' ','g'),'(EXISTS ( SELECT 1 FROM shop_admins a WHERE (a.user_id = ( SELECT auth.uid() AS uid))))','<administrator>')"
def rolelist(x): return "(select string_agg(case when z=0 then 'public' else z::regrole::text end,',' order by case when z=0 then 'public' else z::regrole::text end collate \"C\") from unnest("+x+") z)"
INV="""rel as materialized (select c.oid,c.relkind::text as kind,c.relrowsecurity as rls,c.relforcerowsecurity as forced,c.relacl,c.relowner,c.reloptions,s.nspname||'.'||c.relname as name,
  case when s.nspname='storage' then 'storage' when c.relname in ('shopping_offers','shop_admins') then 'shop' else 'rose' end as grp
 from pg_class c join pg_namespace s on s.oid=c.relnamespace where c.relkind in ('r','p','v','m','f','S') and
  (s.nspname='public' and (c.relname like 'rose\\_exec\\_%' or c.relname in ('shopping_offers','shop_admins','rose_offer_catalog','rose_public_catalog')) or s.nspname='storage' and c.relname in ('objects','buckets'))),
pol as (select r.grp,r.name,r.name||': '||p.polname as key,p.polcmd::text as cmd,p.polpermissive as adds,@ROLES@ as roles,@Q@ as q,@C@ as c from pg_policy p join rel r on r.oid=p.polrelid),
inv(grp,kind,key,val) as materialized (
 select grp,'table',name,case kind when 'r' then 'table, row security '||case when rls then 'on' else 'OFF' end||case when forced and grp='rose' then ', forced' else '' end when 'v' then 'view' when 'S' then 'sequence' else 'kind '||kind end from rel
 union all select grp,'rule',key,case cmd when 'r' then 'read' when 'a' then 'insert' when 'w' then 'update' when 'd' then 'delete' else 'all actions' end||case when adds then '' else ' (restrictive)' end||' for '||roles||coalesce(' using '||q,'')||coalesce(' with check '||c,'') from pol
 union all select grp,'grant',r.name||' for '||o.rolname,case when r.kind='S' then concat(case when has_sequence_privilege(o.oid,r.oid,'USAGE') then 'U' end,case when has_sequence_privilege(o.oid,r.oid,'SELECT') then 'r' end,case when has_sequence_privilege(o.oid,r.oid,'UPDATE') then 'w' end)
   else concat(case when has_table_privilege(o.oid,r.oid,'SELECT') then 'r' end,case when has_table_privilege(o.oid,r.oid,'INSERT') then 'a' end,case when has_table_privilege(o.oid,r.oid,'UPDATE') then 'w' end,case when has_table_privilege(o.oid,r.oid,'DELETE') then 'd' end,
    case when has_table_privilege(o.oid,r.oid,'TRUNCATE') then 'D' end,case when has_table_privilege(o.oid,r.oid,'REFERENCES') then 'x' end,case when has_table_privilege(o.oid,r.oid,'TRIGGER') then 't' end) end||case when o.rolname='anon' or o.rolname='authenticated' then coalesce((select ' plus '||string_agg(x.privilege_type||case when x.is_grantable then ' (may pass on)' else '' end,',' order by x.privilege_type collate "C") from aclexplode(r.relacl) x
     where x.grantee=o.oid and (x.is_grantable or x.privilege_type='MAINTAIN' and not has_table_privilege(o.oid,r.oid,'TRUNCATE'))),'') else '' end
  from rel r cross join pg_roles o where o.rolname in ('anon','authenticated','service_role')
 union all select grp,'other grant',r.name||' for '||case when x.grantee=0 then 'public' else x.grantee::regrole::text end,string_agg(x.privilege_type,',' order by x.privilege_type collate "C") from rel r cross join lateral aclexplode(r.relacl) x
  where x.grantee<>r.relowner and not exists(select 1 from pg_roles o where o.oid=x.grantee and o.rolname in ('anon','authenticated','service_role')) group by 1,2,3
 union all select grp,'column grant',r.name||'.'||a.attname||' for '||case when x.grantee=0 then 'public' else x.grantee::regrole::text end,string_agg(x.privilege_type,',' order by x.privilege_type collate "C") from rel r join pg_attribute a on a.attrelid=r.oid and not a.attisdropped cross join lateral aclexplode(a.attacl) x where x.grantee<>r.relowner group by 1,2,3
 union all select grp,'trigger',r.name||': '||t.tgname,@TRG@||case t.tgenabled when 'O' then '' when 'D' then ' DISABLED' else ' enabled as '||t.tgenabled::text end||' [function in '||s.nspname||case when r.grp='rose' then '' else ', '||left(md5(f.prosrc),12) end||']'
  from rel r join pg_trigger t on t.tgrelid=r.oid and not t.tgisinternal join pg_proc f on f.oid=t.tgfoid join pg_namespace s on s.oid=f.pronamespace
 union all select grp,'constraint',r.name||': '||c.conname||' enforcement','DISABLED' from rel r join pg_trigger t on t.tgrelid=r.oid and t.tgisinternal and t.tgenabled not in ('O','A') join pg_constraint c on c.oid=t.tgconstraint group by 1,2,3
 union all select grp,'rewrite rule',r.name||': '||w.rulename,pg_get_ruledef(w.oid) from rel r join pg_rewrite w on w.ev_class=r.oid and w.rulename<>'_RETURN'
 union all select grp,'inheritance',r.name,'linked with '||i.inhrelid::regclass||' and '||i.inhparent::regclass from rel r join pg_inherits i on r.oid in (i.inhrelid,i.inhparent)
 union all select grp,'constraint',r.name||': '||c.conname,@CON@ from rel r join pg_constraint c on c.conrelid=r.oid and c.contype in ('p','u','f','c','x')
 union all select grp,'index',r.name||': '||i.indexrelid::regclass,@IDX@||case when i.indisvalid and i.indisready and i.indislive then '' else ' NOT USABLE' end from rel r join pg_index i on i.indrelid=r.oid where r.grp='rose' or i.indisunique
 union all select grp,'column',r.name||'.'||a.attname,format_type(a.atttypid,a.atttypmod)||case when a.attnotnull then ' not null' else '' end||case a.attidentity when '' then '' else ' identity '||a.attidentity::text end||case a.attgenerated when '' then '' else ' generated' end||coalesce(' default '||pg_get_expr(d.adbin,d.adrelid),'')
  from rel r join pg_attribute a on a.attrelid=r.oid and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=r.oid and d.adnum=a.attnum where r.kind='r' and r.name<>'public.shopping_offers' and r.grp<>'storage'
 union all select grp,'view',r.name,@VIEW@||' options '||coalesce(array_to_string(r.reloptions,','),'none')||case when r.relowner=(select relowner from pg_class where oid=to_regclass('public.rose_exec_campaigns')) then '' else ' owned by '||r.relowner::regrole end from rel r where r.kind='v'
)"""
for a,b in (('@ROLES@',rolelist('p.polroles')),('@Q@',nrm('pg_get_expr(p.polqual,p.polrelid)')),('@C@',nrm('pg_get_expr(p.polwithcheck,p.polrelid)')),('@TRG@',nrm('pg_get_triggerdef(t.oid)')),('@CON@',nrm('pg_get_constraintdef(c.oid)')),('@IDX@',nrm('pg_get_indexdef(i.indexrelid)')),('@VIEW@',nrm('pg_get_viewdef(r.oid)'))): INV=INV.replace(a,b)
if len(sys.argv)>2: print('with '+INV); sys.exit()   # used to record the lists

ONE="(\\(@ = '[^']+'::text\\)|\\(@ = ANY \\(ARRAY\\['[^']+'::text(, '[^']+'::text)*\\]\\)\\))"
def limited(e):
    one="replace($r$"+ONE+"$r$,'@',case when name='storage.buckets' then 'id' else 'bucket_id' end)"
    return f"({e} !~ 'rose-executive-assets|rose-campaign-public' and ({e} ~ ('^'||{one}||'$') or {e} ~ ('^\\('||{one}||' AND ') or {e} ~ ('^\\(.* AND '||{one}||'\\)$')))"
# Expressions a rule really applies: USING for everything but insert, WITH CHECK (or USING in its place) for writes.
SEC=INV+f""",
known as (select kind,key,val from exp where needs is null or to_regclass(needs) is not null),
wrong(kind,txt) as (
 select i.kind,i.key||' is "'||i.val||'"'||coalesce(' but should be "'||(select string_agg(e.val,'" or "') from known e where e.kind=i.kind and e.key=i.key)||'"',', which this release does not create') from inv i
  where (i.grp='rose' or i.kind='table' or i.grp='storage' and i.kind='rule' and exists(select 1 from known e where e.kind='rule' and e.key=i.key)) and not exists(select 1 from known e where e.kind=i.kind and e.key=i.key and e.val=i.val)
 union all select distinct e.kind,e.key||' is missing' from known e where not exists(select 1 from inv i where i.kind=e.kind and i.key=e.key)),
others as (select o.grp,o.name,o.key||' is "'||i.val||'"' as txt,case
  when not adds or roles !~ '(^|,)(public|anon|authenticated)(,|$)' and roles !~ '[^,_a-z]' and string_to_array(roles,',')<@array['postgres','service_role','supabase_admin','supabase_storage_admin'] then 'REVIEW'
  when o.grp='storage' and {limited('e1')} and {limited('e2')} then 'NOTE'
  when o.name='storage.buckets' and cmd='r' then 'REVIEW'
  when o.grp='storage' then 'STOP'
  when o.name='public.shop_admins' and cmd='r' and e1 !~ 'auth\\.uid\\(\\)' then 'STOP'
  when o.name='public.shopping_offers' and cmd='r' and e1='true' then 'STOP'
  -- A write must depend on the administrator list or on a function a person can look up.
  when cmd<>'r' and (regexp_replace(e1,'auth\\.(uid|role|jwt|email)\\(\\)|now\\(\\)','','g') !~ 'FROM shop_admins|[a-z0-9_"]\\(' or regexp_replace(e2,'auth\\.(uid|role|jwt|email)\\(\\)|now\\(\\)','','g') !~ 'FROM shop_admins|[a-z0-9_"]\\(') then 'STOP'
  else 'REVIEW' end as result
 from (select *,case when cmd='a' then replace(coalesce(c,'true'),'<administrator>','(EXISTS ( SELECT 1 FROM shop_admins))') else replace(coalesce(q,'true'),'<administrator>','(EXISTS ( SELECT 1 FROM shop_admins WHERE auth.uid()))') end as e1,
   case when cmd in ('r','d') then replace(coalesce(q,'true'),'<administrator>','(EXISTS ( SELECT 1 FROM shop_admins))') else replace(coalesce(c,q,'true'),'<administrator>','(EXISTS ( SELECT 1 FROM shop_admins))') end as e2 from pol where grp<>'rose') o
 join inv i on i.kind='rule' and i.key=o.key where not exists(select 1 from known e where e.kind='rule' and e.key=o.key)),
ways(txt) as ( -- views and functions outside this release that can hand out these tables
 select distinct 'view '||w.ev_class::regclass||' reads '||d.refobjid::regclass||' with '||coalesce(array_to_string(v.reloptions,','),'the rights of its owner')||', definition '||left(md5(pg_get_viewdef(v.oid)),12)||', open to '||coalesce((select string_agg(rolname,',' order by rolname) from pg_roles where rolname in ('anon','authenticated') and has_table_privilege(oid,v.oid,'SELECT')),'neither visitors nor signed-in users')
  from pg_depend d join pg_rewrite w on w.oid=d.objid and d.classid='pg_rewrite'::regclass join pg_class v on v.oid=w.ev_class where d.refclassid='pg_class'::regclass and d.refobjid in (select oid from rel) and w.ev_class not in (select oid from rel)
 union all select 'function '||p.oid::regprocedure||' runs with the rights of its owner '||p.proowner::regrole||', body '||left(md5(p.prosrc),12) from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where p.prosecdef and s.nspname not in ('pg_catalog','information_schema') and not (s.nspname='public' and (p.proname like 'rose\\_exec\\_%' or p.proname='rose_public_campaign')) and p.prosrc ~* 'rose_exec|rose_ops|shopping_offers|shop_admins|storage[.](objects|buckets)|execute'
   and exists(select 1 from pg_roles where rolname in ('anon','authenticated') and has_function_privilege(oid,p.oid,'execute') and has_schema_privilege(oid,s.oid,'usage'))),
catfn(sig,want,acl) as (values -- shop functions the public view and the administrator pages use
@CAT@
),
ask(n,item,why,txt) as ( -- things this repository does not define: a person has to read them once
 select 60,'Products: rules and access','Visitors may only read published products, and only administrators may write',string_agg(txt,'; ' order by txt collate "C") from (select txt from others where name='public.shopping_offers' and result<>'STOP' union all select kind||' '||key||' is "'||val||'"' from inv where grp='shop' and key ~ '^public[.]shopping_offers' and kind not in ('table','rule')) z
 union all select 61,'Administrator list: rules and access','A person may at most see their own entry, and nobody may add one from the website',string_agg(txt,'; ' order by txt collate "C") from (select txt from others where name='public.shop_admins' and result<>'STOP' union all select kind||' '||key||' is "'||val||'"' from inv where grp='shop' and key ~ '^public[.]shop_admins' and kind not in ('table','rule')) z
 union all select 62,'Stored files: settings made by Supabase','Normal Supabase settings, plus any rule that this check could not classify',string_agg(txt,'; ' order by txt collate "C") from (select txt from others where grp='storage' and result='REVIEW' union all select kind||' '||key||' is "'||val||'"' from inv where grp='storage' and kind not in ('table','rule')) z
 union all select 63,'Unexpected columns on shopping_offers','Every extra column becomes part of an approval. Confirm that none changes by itself, such as a view counter',string_agg(a.attname||' '||format_type(a.atttypid,a.atttypmod),', ' order by a.attname) from pg_attribute a where a.attrelid=to_regclass('public.shopping_offers') and a.attnum>0 and not a.attisdropped and a.attname not in ({KNOWN})
 union all select 64,'Other ways to these tables','Each must refuse visitors and other signed-in users',string_agg(txt,'; ' order by txt collate "C") from ways
 union all select 65,'Shop functions','Different from this repository, so read them',string_agg(sig||coalesce(' has body '||got||' and access '||a,' is missing'),'; ' order by sig collate "C") from (select sig,want,acl,{FP} as got,{ACL} as a from catfn left join pg_proc p on p.oid=to_regprocedure('public.'||sig)) z where got is distinct from want or a is distinct from acl
 union all select 66,'Sign-in function auth.uid()','It must return the ID in the signed-in person''s token and nothing else',(select regexp_replace(pg_get_functiondef(p.oid),'\\s+',' ','g') from pg_proc p where p.oid=to_regprocedure('auth.uid()') and md5(regexp_replace(p.prosrc,'\\s','','g')||p.prosecdef)<>'@UID@')
),
sec(n,item,result,detail) as (
 select 50+o::int,'Exactly as released: '||what,case when count(w.txt)=0 then 'PASS' else 'STOP' end,coalesce(left(string_agg(w.txt,'; ' order by w.txt collate "C"),3000),(select count(*) from known e where e.kind=any(k))||' checked')
  from (values(1,'tables and row security',array['table','inheritance']),(2,'rules on campaign tables and campaign files',array['rule','rewrite rule']),(3,'who may use campaign tables',array['grant','other grant','column grant']),(4,'triggers',array['trigger']),
   (5,'columns and constraints',array['column','constraint']),(6,'indexes',array['index']),(7,'the public product view',array['view'])) v(o,what,k) left join wrong w on w.kind=any(k) group by o,what,k
 union all select 58,'No unsafe rule on products, administrators or stored files',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce(string_agg(grp||' '||txt,'; ' order by txt collate "C")||'. A file rule stops here unless its text proves that it covers only other buckets','None found') from others where result='STOP'
 union all select 59,'Website roles',case when count(x)=0 then 'PASS' else 'STOP' end,coalesce(string_agg(x,'; '),'Visitors and signed-in users have no extra rights') from (
   select rolname||' bypasses row security or can create roles' as x from pg_roles where rolname in ('anon','authenticated','authenticator') and (rolsuper or rolbypassrls or rolcreaterole)
   union all select member::regrole||' also has the rights of '||roleid::regrole from pg_auth_members where member in (select oid from pg_roles where rolname in ('anon','authenticated'))
   union all select rolname||' may create objects in the public schema' from pg_roles where rolname in ('anon','authenticated') and has_schema_privilege(oid,'public','create')
   union all select 'This session does not look in the public schema first, so names below cannot be trusted. Open a new editor tab' where (current_schemas(false))[1] is distinct from 'public') z
 union all select n,item,case when txt is null or code in (select confirmed.code from confirmed) then 'PASS' else 'REVIEW' end,case when txt is null then 'Nothing to review' else case when code in (select confirmed.code from confirmed) then 'Confirmed by a person, ' else '' end||'code '||code||'. '||why||'. Found: '||txt end from (select *,left(md5(item||txt),12) as code from ask) z
 union all select 67,'File rules for other buckets only','NOTE',coalesce(string_agg(txt,'; ' order by txt collate "C"),'None') from others where result='NOTE'
)"""
SEC=SEC.replace('@CAT@',lines('fn-cat')).replace('@UID@',open(L+'uid').read().strip())
NEED=['shop_admins.user_id','rose_exec_settings.paused','rose_exec_settings.last_tick','rose_exec_settings.capture_from','rose_exec_agents.id','rose_exec_agents.active',
 'rose_exec_campaigns.id','rose_exec_campaigns.product_id','rose_exec_campaigns.product','rose_exec_campaigns.status','rose_exec_campaigns.updated_at',
 'rose_exec_tasks.id','rose_exec_tasks.campaign_id','rose_exec_tasks.kind','rose_exec_tasks.agent_id','rose_exec_tasks.status','rose_exec_tasks.reason','rose_exec_tasks.output','rose_exec_tasks.updated_at',
 'rose_exec_events.campaign_id','rose_exec_events.event','rose_exec_events.detail','rose_exec_assets.id','rose_exec_assets.object_path','rose_exec_assets.kind','rose_exec_assets.campaign_id','rose_exec_assets.source_revision','rose_exec_assets.reference_id','rose_exec_assets.source_note','rose_public_catalog.id']
need=",".join("'public.%s'"%x for x in NEED)+",'storage.buckets.id','storage.buckets.public','storage.buckets.file_size_limit','storage.buckets.allowed_mime_types','storage.objects.id','storage.objects.bucket_id','storage.objects.name','storage.objects.metadata','storage.objects.version','storage.objects.created_at','storage.objects.updated_at'"
CRONJOBS="""
 ('jobs',array['cron.job.command','cron.job.username','cron.job.active','cron.job.database','cron.job.schedule'],$q$select count(*) from cron.job where command ilike '%rose_exec_tick%'$q$),
 ('good jobs',array['cron.job.command','cron.job.username','cron.job.active','cron.job.database','cron.job.schedule'],$q$select count(*) from cron.job where command ilike '%rose_exec_tick%' and active and username in ('postgres','supabase_admin') and database=current_database()$q$),
 ('job list',array['cron.job.command','cron.job.username','cron.job.active','cron.job.database','cron.job.schedule'],$q$select string_agg(schedule||', runs as '||username||case when active then '' else ', INACTIVE' end||case when database=current_database() then '' else ', other database' end,'; ') from cron.job where command ilike '%rose_exec_tick%'$q$),"""
CRONROW="""select %d,'Worker schedule',case when (select v from val where k='jobs')='1' and (select v from val where k='good jobs')='1' then 'PASS' else 'STOP' end,
  case when (select v from val where k='jobs') is null then 'pg_cron is not installed or not readable, so the worker schedule cannot be confirmed'
   when (select v from val where k='jobs')='0' then 'No scheduled job runs rose_exec_tick, or it belongs to a role this account cannot see'
   else 'Expected exactly one active job owned by postgres. Found: '||(select v from val where k='job list') end"""
TABS="'public.rose_exec_settings','public.rose_exec_agents','public.rose_exec_campaigns','public.rose_exec_tasks','public.rose_exec_events','public.rose_exec_assets'"

p=f"""-- READ-ONLY check to run BEFORE executive_publication_gate.sql and executive_publication_release.sql.
-- Paste all of it into the SQL editor and run it as "postgres". It is one SELECT: it creates and changes nothing.
-- First row: OVERALL. Apply the files only when it says PASS.
--   STOP = do not apply; the detail says why.   WAIT = nothing is wrong, do what it says and run this again.
--   NOTE = read it.   RECORD = keep it, to compare with executive_publication_verify.sql afterwards.
--   REVIEW = this repository cannot say whether it is right. Read what is printed. If it is safe, put its code in the
--   list below and run this again. A code stops working when anything it covers changes. How: see the runbook.
-- PASS proves, for this database at this moment: every campaign table, campaign file rule, grant, column grant, trigger,
-- constraint, index and function, and the public product view, is exactly what the files in database/ create, with
-- nothing extra; and a person has confirmed the products table, the administrator list and Supabase's own settings.
-- PASS does not prove: that a backup exists or restores; that a confirmed rule is right; that every listed
-- administrator should be one; that sign-in, hosted Storage or the website work; anything about other tables,
-- Edge Functions, API keys or project settings; or that nobody changes something afterwards.
-- See EXECUTIVE_PUBLICATION_RUNBOOK.md. Generated by tests/db/check-files.py, tested by tests/db/rehearsal-checks.sh.
with confirmed(code) as (values ('') -- REVIEW codes a person has confirmed, for example: (values (''),('0123456789ab'))
),
fn(sig,want,acl) as (values -- functions before this release, as created by the files in database/
{pre}
),
have as (select p.oid,p.proname,{FP} as got
 from pg_proc p where p.pronamespace='public'::regnamespace and (p.proname like 'rose\\_exec\\_%' or p.proname='rose_public_campaign')),
offer as (select a.attname::text as col,format_type(a.atttypid,a.atttypmod) as typ from pg_attribute a where a.attrelid=to_regclass('public.shopping_offers') and a.attnum>0 and not a.attisdropped),
me as (select * from pg_roles where rolname=current_user),
dyn(k,needs,q) as (values{CRONJOBS}{RECORD}
 ('paused',array['public.rose_exec_settings.paused'],'select paused from public.rose_exec_settings'),
 ('admins',array['public.shop_admins.user_id'],'select count(*) from public.shop_admins'),
 ('private bucket',array['storage.buckets.public'],$q$select public from storage.buckets where id='rose-executive-assets'$q$),
 ('public bucket',array['storage.buckets.public','storage.buckets.file_size_limit','storage.buckets.allowed_mime_types'],$q$select case when file_size_limit is distinct from 10485760 or allowed_mime_types is distinct from array['image/jpeg','image/png','image/webp'] then 'other limits' else 'same limits' end from storage.buckets where id='rose-campaign-public'$q$),
 ('public files',array['storage.objects.bucket_id'],$q$select count(*) from storage.objects where bucket_id='rose-campaign-public'$q$),
 ('no checksum',array['storage.objects.bucket_id','storage.objects.metadata'],$q$select count(*) filter(where coalesce(metadata->>'eTag','') !~ '^"?[0-9a-f]{{32}}(-[0-9]+)?"?$' or coalesce(metadata->>'size','') !~ '^[1-9][0-9]{{0,8}}$' or coalesce(metadata->>'mimetype','') not in ('image/png','image/jpeg','image/webp'))||' of '||count(*) from storage.objects where bucket_id='rose-executive-assets'$q$),
 ('ready',array['public.rose_exec_campaigns.status'],$q$select count(*) from public.rose_exec_campaigns where status='ready'$q$),
 ('quality',array['public.rose_exec_tasks.kind','public.rose_exec_tasks.status'],$q$select count(*) from public.rose_exec_tasks where kind='quality' and status='done'$q$),
 ('distribution',array['public.rose_exec_tasks.kind','public.rose_exec_tasks.status'],$q$select count(*) from public.rose_exec_tasks where kind='distribution' and status='done'$q$),
 ('changed',array['public.rose_exec_campaigns.product','public.shopping_offers.catalog','public.shopping_offers.image','public.shopping_offers.description','public.shopping_offers.url'],$q$select count(*) from public.rose_exec_campaigns c join public.shopping_offers p on p.id=c.product_id where c.status<>'archived' and c.product-'source_updated_at' is distinct from jsonb_build_object('name',p.name,'category',p.category,'url',p.url,'image',p.image,'description',p.description,'catalog',p.catalog)$q$),
 ('assigned',array['rose_ops.commands.status'],$q$select count(*) from rose_ops.commands where status='assigned'$q$)
),
{VAL}
exp(needs,kind,key,val) as (values -- what the files in database/ create@STAGE@
@EXP@
),
{SEC},
checks(n,item,result,detail) as (
 select 1,'PostgreSQL version',case when current_setting('server_version_num')::int between 160000 and 179999 then 'PASS' else 'STOP' end,
  current_setting('server_version')||'. The migrations are tested on 16 and 17 only'
 union all select 2,'Account running this',case when (select rolname='postgres' or rolname='rose_test_owner' from me) and (select rolsuper or rolbypassrls from me) then 'PASS' else 'STOP' end,
  current_user||case when (select rolsuper or rolbypassrls from me) then '' else ' does not bypass row security' end||'. Must be postgres and bypass row security'
 union all select 3,'Roles',case when count(*)=4 then 'PASS' else 'STOP' end,'Found '||coalesce(string_agg(rolname,', ' order by rolname),'none')||'; anon, authenticated, authenticator and service_role are needed'
  from pg_roles where rolname in ('anon','authenticated','service_role','authenticator')
 union all select 4,'Tables and columns this needs',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Missing: '||string_agg(x,', '),'All present')
  from unnest(array[{need}]) x
  where not exists(select 1 from pg_attribute a where a.attrelid=to_regclass(split_part(x,'.',1)||'.'||split_part(x,'.',2)) and a.attname=split_part(x,'.',3) and not a.attisdropped)
 union all select 6,'Missing or different columns on shopping_offers',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce(string_agg(w.col||case when o.col is null then ' is missing' else ' should be '||w.typ||', is '||o.typ end,'; '),'None')
  from (values('id','uuid'),('name','any'),('category','any'),('url','any'),('image','any'),('code','any'),('description','any'),('featured','any'),('status','any'),('expires','any'),('created_at','timestamp with time zone'),('updated_at','timestamp with time zone'),
   ('publish_at','timestamp with time zone'),('unpublish_at','timestamp with time zone'),('catalog','jsonb'),('brand_logo','any'),('promo_genre','any'),('catalog_brand_name','any'),('catalog_brand_slug','any'),('catalog_search_document','any')) w(col,typ) left join offer o using(col)
  where o.col is null or (w.typ<>'any' and w.typ<>o.typ)
 union all select 9,'Missing functions',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Missing: '||string_agg(sig,', '),'All 12 present') from fn where to_regprocedure('public.'||sig) is null
 union all select 10,'Functions match this repository',case when count(*)=0 then 'PASS' else 'STOP' end,
  coalesce('Different from the repository: '||string_agg(sig,', ')||'. Applying would replace a version nobody has compared, and the rollback would not bring it back','The rollback restores what is live now') from fn join have on have.oid=to_regprocedure('public.'||sig) where got<>want
 union all select 11,'Release not applied yet',case when count(*)=0 then 'PASS' else 'STOP' end,
  case when count(*)=0 then 'None of its functions exist' else count(*)||' unknown or newer functions exist'||case when bool_or(proname='rose_public_campaign') and bool_or(proname='rose_exec_publication_status') then ' (both files look applied: use executive_publication_verify.sql)'
   when bool_or(proname='rose_public_campaign') then ' (the gate was rolled back before the release file: set every live publication to down before applying, see the runbook)'
   when bool_or(proname='rose_exec_publication_status') then ' (the gate file looks applied without the release file)' else '' end||': '||left(string_agg(have.oid::regprocedure::text,', '),300) end
  from have where not exists(select 1 from fn where to_regprocedure('public.'||sig)=have.oid)
 union all select 12,'Leftover tables',case when to_regclass('public.rose_exec_worker_failures') is not null then 'STOP' when count(*)>0 then 'NOTE' else 'PASS' end,
  case when to_regclass('public.rose_exec_worker_failures') is not null then 'rose_exec_worker_failures exists, so the gate file is partly or wholly applied' else coalesce(string_agg(t,', ')||' kept as history from an earlier rollback; the rows below check them','None') end
  from unnest(array['public.rose_exec_reviews','public.rose_exec_releases']) t where to_regclass(t) is not null
 union all select 15,'Who may call each function now',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Wrong access: '||string_agg(sig||' '||got||' instead of '||acl,', '),'Exactly as the repository grants it') from (select sig,acl,{ACL} as got from fn join pg_proc p on p.oid=to_regprocedure('public.'||sig)) z where got<>acl
 union all select 13,'Bulk image intake is not installed',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Found '||string_agg(x,', '),'Correct: it is not part of this release')
  from (select relname::text x from pg_class where relkind='r' and relnamespace='public'::regnamespace and relname ~ 'intake|original_images' union all select 'function '||proname from pg_proc where pronamespace='public'::regnamespace and proname ~ '^rose_(image_)?intake') z
 union all select 14,'Ownership of tables and functions',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Not owned by this account: '||string_agg(x,', '),'This account can change them')
  from (select c.oid::regclass::text x from pg_class c where c.oid in (select to_regclass(t) from unnest(array[{TABS}]) t) and not pg_has_role(c.relowner,'USAGE')
   union all select sig from fn join pg_proc p on p.oid=to_regprocedure('public.'||sig) where not pg_has_role(p.proowner,'USAGE')) z
 union all select 17,'Storage privileges',case when to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then 'STOP' when count(*)=0 then 'PASS' else 'STOP' end,
  coalesce('This account lacks '||string_agg(pr||' on '||t,', '),'This account can read and lock stored files and create the public bucket') from (values('storage.objects','SELECT'),('storage.objects','UPDATE'),('storage.buckets','SELECT'),('storage.buckets','INSERT'),('storage.buckets','UPDATE')) w(t,pr)
  where to_regclass(t) is not null and not has_table_privilege(to_regclass(t),pr)
 union all select 18,'May create storage policies',case when pg_has_role(c.relowner,'USAGE') then 'PASS' when exists(select 1 from pg_policies where schemaname='storage' and policyname='rose_exec_storage_read') then 'NOTE' else 'STOP' end,
  case when pg_has_role(c.relowner,'USAGE') then 'Yes' else 'This account does not own storage.objects. Hosted projects usually allow it anyway, and the existing campaign policies '||case when exists(select 1 from pg_policies where schemaname='storage' and policyname='rose_exec_storage_read') then 'show that it worked before' else 'are missing' end||'. If it is refused, the release file changes nothing' end
  from pg_class c where c.oid=to_regclass('storage.objects')
 union all select 20,'Private artwork bucket is private',case when v='false' then 'PASS' else 'STOP' end,case v when 'false' then 'Yes' when 'true' then 'It is PUBLIC' else 'Bucket rose-executive-assets not found' end from val where k='private bucket'
 union all select 21,'Public campaign bucket',case when (select v from val where k='public bucket') is null then 'PASS' when (select v from val where k='public bucket')='same limits' and (select v from val where k='public files')='0' then 'PASS' else 'STOP' end,
  case when (select v from val where k='public bucket') is null then 'Not there yet; the release file creates it' else 'Exists with '||(select v from val where k='public bucket')||' and '||(select v from val where k='public files')||' files. The release file needs the same limits and no files' end
 union all select 22,'Administrators',case when v::int>0 then 'PASS' else 'STOP' end,coalesce(v,'0')||' found. At least one is needed to review and publish' from val where k='admins'
 union all {CRONROW % 23}
 union all select 24,'Worker is paused',case v when 'true' then 'PASS' when 'false' then 'WAIT' else 'STOP' end,case v when 'true' then 'Yes' when 'false' then 'Not yet. Pause it just before applying, then run this check again' else 'The settings row is missing' end from val where k='paused'
 union all select 25,'Worker is not running now',case when count(*)=0 then 'PASS' else 'WAIT' end,case when count(*)=0 then 'Not running' else 'A run is in progress. Wait for it to finish and run this again' end
  from pg_locks where locktype='advisory' and classid=0 and objid=76230291 and database=(select oid from pg_database where datname=current_database())
 union all select 26,'Tables are not in use',case when count(*)=0 then 'PASS' else 'WAIT' end,case when count(*)=0 then 'No other session is using the campaign tables' else count(*)||' other session(s) are using them. Run this again; if it stays, close other editor tabs. Applying would give up after 3 seconds and change nothing' end
  from (select distinct pid from pg_locks where locktype='relation' and pid<>pg_backend_pid() and database=(select oid from pg_database where datname=current_database()) and relation in (select to_regclass(t) from unnest(array[{TABS},'public.shop_admins','public.shopping_offers']) t)) z
 union all select 27,'Distribution not already marked done',case when v='0' then 'PASS' else 'STOP' end,coalesce(v,'unknown')||' task(s). Nothing could publish before this release, and the migration does not correct them' from val where k='distribution'
 union all select 40,'Backup','NOTE','Not checked here. Confirm one was taken today and has been restored somewhere, and that stored files were copied separately'
 union all select 41,'Approvals that will be cleared','NOTE',(select v from val where k='ready')||' campaign(s) marked ready and '||(select v from val where k='quality')||' completed quality task(s). They go back to queued, and the old values are kept in the activity log'
 union all select 42,'Campaigns whose product changed','NOTE','Up to '||v||'. The new worker notices edits the old one missed: on its first runs these lose their artwork, link and review evidence and must be prepared again' from val where k='changed'
 union all select 43,'Stored artwork without a usable checksum','NOTE',v||'. Campaigns using those files cannot be published' from val where k='no checksum'
 union all select 44,'Functions that write to products','NOTE',coalesce(string_agg(p.oid::regprocedure::text,', '),'None')||'. Check that none runs by itself' from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname not in ('pg_catalog','information_schema') and p.prosrc ~* '(insert[[:space:]]+into|update|delete[[:space:]]+from)[[:space:]]+(only[[:space:]]+)?(public[.])?shopping_offers'
 union all select 45,'Coordination ledger','NOTE',case when to_regclass('rose_ops.commands') is null then 'Not installed' else coalesce(v,'?')||' active assignment(s). While the worker is paused, no new assignment can be claimed' end from val where k='assigned'
{RECROWS} union all select * from sec)
"""
p=p.replace('@STAGE@',' before this release; history tables count only when they exist').replace('@EXP@',lines('exp-pre'))
p+=TAIL%'Apply only on PASS'
open(OUT+'executive_publication_preflight.sql','w',encoding='utf-8').write(p)

NEWT="'public.rose_exec_reviews','public.rose_exec_releases','public.rose_exec_worker_failures'"
v=f"""-- READ-ONLY check to run AFTER executive_publication_gate.sql and executive_publication_release.sql.
-- Paste all of it into the SQL editor and run it as "postgres". It is one SELECT: it creates and changes nothing.
-- First row: OVERALL.
--   STOP = something is wrong or only partly applied. Do not release the frontend.
--   WAIT = correct so far, do what it says and run this again. Expected until the worker is resumed and has run.
--   RECORD = compare with the RECORD rows of executive_publication_preflight.sql.
--   REVIEW = this repository cannot say whether it is right. Read what is printed. If it is safe, put its code in the
--   list below and run this again. A code stops working when anything it covers changes. How: see the runbook.
-- PASS proves, for this database at this moment: every campaign table, campaign file rule, grant, column grant, trigger,
-- constraint, index and function, and the public product view, is exactly what the files in database/ create, with
-- nothing extra; and a person has confirmed the products table, the administrator list and Supabase's own settings.
-- PASS does not prove: that a backup exists or restores; that a confirmed rule is right; that every listed
-- administrator should be one; that sign-in, hosted Storage or the website work; anything about other tables,
-- Edge Functions, API keys or project settings; or that nobody changes something afterwards.
-- See EXECUTIVE_PUBLICATION_RUNBOOK.md. Generated by tests/db/check-files.py, tested by tests/db/rehearsal-checks.sh.
with confirmed(code) as (values ('') -- REVIEW codes a person has confirmed, for example: (values (''),('0123456789ab'))
),
fn(sig,want,acl) as (values -- every function after this release; acl = anon, authenticated, service_role
{post}
),
have as (select p.oid,p.proname,p.proowner,{FP} as got
 from pg_proc p where p.pronamespace='public'::regnamespace and (p.proname like 'rose\\_exec\\_%' or p.proname='rose_public_campaign')),
dyn(k,needs,q) as (values{CRONJOBS}{RECORD}
 ('paused',array['public.rose_exec_settings.paused'],'select paused from public.rose_exec_settings'),
 ('tick age',array['public.rose_exec_settings.last_tick'],'select floor(extract(epoch from now()-last_tick)/60) from public.rose_exec_settings'),
 ('last run',array['cron.job_run_details.status','cron.job_run_details.jobid','cron.job_run_details.start_time','cron.job.command'],$q$select status||coalesce(': '||left(return_message,120),'') from cron.job_run_details where status in ('succeeded','failed') and jobid in (select jobid from cron.job where command ilike '%rose_exec_tick%') order by start_time desc limit 1$q$),
 ('failures',array['public.rose_exec_worker_failures.product_id'],'select count(*) from public.rose_exec_worker_failures'),
 ('false ready',case when exists(select 1 from fn left join have on have.oid=to_regprocedure('public.'||sig) where got is distinct from want) then array['missing.missing.missing'] else array['public.rose_exec_campaigns.status'] end,
  $q$select count(*) from public.rose_exec_campaigns c where (c.status='ready' or exists(select 1 from public.rose_exec_tasks t where t.campaign_id=c.id and t.kind='quality' and t.status='done')) and not public.rose_exec_publication_approved(c.id)$q$),
 ('live',array['public.rose_exec_releases.state'],$q$select count(*) from public.rose_exec_releases where state='live'$q$),
 ('unfinished',array['public.rose_exec_releases.state'],$q$select count(*) from public.rose_exec_releases where state='preparing'$q$),
 ('false done',array['public.rose_exec_releases.state'],$q$select count(*) from public.rose_exec_tasks t where t.kind='distribution' and t.status='done' and not exists(select 1 from public.rose_exec_releases r where r.campaign_id=t.campaign_id and r.state='live')$q$),
 ('cleared',array['public.rose_exec_events.event'],$q$select count(*) from public.rose_exec_events where event='review_gate_reset'$q$),
 ('private bucket',array['storage.buckets.public'],$q$select public from storage.buckets where id='rose-executive-assets'$q$),
 ('public bucket',array['storage.buckets.public'],$q$select case when public and file_size_limit=10485760 and allowed_mime_types=array['image/jpeg','image/png','image/webp'] then 'ok' else 'wrong settings' end from storage.buckets where id='rose-campaign-public'$q$)
),
{VAL}
exp(needs,kind,key,val) as (values -- what the files in database/ create@STAGE@
@EXP@
),
{SEC},
checks(n,item,result,detail) as (
 select 1,'All functions installed',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Missing: '||left(string_agg(sig,', '),400),'All 47 present') from fn where to_regprocedure('public.'||sig) is null
 union all select 2,'Functions are the released versions',case when count(*)=0 then 'PASS' else 'STOP' end,
  coalesce('Different: '||string_agg(sig,', ')||case when bool_or(sig like 'rose_exec_publication_status%') and count(*)=2 then '. The gate file was applied after the release file: apply executive_publication_release.sql now' else '. An older file may have been applied again' end,'All match')
  from fn join have on have.oid=to_regprocedure('public.'||sig) where got<>want
 union all select 3,'No unknown functions',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce(left(string_agg(have.oid::regprocedure::text,', '),300),'None') from have where not exists(select 1 from fn where to_regprocedure('public.'||sig)=have.oid)
 union all select 4,'Who may call each function',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Wrong access: '||left(string_agg(sig||' '||got||' instead of '||acl,', '),400),'Exactly as intended') from (
   select sig,acl,concat({may('anon')%'o'},{may('authenticated')%'o'},{may('service_role')%'o'}) got
   from (select sig,acl,to_regprocedure('public.'||sig) o from fn) y where o is not null) z where got<>acl
 union all select 5,'Function owner',case when count(*)=0 then 'PASS' else 'STOP' end,coalesce('Owned by an account that cannot bypass row security: '||left(string_agg(have.oid::regprocedure::text,', '),300),'Every owner bypasses row security') from have join pg_roles r on r.oid=proowner where not (rolsuper or rolbypassrls)
 union all select 11,'Public campaign bucket',case when v='ok' then 'PASS' else 'STOP' end,case v when 'ok' then 'Public, images only, 10 MB at most' else coalesce(v,'Missing') end from val where k='public bucket'
 union all select 12,'Private artwork bucket is private',case when v='false' then 'PASS' else 'STOP' end,case v when 'false' then 'Yes' when 'true' then 'It is PUBLIC' else 'Bucket rose-executive-assets not found' end from val where k='private bucket'
 union all select 13,'No approval without a valid review',case when v='0' then 'PASS' else case when (select v from val where k='paused')='false' and v is not null then 'WAIT' else 'STOP' end end,coalesce(v||' campaign(s) marked ready or reviewed without a current approval. The worker corrects changed evidence on its next run','The approval check is missing') from val where k='false ready'
 union all select 14,'Distribution only done while live',case when v='0' then 'PASS' else 'STOP' end,coalesce(v,'?')||' task(s) say done without a live publication' from val where k='false done'
 union all {CRONROW % 15}
 union all select 16,'Worker is running again',case v when 'false' then 'PASS' when 'true' then 'WAIT' else 'STOP' end,case v when 'false' then 'Not paused' when 'true' then 'Still paused. Resume it when every other row passes, wait ten minutes, then run this again' else 'The settings row is missing' end from val where k='paused'
 union all select 17,'Worker has run recently',case when v::numeric between -1 and 9 then 'PASS' else 'WAIT' end,coalesce('Last completed run '||v||' minute(s) ago','It has never completed a run')||'. It must be later than the time recorded before the release. It runs every 5 minutes; if this stays above 9 once resumed, stop and investigate' from val where k='tick age'
 union all select 18,'Last scheduled run succeeded',case when v like 'succeeded%' then 'PASS' when v is null then 'WAIT' else 'STOP' end,coalesce(v,'No finished run is recorded yet') from val where k='last run'
 union all select 19,'Products the worker could not process',case when v='0' then 'PASS' else 'STOP' end,coalesce(v,'?')||'. Details: select * from public.rose_exec_worker_failures' from val where k='failures'
 union all select 40,'Live on the website now','NOTE',coalesce(v,'?')||' campaign(s), and '||coalesce((select v from val where k='unfinished'),'?')||' unfinished. Must be 0 straight after the first apply' from val where k='live'
 union all select 41,'Approvals cleared by the migration','NOTE',coalesce(v,'?')||' campaign(s); old values are in the activity log as review_gate_reset' from val where k='cleared'
{RECROWS} union all select * from sec)
"""
v=v.replace('@STAGE@',' after this release').replace('@EXP@',lines('exp-post'))
v+=TAIL%'The release is healthy only on PASS'
open(OUT+'executive_publication_verify.sql','w',encoding='utf-8').write(v)
