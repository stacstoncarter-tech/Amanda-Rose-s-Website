-- READ-ONLY check to run AFTER executive_social.sql. Paste all of it into the SQL editor and run it as "postgres".
-- It is one SELECT: it creates and changes nothing, and it never shows account numbers or post texts.
--   STOP = something is missing, different or open to the wrong people. Do not switch sending on.
--   LOOK = a person must decide whether this is intended right now, for example that sending is on.
-- PASS proves that the social tables, rights, functions and triggers are exactly what executive_social.sql creates.
-- It does not prove anything about the sender function, its secrets, Meta, or whether a backup exists.
-- The older executive_publication_verify.sql reports this file's trigger and functions; see SOCIAL_PUBLISHING.md.
-- The lists are generated: bash tests/db/social-verify.sh --rebuild
with fn(sig,want,acl) as (values -- acl = anon, authenticated, service_role
-- functions
  ('rose_social_approve(uuid,text,jsonb,text,text,text,integer)','0dd9e209a16816d93609380f604971e6','nyn'),
  ('rose_social_begin(uuid,uuid,text)','54e25137deaa57c3b6898d9ef312ce6e','nny'),
  ('rose_social_cancel(uuid)','4d2ccde88b84c0dd139d46e9e983adb0','nyn'),
  ('rose_social_clean(text)','ba5ace817c5590c062ad0e05d224af0c','nnn'),
  ('rose_social_configure(text,text,text)','489313ad4af602b232c04c652dac66ac','nyn'),
  ('rose_social_draft(uuid,text)','0ce868001b4f67902711b0c33247543f','nyn'),
  ('rose_social_guard()','3e368818d43ea910df4c7a1072deecdb','nnn'),
  ('rose_social_image_problem(text,rose_exec_releases)','ccf126fd20be67b173f7acadf478ec3a','nnn'),
  ('rose_social_image_type(rose_exec_releases)','3b5d3fced9a7df173225a86d6e479988','nnn'),
  ('rose_social_length(text)','0b0f2a98e632880af1cd17eaa8c62477','nnn'),
  ('rose_social_limit(text)','b5385834df19e621ea84772a5f7c7c0b','nnn'),
  ('rose_social_live(uuid)','d56b762ba99e96327a38e0e5307fbbe8','nnn'),
  ('rose_social_log(uuid,text,text,uuid)','843ca7b003e50b2dfcf76cc7609e0700','nnn'),
  ('rose_social_moment(text,text,text)','5cffa61996a8fdbbd2484a941aecf4fe','nnn'),
  ('rose_social_next()','c7e2f8f73f742c73220479e2b632f58a','nny'),
  ('rose_social_on(text)','de68f2402f2e7162aa4993e0d49bf742','nnn'),
  ('rose_social_opening(text)','a16fe584d331d5cc533cf38c84514b03','nnn'),
  ('rose_social_overview()','fa16dbba6f4733022b49031bc708b0a2','nyn'),
  ('rose_social_paused()','d33c73a475cf524d3caa19a66b95de0a','nnn'),
  ('rose_social_problem(rose_social_posts)','0af9ef3bdcc7508b740457960fb10abd','nnn'),
  ('rose_social_readback(uuid,text,text)','1a30e0b42f2bcca054d6910c874c447f','nny'),
  ('rose_social_release_down()','a94280813a26ee1474f83afe19cde266','nnn'),
  ('rose_social_remove(uuid,boolean)','cb6d20d3d68a2e99e2369e77fd56ce58','nyn'),
  ('rose_social_report(uuid,uuid,text,text,text)','04b4b2016d6aa618e43ae33948a7872a','nny'),
  ('rose_social_resolve(uuid,boolean)','d3f93b4c0f0bcbbc7a0d365cc5a38f38','nyn'),
  ('rose_social_set_zone(text)','61592ad03d999bdf136d34ad27c1857a','nyn'),
  ('rose_social_sweep()','32767bb9572fb8b38b83c6b0f10ffbfe','nny'),
  ('rose_social_switch(text,boolean)','80b13ef7e2118b4b44f78ca054f4418c','nyn'),
  ('rose_social_text_problem(text,text,text,text)','cc3a6b7f26f585c54143400798687701','nnn')
-- end
),
shape(want) as (values ('4e9fa8bc0d38317fe1adf3a9bdcd8ddd')),
have as (select p.oid,replace(p.oid::regprocedure::text,'public.','') sig,p.proowner,
  md5(regexp_replace(p.prosrc,'\s','','g')||'|'||p.prosecdef||'|'||p.provolatile::text||'|'||p.prorettype::regtype||'|'||coalesce(array_to_string(p.proconfig,','),'')) got,
  (select string_agg(case when has_function_privilege(r,p.oid,'execute') then 'y' else 'n' end,'' order by o) from unnest(array['anon','authenticated','service_role']) with ordinality u(r,o)) acl
 from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'rose\_social\_%'),
