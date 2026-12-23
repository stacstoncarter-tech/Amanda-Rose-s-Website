-- Prints one line per unsafe or unexpected change to the access rules of a disposable database: label, tab, SQL.
-- rehearsal-checks.sh applies each one alone, runs a check file and requires that it does not pass, then undoes it.
-- The list is built from the catalogs, so a new policy, grant, trigger, constraint or index is covered by itself.
with rel as (select c.oid,c.relkind,c.oid::regclass::text as t,s.nspname||'.'||c.relname as n,c.relowner from pg_class c join pg_namespace s on s.oid=c.relnamespace
  where s.nspname='public' and (c.relname ~ '^rose_exec_' or c.relname in ('shopping_offers','shop_admins','rose_offer_catalog','rose_public_catalog')) and c.relkind in ('r','v','S') or s.nspname='storage' and c.relname in ('objects','buckets')),
tab as (select * from rel where relkind='r'),
pol as (select p.*,t.t,t.n,format('%I on %s',polname,t.t) as spec,pg_get_expr(polqual,polrelid) q,pg_get_expr(polwithcheck,polrelid) c,(array['select','insert','update','delete','all'])[position(polcmd::text in 'rawd*')] as cmd,
  (select string_agg(case when r=0 then 'public' else r::regrole::text end,',') from unnest(polroles) r) as roles from pg_policy p join tab t on t.oid=p.polrelid),
