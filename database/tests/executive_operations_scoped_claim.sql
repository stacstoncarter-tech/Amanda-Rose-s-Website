-- Execute only in a disposable/isolated ledger with no active assignment.
begin;
select pg_advisory_xact_lock(742115031);
do $$
declare a uuid; b uuid; d uuid; c jsonb; rejected boolean;
begin
 if exists(select 1 from rose_ops.commands where status='assigned') then raise exception 'Active assignment'; end if;
 if not exists(select 1 from public.rose_exec_settings where id=true and paused=false) then raise exception 'Paused'; end if;
 insert into rose_ops.workstreams(id,title,scope,source_ref) values ('qa-scope-a','QA A','Fixture','Synthetic'),('qa-scope-b','QA B','Fixture','Synthetic');
 a:=rose_ops.submit('qa-scope-low','qa-scope-a','Low priority local assignment',1,'Synthetic');
 b:=rose_ops.submit('qa-scope-high','qa-scope-b','High priority external assignment',100,'Synthetic');
 d:=rose_ops.submit('qa-scope-dependent','qa-scope-a','Blocked local dependent',100,'Synthetic',array['qa-scope-high']);
 rejected:=false;
 begin perform rose_ops.claim_scoped('qa','not-a-workstream'); exception when others then rejected:=true; end;
 if not rejected then raise exception 'Invalid scope accepted'; end if;
 c:=rose_ops.claim_scoped('qa-worker-a','qa-scope-a');
 if c is null or c->>'id'<>a::text then raise exception 'Scope/dependency violated'; end if;
 if rose_ops.claim('qa-global') is not null or rose_ops.claim_scoped('qa-worker-b','qa-scope-b') is not null then raise exception 'Conflict lock bypassed'; end if;
 perform rose_ops.finish(a,(c->>'token')::uuid,'qa-worker-a','done','Fixture','Fixture','Fixture');
 if rose_ops.claim_scoped('qa-worker-a','qa-scope-a') is not null then raise exception 'Dependency bypassed'; end if;
 update public.rose_exec_settings set paused=true where id=true;
 if rose_ops.claim_scoped('qa-worker-b','qa-scope-b') is not null or rose_ops.claim('qa-global') is not null then raise exception 'Pause bypassed'; end if;
 update public.rose_exec_settings set paused=false where id=true;
 c:=rose_ops.claim('qa-global');
 if c is null or c->>'id'<>b::text then raise exception 'Global priority wrong'; end if;
 perform rose_ops.finish(b,(c->>'token')::uuid,'qa-global','done','Fixture','Fixture','Fixture');
 c:=rose_ops.claim_scoped('qa-worker-a','qa-scope-a');
 if c is null or c->>'id'<>d::text then raise exception 'Released dependency not selected'; end if;
 perform rose_ops.finish(d,(c->>'token')::uuid,'qa-worker-a','done','Fixture','Fixture','Fixture');
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'rose_ops.claim_scoped(text,text)','execute') or has_function_privilege(r,'rose_ops.claim(text)','execute')) then raise exception 'Client role access'; end if;
end $$;
rollback;
select 'PASS: invalid scope, scoped priority, global exclusive lock, dependency, pause, global priority, and private client grants' as result;