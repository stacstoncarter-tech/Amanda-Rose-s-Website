-- N3: who may run the worker and read status. Needs a superuser to switch session identity. Rolls back.
begin;
\ir gate-fixture.sql
select set_config('request.jwt.claim.sub',(select user_id::text from public.shop_admins order by user_id limit 1),true) \g /dev/null
create temp table fx as select pg_temp.make('callers') as c;
select pg_temp.review(c) from fx \g /dev/null
create temp table seen(who text,call text,outcome text); grant all on fx,seen to public;
create function public.rose_qa_tick() returns jsonb language sql security definer set search_path='' as $$ select public.rose_exec_tick() $$;
create function public.rose_qa_calls(p_who text) returns void language plpgsql security invoker as $$ declare q text; r text; c uuid:=(select f.c from fx f); begin
 foreach q in array array['select public.rose_exec_tick()->>''status''',format('select public.rose_exec_publication_status(%L)->>''ready''',c),format('select public.rose_exec_publication_queue(array[%L]::uuid[])->0->>''ready''',c),
  'select public.rose_qa_tick()->>''status''',format('select public.rose_exec_publication_state(%L)->>''ready''',c),
  format('select public.rose_exec_review_campaign(%L,(select ''x''),''approved'',''{"product_accuracy":true,"authorized_likeness":true,"image_type":true,"claims_and_disclosure":true,"affiliate_attribution":true}'',''Synthetic automated approval attempt'')::text',c),
  'with n as (insert into public.rose_exec_campaigns(product_id,product,status) values(gen_random_uuid(),''{}'',''ready'') returning 1) select count(*)::text from n'] loop
  begin execute q into r; exception when others then r:=sqlstate; end;
  insert into seen values(p_who,(regexp_match(q,'(rose_[a-z_]+)'))[1],r); end loop; end $$;
grant execute on function public.rose_qa_tick(),public.rose_qa_calls(text) to public;
select public.rose_qa_calls('admin session, postgres') \g /dev/null
select set_config('request.jwt.claim.sub','',true) \g /dev/null
select public.rose_qa_calls('postgres') \g /dev/null
set local session authorization service_role; select public.rose_qa_calls('service_role login') \g /dev/null
reset session authorization; set local role service_role; select public.rose_qa_calls('service_role via role') \g /dev/null
reset role; set local role anon; select public.rose_qa_calls('anon') \g /dev/null
reset role; set local role authenticated; select public.rose_qa_calls('signed out') \g /dev/null
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true) \g /dev/null
select public.rose_qa_calls('non-admin') \g /dev/null
reset role; select set_config('request.jwt.claim.sub',(select user_id::text from public.shop_admins order by user_id limit 1),true) \g /dev/null
set local role authenticated; select public.rose_qa_calls('admin') \g /dev/null
reset role;
-- Columns: tick, status, queue, trusted definer wrapper, internal state, review, direct ready insert.
with want(who,o) as (values
 ('postgres','ran,true,true,ran,true,42501,P0001'),('service_role login','ran,true,true,ran,true,42501,P0001'),('service_role via role','ran,true,true,ran,true,42501,P0001'),
 ('admin','ran,true,true,ran,42501,P0001,P0001'),('non-admin','42501,42501,42501,ran,42501,42501,42501'),('signed out','42501,42501,42501,ran,42501,42501,42501'),('anon','42501,42501,42501,ran,42501,42501,42501')),
got as (select who,string_agg(outcome,',' order by array_position(array['rose_exec_tick','rose_exec_publication_status','rose_exec_publication_queue','rose_qa_tick','rose_exec_publication_state','rose_exec_review_campaign','rose_exec_campaigns'],call)) o from seen group by who)
select case when g.o=w.o then 'PASS: N3 ' else 'FAIL: N3 ' end||w.who||' -> '||coalesce(g.o,'nothing') from want w left join got g using(who) order by w.who;
rollback;