rel as (select c.* from pg_class c where c.relnamespace='public'::regnamespace and c.relname like 'rose\_social\_%' and c.relkind<>'i'),
got_shape as (select md5(string_agg(x,E'\n' order by x collate "C")) got,string_agg(x,E'\n' order by x collate "C") txt from (
  select r.relname||'.'||a.attname||' '||format_type(a.atttypid,a.atttypmod)||' '||a.attnotnull||' '||a.attidentity::text||' '||coalesce(pg_get_expr(d.adbin,d.adrelid),'') from rel r join pg_attribute a on a.attrelid=r.oid and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where r.relkind<>'S'
  union all select r.relname||' '||conname||' '||pg_get_constraintdef(c.oid) from pg_constraint c join rel r on r.oid=c.conrelid where c.contype<>'n'
  union all select r.relname||' '||pg_get_indexdef(i.indexrelid) from pg_index i join rel r on r.oid=i.indrelid
  union all select r.relname||' '||t.tgenabled::text||' '||pg_get_triggerdef(t.oid) from pg_trigger t join rel r on r.oid=t.tgrelid where not t.tgisinternal) s(x)),
-- Read through query_to_xml, so that a missing table gives an answer instead of an error.
live as (select case when to_regclass('public.rose_social_settings') is not null and to_regclass('public.rose_social_posts') is not null then query_to_xml('select enabled::text "on",coalesce(off_reason,'''') why,(select count(*) from public.rose_social_posts where state in (''scheduled'',''preparing'')) waiting,(select count(*) from public.rose_social_posts where state in (''scheduled'',''preparing'') and scheduled_at<=now()) due,(select count(*) from public.rose_social_posts where state in (''sending'',''removing'',''needs_review'',''remove_by_hand'')) hand from public.rose_social_settings',false,true,'') end x),
job as (select case when to_regclass('cron.job') is not null then (xpath('//n/text()',query_to_xml('select count(*) n from cron.job where active and (jobname=''rose-social-sender'' or command like ''%social_sender_url%'')',false,true,'')))[1]::text::int else 0 end n),
answers(pos,item,result,detail) as (
 select 1,'Functions',case when count(x)=0 then 'PASS' else 'STOP' end,coalesce(string_agg(x,'; ' order by x),'All match this repository, with the intended rights') from (
  select case when h.sig is null then 'missing: '||f.sig when f.sig is null then 'not from this repository: '||h.sig when h.got<>f.want then 'different: '||f.sig when h.acl<>f.acl then 'wrong rights: '||f.sig||' is '||h.acl||', should be '||f.acl end x from fn f full join have h on h.sig=f.sig) q
 union all select 2,'Tables, columns, rules and history guards',case when got=want then 'PASS' else 'STOP' end,case when got=want then 'Match this repository' else 'Different from executive_social.sql, or not installed' end from got_shape,shape
 union all select 3,'Nobody can reach the tables directly',case when count(x)=0 and (select count(*) from rel where relkind='r')=3 then 'PASS' else 'STOP' end,coalesce(string_agg(x,'; ' order by x),'Row security is on and visitors, signed-in users and the sender have no direct rights') from (
  select relname||': row security is off' x from rel where relkind='r' and not relrowsecurity
  union all select r.relname||': has a rule' from pg_policy p join rel r on r.oid=p.polrelid
  union all select distinct r.relname||': rights for '||coalesce(g.rolname,'everyone') from (select oid,relname,relacl,relowner from rel union all select r.oid,r.relname,a.attacl,r.relowner from rel r join pg_attribute a on a.attrelid=r.oid where a.attacl is not null) r
   cross join lateral aclexplode(r.relacl) e left join pg_roles g on g.oid=e.grantee where e.grantee<>r.relowner and (e.grantee=0 or g.rolname in ('anon','authenticated','service_role'))) q
 union all select 4,'Ties to the released website tables',case when count(*) filter (where ok)=1 and count(*) filter (where not ok)=0 then 'PASS' else 'STOP' end,case when count(*) filter (where ok)=0 then 'The cancellation trigger is missing, off or different. ' else 'Only the cancellation trigger, which cannot stop a website change. ' end||coalesce('Unexpected: '||string_agg(d,'; ') filter (where not ok),'') from (
  select t.tgname||' on '||t.tgrelid::regclass d,t.tgenabled='O' and t.tgrelid=to_regclass('public.rose_exec_releases') and pg_get_triggerdef(t.oid) ~ 'AFTER UPDATE OF state ON public\.rose_exec_releases FOR EACH ROW WHEN \(\(\(new\.state = ''down''::text\) AND \(old\.state = ''live''::text\)\)\)' ok
   from pg_trigger t join have h on h.oid=t.tgfoid where not t.tgisinternal and t.tgrelid not in (select oid from rel)
  union all select c.conname||' on '||c.conrelid::regclass,false from pg_constraint c where c.contype='f' and (c.conrelid in (select oid from rel))<>(c.confrelid in (select oid from rel))) q
 union all select 5,'One owner',case when count(distinct o)=1 then 'PASS' else 'STOP' end,case when count(distinct o)=1 then 'Tables and functions belong to the owner of the website tables' else 'Tables or functions belong to different owners' end from (select proowner o from have union all select relowner from rel union all select relowner from pg_class where oid=to_regclass('public.rose_exec_releases')) q
 union all select 6,'Sending',case when x is null then 'STOP' when (xpath('//on/text()',x))[1]::text='true' then 'LOOK' else 'PASS' end,case when x is null then 'Not installed' when (xpath('//on/text()',x))[1]::text='true' then 'Sending is ON. Right only after the last setup step' when (xpath('//why/text()',x))[1]::text='sender_gap' then 'Off. It switched itself off after a gap: see "After restoring a backup" in SOCIAL_PUBLISHING.md' else 'Off' end from live
 union all select 7,'Waiting posts',case when x is null then 'STOP' when (xpath('//due/text()',x))[1]::text<>'0' or (xpath('//hand/text()',x))[1]::text<>'0' then 'LOOK' else 'PASS' end,coalesce((xpath('//waiting/text()',x))[1]::text||' waiting, of which '||(xpath('//due/text()',x))[1]::text||' due now; '||(xpath('//hand/text()',x))[1]::text||' unfinished or to check by hand','Not installed') from live
 union all select 8,'Sender job',case when n>1 then 'STOP' when n=1 then 'LOOK' else 'PASS' end,case when n>1 then 'More than one job starts the sender' when n=1 then 'The five-minute job is active. Right only after the last setup step' else 'Not scheduled' end from job)
select result,item,detail from (select 0 pos,'OVERALL' item,case when bool_or(result='STOP') then 'STOP' when bool_or(result='LOOK') then 'LOOK' else 'PASS' end result,count(*) filter (where result='STOP')||' stop, '||count(*) filter (where result='LOOK')||' to look at, '||count(*) filter (where result='PASS')||' pass' detail from answers union all select pos,item,result,detail from answers) z order by pos;
