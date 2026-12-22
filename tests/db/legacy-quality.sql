-- Applying the gate repairs quality results stored without a valid review. COMMITS: disposable database only.
\o /dev/null
select set_config('request.jwt.claim.sub',(select user_id::text from public.shop_admins order by user_id limit 1),false);
\ir gate-fixture.sql
create temp table legacy as select 'none' k,pg_temp.make('legacy none') c union all select 'text',pg_temp.make('legacy text') union all select 'held',pg_temp.make('legacy held') union all select 'reviewed',pg_temp.make('legacy reviewed');
select pg_temp.review(c) from legacy where k='reviewed';
alter table public.rose_exec_tasks disable trigger user;
update public.rose_exec_tasks t set status='done',output=case l.k when 'text' then '{"evidence":"legacy human QA note"}'::jsonb else '{"review_id":"none"}' end from legacy l where t.campaign_id=l.c and t.kind='quality' and l.k<>'reviewed';
alter table public.rose_exec_tasks enable trigger user;
update public.rose_exec_campaigns set status='blocked' where id=(select c from legacy where k='held');
\ir ../../database/executive_publication_gate.sql
\o
select case when bool_and(case when l.k='reviewed' then t.status='done' and pg_temp.live(l.c) else t.status='queued' and t.output='{}' end) then 'PASS: ' else 'FAIL: ' end||'R1 applying the gate clears unreviewed quality results and keeps reviewed ones' from legacy l join public.rose_exec_tasks t on t.campaign_id=l.c and t.kind='quality';
select case when count(*)=1 and bool_and(e.detail like '%legacy human QA note%' and e.detail like '%"quality_reason": %' and substr(e.detail,strpos(e.detail,'{'))::jsonb->'quality_output'='{"evidence":"legacy human QA note"}') then 'PASS: ' else 'FAIL: ' end||'F2 the cleared human note is kept in the activity log' from public.rose_exec_events e join legacy l on l.c=e.campaign_id where l.k='text' and e.event='review_gate_reset';
\o /dev/null
\ir ../../database/executive_publication_gate.sql
\o
select case when count(*)=3 and count(*) filter(where l.k='reviewed')=0 then 'PASS: ' else 'FAIL: ' end||'F2 applying again logs nothing new, and reviewed campaigns are untouched' from public.rose_exec_events e join legacy l on l.c=e.campaign_id where e.event='review_gate_reset';
begin;
set local role anon;
do $$ begin perform 1 from public.rose_exec_events; raise exception 'anon can read events'; exception when insufficient_privilege then null; end $$;
rollback;