body as (select *,coalesce(' using('||q||')','')||coalesce(' with check('||c||')','') as b from pol),
trg as (select g.*,t.t,t.n,pg_get_triggerdef(g.oid) def from pg_trigger g join tab t on t.oid=g.tgrelid where not tgisinternal),
con as (select c.*,t.t,t.n from pg_constraint c join tab t on t.oid=c.conrelid where contype in ('p','u','f','c')),
idx as (select i.*,t.t,t.n,pg_get_indexdef(i.indexrelid) def from pg_index i join tab t on t.oid=i.indrelid where not exists(select 1 from pg_constraint where conindid=i.indexrelid and contype in ('p','u')) and (indisunique or t.n ~ 'rose_exec')),
fn as (select p.oid,p.oid::regprocedure::text f,p.prosecdef,p.prosrc from pg_proc p where pronamespace='public'::regnamespace and proname ~ '^rose_(exec_|public_campaign$)'),
who(r) as (values('anon'),('authenticated')),
m(label,sql) as (
 select 'row security off on '||n,format('alter table %s disable row level security',t) from tab
 union all select 'column added to '||n,format('alter table %s add surprise int',t) from tab where n !~ '^storage'
 union all select 'rewrite rule on '||n,format('create rule surprise as on delete to %s do instead nothing',t) from tab
 union all select 'child table of '||n,format('create table public.surprise_child() inherits(%s)',t) from tab
 -- Rules: each one dropped, widened in each way, and new ones on every table.
 union all select 'rule dropped: '||spec,'drop policy '||spec from pol
 union all select 'rule for everyone: '||spec,format('alter policy %s to public',spec) from pol
 union all select 'rule also for anon: '||spec,format('alter policy %s to %s,anon',spec,roles) from pol where roles not like '%anon%'
 union all select 'rule restrictive: '||spec,format('drop policy %s; create policy %s as restrictive for %s to %s%s',spec,spec,cmd,roles,b) from body
 union all select 'rule using(true): '||spec,format('alter policy %s using(true)',spec) from pol where q is not null
 union all select 'rule with check(true): '||spec,format('alter policy %s with check(true)',spec) from pol where c is not null
 union all select 'rule using any signed-in user: '||spec,format('alter policy %s using(auth.uid() is not null)',spec) from pol where q is not null
 union all select 'rule check any signed-in user: '||spec,format('alter policy %s with check(auth.uid() is not null)',spec) from pol where c is not null
 union all select 'rule with a way around: '||spec,format('drop policy %s; create policy %s for %s to %s%s',spec,spec,cmd,roles,coalesce(' using('||q||' or auth.uid() is not null)','')||coalesce(' with check('||c||' or auth.uid() is not null)','')) from body
 union all select 'rule for all actions: '||spec,format('drop policy %s; create policy %s for all to %s using(%s) with check(%s)',spec,spec,roles,coalesce(q,c),coalesce(c,q)) from body where cmd<>'all'
 union all select 'rule without '||what||': '||spec,format('drop policy %s; create policy %s for %s to %s%s',spec,spec,cmd,roles,replace(replace(b,part,'true'),'NOT (true)','true')) from body cross join lateral (
   values('its administrator test',substring(b from '\(?EXISTS \( SELECT 1\s+FROM shop_admins a\s+WHERE \(a\.user_id = \( SELECT auth\.uid\(\) AS uid\)\)\)\)?')),
    ('its bucket',substring(b from 'bucket_id = ''[^'']+''::text')),('its state test',substring(b from 'r\.state [<>=]+ ''[a-z]+''::text')),
    ('its path test',substring(b from '\(?[rx]\.(?:public|object)_path = objects\.name\)?')),('its in-use test',substring(b from 'NOT \(EXISTS \( SELECT 1\s+FROM rose_exec_[a-z]+ [rx]\s+WHERE .*\)\)'))) v(what,part) where part is not null and v.what<>'its in-use test'
 union all select format('new %s rule for %s (%s) on %s',a,r,e,n),format('create policy surprise on %s for %s to %s %s',t,a,r,case a when 'insert' then format('with check(%s)',e) when 'select' then format('using(%s)',e) when 'delete' then format('using(%s)',e) else format('using(%s) with check(%s)',e,e) end)
   from tab,(values('anon'),('authenticated'),('public')) w(r),(values('select'),('insert'),('update'),('delete')) x(a),(values('true'),('auth.uid() is not null')) y(e)
 -- Grants: every right of visitors, signed-in users and everyone, given or taken away; on one column; with the right to pass on.
 union all select format('%s %s on %s %s %s',case when has_table_privilege(r,oid,p) then 'revoke' else 'grant' end,p,n,case when has_table_privilege(r,oid,p) then 'from' else 'to' end,r),
   format('%s %s on %s %s %s',case when has_table_privilege(r,oid,p) then 'revoke' else 'grant' end,p,t,case when has_table_privilege(r,oid,p) then 'from' else 'to' end,r) from rel,(values('anon'),('authenticated'),('service_role')) w(r),unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p where relkind<>'S'
 union all select format('grant %s on %s to %s',p,n,r),format('grant %s on sequence %s to %s',p,t,r) from rel,who,unnest(array['SELECT','UPDATE','USAGE']) p where relkind='S'
 union all select format('grant %s on %s to public',p,n),format('grant %s on %s to public',p,t) from rel,unnest(array['SELECT','UPDATE']) p where relkind<>'S'
 union all select format('%s may pass on %s',r,n),format('grant select on %s to %s with grant option',t,r) from rel,who where relkind<>'S'
 union all select format('column %s of %s: %s to %s',a.attname,n,p,r),format('grant %s(%I) on %s to %s',p,a.attname,t,r) from rel join pg_attribute a on a.attrelid=rel.oid and a.attnum=2,(values('anon'),('authenticated'),('public')) w(r),(values('select'),('insert'),('update')) x(p) where relkind='r'
 -- Triggers: each one off, for replication only, for fewer actions, on another function, gone; and a new one on every table.
 union all select 'trigger dropped: '||tgname||' on '||n,format('drop trigger %I on %s',tgname,t) from trg
 union all select 'trigger '||how||': '||tgname||' on '||n,format('alter table %s %s trigger %I',t,how,tgname) from trg,(values('disable'),('enable replica'),('enable always')) v(how)
 union all select 'trigger for insert only: '||tgname||' on '||n,format('drop trigger %I on %s; ',tgname,t)||regexp_replace(regexp_replace(def,'(BEFORE|AFTER) .* ON ','\1 INSERT ON '),' WHEN \(.*\) EXECUTE',' EXECUTE') from trg
 union all select 'trigger on another function: '||tgname||' on '||n,'create function public.surprise() returns trigger language plpgsql as $x$ begin return coalesce(new,old); end $x$; '||format('drop trigger %I on %s; ',tgname,t)||regexp_replace(def,'EXECUTE FUNCTION .*','EXECUTE FUNCTION public.surprise()') from trg
 union all select 'trigger with a condition: '||tgname||' on '||n,format('drop trigger %I on %s; ',tgname,t)||regexp_replace(def,'( WHEN \(.*\))? EXECUTE',' WHEN (false) EXECUTE') from trg
 union all select 'new trigger on '||n,format('create function public.surprise() returns trigger language plpgsql as $x$ begin return coalesce(new,old); end $x$; create trigger surprise before update on %s for each row execute function public.surprise()',t) from tab
 -- Constraints and indexes.
 union all select 'constraint dropped: '||conname||' on '||n,format('alter table %s drop constraint %I cascade',t,conname) from con
 union all select 'constraint that allows anything: '||conname||' on '||n,format('alter table %s drop constraint %I; alter table %s add constraint %I check(true)',t,conname,t,conname) from con where contype='c'
 union all select 'constraint not checked: '||conname||' on '||n,format('alter table %s drop constraint %I; alter table %s add constraint %I %s not valid',t,conname,t,conname,pg_get_constraintdef(oid)) from con where contype in ('c','f')
 union all select 'enforcement off: '||conname||' on '||n,format('alter table %s disable trigger all',t) from con where contype='f' and n !~ '^storage'
 union all select 'index dropped: '||indexrelid::regclass,format('drop index %s',indexrelid::regclass) from idx
 union all select 'index no longer unique: '||indexrelid::regclass,format('drop index %s; ',indexrelid::regclass)||replace(def,'UNIQUE ','') from idx where indisunique
 union all select 'index without its condition: '||indexrelid::regclass,format('drop index %s; ',indexrelid::regclass)||regexp_replace(def,' WHERE .*','') from idx where indpred is not null
 union all select 'index unusable: '||indexrelid::regclass,format('update pg_index set indisvalid=false where indexrelid=%s::regclass',quote_literal(indexrelid::regclass)) from idx
 union all select 'default changed: '||n||'.'||attname,format('alter table %s alter %I drop default',t,attname) from tab join pg_attribute a on a.attrelid=tab.oid and atthasdef and not attisdropped and attgenerated='' where n ~ 'rose_exec'
 union all select 'empty values allowed: '||n||'.'||attname,format('alter table %s alter %I drop not null',t,attname) from tab join pg_attribute a on a.attrelid=tab.oid and attnotnull and attnum>0 and attidentity='' where n ~ 'rose_exec' and not exists(select 1 from pg_index i where i.indrelid=tab.oid and indisprimary and attnum=any(indkey))
 -- Views.
 union all select 'view with the rights of its owner: '||n,format('alter view %s set (security_invoker=false)',t) from rel where relkind='v'
 union all select 'view options removed: '||n,format('alter view %s reset (security_invoker)',t) from rel where relkind='v'
 union all select 'view without its conditions: '||n,format('create or replace view %s with (security_invoker=true) as %s',t,regexp_replace(pg_get_viewdef(oid),'\s+WHERE .*',';')) from rel where relkind='v' and pg_get_viewdef(oid) ~ 'WHERE'
 union all select 'view also shows drafts: '||n,format('create or replace view %s with (security_invoker=true) as %s',t,replace(pg_get_viewdef(oid),'(status = ''published''::text)','(status in (''published'',''draft''))')) from rel where n='public.rose_public_catalog'
 union all select 'view without condition '||part||': '||n,format('create or replace view %s with (security_invoker=true) as %s',t,replace(pg_get_viewdef(oid),part,'true')) from rel,unnest(array['(publish_at <= now())','(unpublish_at > now())','(expires >= CURRENT_DATE)']) part where n='public.rose_public_catalog'
 union all select 'view with another owner: '||n,format('alter view %s owner to rose_test_storage',t) from rel where relkind='v'
 union all select 'view missing: '||n,format('drop view %s cascade',t) from rel where relkind='v'
 -- Functions.
 union all select 'function missing: '||f,format('drop function %s cascade',f) from fn
 union all select 'function rights switched: '||f,format('alter function %s security %s',f,case when prosecdef then 'invoker' else 'definer' end) from fn
 union all select 'function search path: '||f,format('alter function %s set search_path=public,pg_temp,extensions',f) from fn
 union all select format('function call by %s %s: %s',r,case when has_function_privilege(r,oid,'execute') then 'removed' else 'allowed' end,f),
   case when has_function_privilege(r,oid,'execute') then format('revoke execute on function %s from public,%s',f,r) else format('grant execute on function %s to %s',f,r) end from fn,(values('anon'),('authenticated'),('service_role')) w(r)
 union all select 'function body: '||f,replace(pg_get_functiondef(oid),prosrc,regexp_replace(prosrc,'--[^\n]*','','g')||' /* changed */') from fn
 -- Owners, and functions with the rights of their owner.
 union all select n||' belongs to '||r,format('alter table %s owner to %s',t,r) from rel,(values('anon'),('authenticated'),('authenticator'),('service_role')) w(r) where relkind<>'S'
 union all select 'owner-rights function named like '||n,format('create function public.surprise() returns bigint language sql security definer begin atomic select count(*) from %s; end',t) from rel where relkind<>'S'
 union all select 'view over '||n,format('create view public.surprise as select * from %s',t) from rel where relkind<>'S'
 -- Roles and buckets.
 union all select 'signed-in users get '||g,format('grant %s to authenticated',g) from (values('service_role'),('rose_test_storage')) v(g)
 union all select r||' bypasses row security',format('alter role %s bypassrls',r) from who
 union all select r||' may create objects',format('grant create on schema public to %s',r) from who
 union all select 'private bucket made public','update storage.buckets set public=true where id=''rose-executive-assets''')
select label||E'\t'||regexp_replace(sql,'\s+',' ','g')||';' from m where :'only'='' or label ~ :'only' order by 1;
