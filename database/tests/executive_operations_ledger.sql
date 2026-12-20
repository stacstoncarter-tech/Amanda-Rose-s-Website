-- Run only inside a transaction that rolls back. Uses synthetic commands, never campaign rows.
begin;
do $$
declare a uuid; b uuid; claim jsonb; tok uuid; denied boolean;
begin
  insert into rose_ops.workstreams(id,title,scope,source_ref) values('qa-ledger','QA fixture','read-only QA','synthetic');
  a:=rose_ops.submit('qa-ledger-a','qa-ledger','Verify synthetic receipt',100,'synthetic');
  b:=rose_ops.submit('qa-ledger-b','qa-ledger','Wait for verified receipt',100,'synthetic',array['qa-ledger-a']);
  if rose_ops.submit('qa-ledger-a','qa-ledger','Verify synthetic receipt',100,'synthetic')<>a then raise exception 'Idempotency failed'; end if;
  denied:=false;
  begin perform rose_ops.submit('qa-ledger-a','qa-ledger','Changed payload',100,'synthetic'); exception when others then denied:=true; end;
  if not denied then raise exception 'Collision accepted'; end if;
  denied:=false;
  begin perform rose_ops.submit('qa-ledger-c','qa-ledger','Missing dependency',100,'synthetic',array['no-such-dep']); exception when others then denied:=true; end;
  if not denied or exists(select 1 from rose_ops.commands where command_key='qa-ledger-c') then raise exception 'Invalid dependency persisted'; end if;
  -- Run before any persistent backlog is seeded, and only while no assignment is live.
  if exists(select 1 from rose_ops.commands where command_key not like 'qa-ledger-%' and status='assigned') then raise exception 'Live assignment exists'; end if;
  update public.rose_exec_settings set paused=true where id=true;
  if rose_ops.claim('qa-worker') is not null then raise exception 'Pause ignored'; end if;
  update public.rose_exec_settings set paused=false where id=true;
  claim:=rose_ops.claim('qa-worker');
  if claim is null or claim->>'id'<>a::text then raise exception 'Wrong command selected'; end if;
  tok:=(claim->>'token')::uuid;
  if rose_ops.claim('competing-worker') is not null then raise exception 'Duplicate claim'; end if;
  denied:=false;
  begin perform rose_ops.finish(a,gen_random_uuid(),'qa-worker','done','fixture','receipt','checked'); exception when others then denied:=true; end;
  if not denied then raise exception 'Wrong token accepted'; end if;
  denied:=false;
  begin perform rose_ops.finish(a,tok,'qa-worker','done','asserted',null,null); exception when others then denied:=true; end;
  if not denied then raise exception 'Evidence-free completion accepted'; end if;
  perform rose_ops.finish(a,tok,'qa-worker','blocked','Synthetic unresolved precondition');
  if rose_ops.claim('qa-worker') is not null then raise exception 'Dependency or blocked state ignored'; end if;
  perform rose_ops.review('qa-ledger-a',100,true,'Synthetic precondition resolved');
  claim:=rose_ops.claim('qa-worker');
  if claim is null or claim->>'id'<>a::text or (claim->>'token')::uuid=tok then raise exception 'Requeue failed'; end if;
  tok:=(claim->>'token')::uuid;
  perform rose_ops.finish(a,tok,'qa-worker','done','Synthetic receipt verified','synthetic receipt','Fixture verified in SQL test');
  claim:=rose_ops.claim('qa-worker');
  if claim is null or claim->>'id'<>b::text then raise exception 'Dependency not released'; end if;
  perform rose_ops.finish(b,(claim->>'token')::uuid,'qa-worker','done','Dependent verified','synthetic dependent receipt','Fixture checked in SQL test');
  if (select count(*) from rose_ops.report where command_key in ('qa-ledger-a','qa-ledger-b') and status='done' and evidence is not null and verification is not null and cardinality(waiting_on)=0)<>2 then raise exception 'Report failed'; end if;
  if (select count(*) from rose_ops.events where command_id=a)<>6 then raise exception 'Audit count mismatch'; end if;
  if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_schema_privilege(r,'rose_ops','usage') or has_table_privilege(r,'rose_ops.commands','select') or has_function_privilege(r,'rose_ops.claim(text)','execute')) then raise exception 'Private grants exposed'; end if;
end $$;
rollback;
select 'PASS: idempotency, collision, invalid dependency, pause, exclusive claim, stale token, evidence gate, blocked/requeue, dependency release, report, audit, private privileges' as result;
