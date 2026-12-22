-- Applying the gate repairs quality results stored without a valid review. COMMITS: disposable database only.
\o /dev/null
select set_config('request.jwt.claim.sub',(select user_id::text from public.shop_admins order by user_id limit 1),false);
\ir gate-fixture.sql
create temp table legacy as select 'none' k,pg_temp.make('legacy none') c union all select 'text',pg_temp.make('legacy text') union all select 'held',pg_temp.make('legacy held') union all select 'reviewed',pg_temp.make('legacy reviewed');
select pg_temp.review(c) from legacy where k='reviewed';
alter table public.rose_exec_tasks disable trigger user;
update public.rose_exec_tasks t set status='done',output=case l.k when 'text' then '{"evidence":"legacy free text"}'::jsonb else '{"review_id":"none"}' end from legacy l where t.campaign_id=l.c and t.kind='quality' and l.k<>'reviewed';
alter table public.rose_exec_tasks enable trigger user;
update public.rose_exec_campaigns set status='blocked' where id=(select c from legacy where k='held');
\ir ../../database/executive_publication_gate.sql
\o
select case when bool_and(case when l.k='reviewed' then t.status='done' and pg_temp.live(l.c) else t.status='queued' and t.output='{}' end) then 'PASS: ' else 'FAIL: ' end||'R1 applying the gate clears unreviewed quality results and keeps reviewed ones' from legacy l join public.rose_exec_tasks t on t.campaign_id=l.c and t.kind='quality';
