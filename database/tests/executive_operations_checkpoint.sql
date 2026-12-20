-- Rollback checkpoint acceptance; run only when no live assignment exists.
begin;
do $$
declare c jsonb; again jsonb; denied boolean; cmd uuid; tok uuid;
begin
  perform pg_advisory_xact_lock(742115031);
  if exists(select 1 from rose_ops.commands where status='assigned') then raise exception 'Live assignment exists'; end if;
  if not exists(select 1 from public.rose_exec_settings where id=true and paused=false) then raise exception 'Executive paused; test not run'; end if;
  c:=rose_ops.claim('qa-checkpoint-worker');
  if c is null then raise exception 'Requires a ready queued fixture'; end if;
  cmd:=(c->>'id')::uuid; tok:=(c->>'token')::uuid;
  denied:=false;
  begin perform rose_ops.checkpoint(cmd,tok,'qa-checkpoint-worker','test',null,'test'); exception when others then denied:=true; end;
  if not denied then raise exception 'Checkpoint without evidence accepted'; end if;
  denied:=false;
  begin perform rose_ops.checkpoint(cmd,gen_random_uuid(),'qa-checkpoint-worker','test','fixture','fixture'); exception when others then denied:=true; end;
  if not denied then raise exception 'Invalid token accepted'; end if;
  perform rose_ops.checkpoint(cmd,tok,'qa-checkpoint-worker','test','fixture','fixture');
  if not exists(select 1 from rose_ops.commands where id=cmd and status='queued' and claim_token is null and report='test') then raise exception 'Checkpoint not recorded'; end if;
  again:=rose_ops.claim('qa-checkpoint-worker');
  if again is null or again->>'id'<>cmd::text or again->>'token'=tok::text then raise exception 'Reclaim token not renewed'; end if;
  if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_function_privilege(r,'rose_ops.checkpoint(uuid,uuid,text,text,text,text)','execute')) then raise exception 'Checkpoint exposed'; end if;
end $$;
rollback;
select 'PASS: checkpoint evidence gate, invalid token rejection, queue release, fresh token, private function' as result;
