create function rose_ops.claim_scoped(p_worker text,p_workstream text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,rose_ops as $$
declare c rose_ops.commands;
begin
  if p_worker is null or length(trim(p_worker)) not between 1 and 160 then raise exception 'Worker identifier required'; end if;
  if p_workstream is not null and not exists(select 1 from rose_ops.workstreams where id=p_workstream and active) then raise exception 'Unknown or inactive workstream'; end if;
  perform pg_advisory_xact_lock(742115031);
  if not exists(select 1 from public.rose_exec_settings where id=true and paused=false) then return null; end if;
  if exists(select 1 from rose_ops.commands where status='assigned') then return null; end if;
  select q.* into c from rose_ops.commands q join rose_ops.workstreams w on w.id=q.workstream
    where q.status='queued' and w.active and (p_workstream is null or q.workstream=p_workstream)
    and not exists(select 1 from rose_ops.dependencies d join rose_ops.commands r on r.id=d.requires_id where d.command_id=q.id and r.status<>'done')
    order by q.priority desc,q.created_at,q.id limit 1 for update of q;
  if not found then return null; end if;
  update rose_ops.commands set status='assigned',worker=p_worker,claim_token=gen_random_uuid(),claimed_at=clock_timestamp(),updated_at=clock_timestamp() where id=c.id returning * into c;
  insert into rose_ops.events(command_id,action,actor,detail) values(c.id,'assigned',p_worker,'Exclusive assignment acquired');
  return jsonb_build_object('id',c.id,'key',c.command_key,'workstream',c.workstream,'instruction',c.instruction,'source_ref',c.source_ref,'priority',c.priority,'token',c.claim_token);
end $$;

-- Global executive priority uses the same claim logic as specialist routing.
create or replace function rose_ops.claim(p_worker text)
returns jsonb language sql security invoker set search_path=pg_catalog,rose_ops as $$
  select rose_ops.claim_scoped(p_worker,null::text);
$$;
revoke all on function rose_ops.claim_scoped(text,text) from public,anon,authenticated,service_role;
revoke all on function rose_ops.claim(text) from public,anon,authenticated,service_role;
