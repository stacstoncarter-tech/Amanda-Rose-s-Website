-- Private executive coordination ledger. Operational records are never committed to public Git.
create schema rose_ops;
revoke all on schema rose_ops from public, anon, authenticated, service_role;
create table rose_ops.workstreams (
  id text primary key check (id ~ '^[a-z][a-z0-9-]{1,49}$'),
  title text not null check (length(trim(title)) > 0),
  scope text not null check (length(trim(scope)) > 0),
  source_ref text not null,
  active boolean not null default true
);
create table rose_ops.commands (
  id uuid primary key default gen_random_uuid(),
  command_key text not null unique check (length(command_key) between 3 and 120),
  workstream text not null references rose_ops.workstreams(id),
  instruction text not null check (length(trim(instruction)) between 1 and 12000),
  source_ref text not null,
  priority integer not null check (priority between 0 and 100),
  status text not null default 'queued' check (status in ('queued','assigned','blocked','done')),
  worker text,
  claim_token uuid,
  claimed_at timestamptz,
  report text,
  evidence text,
  verification text,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check ((status='assigned') = (claim_token is not null)),
  check (status<>'assigned' or (worker is not null and claimed_at is not null)),
  check (status<>'done' or (nullif(trim(report),'') is not null and nullif(trim(evidence),'') is not null and nullif(trim(verification),'') is not null)),
  check (status<>'blocked' or nullif(trim(report),'') is not null)
);
-- Conservative global write assignment: all workstreams may share the same repo/deployment.
create unique index rose_ops_one_assignment on rose_ops.commands ((1)) where status='assigned';
create index rose_ops_queue on rose_ops.commands(priority desc,created_at,id) where status='queued';
create table rose_ops.dependencies (
  command_id uuid not null references rose_ops.commands(id),
  requires_id uuid not null references rose_ops.commands(id),
  primary key(command_id,requires_id), check(command_id<>requires_id)
);
create table rose_ops.events (
  id bigint generated always as identity primary key,
  command_id uuid not null references rose_ops.commands(id),
  action text not null,
  actor text not null,
  detail text not null,
  created_at timestamptz not null default clock_timestamp()
);
create index rose_ops_events_command on rose_ops.events(command_id,id);
alter table rose_ops.workstreams enable row level security;
alter table rose_ops.commands enable row level security;
alter table rose_ops.dependencies enable row level security;
alter table rose_ops.events enable row level security;

-- Management connector only: no exposed API, no browser access, no SECURITY DEFINER.
create function rose_ops.submit(p_key text,p_workstream text,p_instruction text,p_priority integer,p_source_ref text,p_dependencies text[] default '{}')
returns uuid language plpgsql security invoker set search_path=pg_catalog,rose_ops as $$
declare c rose_ops.commands; dep text; required uuid; created uuid;
begin
  if not exists(select 1 from rose_ops.workstreams where id=p_workstream and active) then
    raise exception 'Unknown or inactive workstream';
  end if;
  if p_dependencies is null or array_position(p_dependencies,null) is not null then raise exception 'Invalid dependencies'; end if;
  insert into rose_ops.commands(command_key,workstream,instruction,priority,source_ref)
  values(p_key,p_workstream,p_instruction,p_priority,p_source_ref) on conflict(command_key) do nothing returning id into created;
  select * into strict c from rose_ops.commands where command_key=p_key;
  if created is null then
    if c.workstream is distinct from p_workstream or c.instruction is distinct from p_instruction or c.source_ref is distinct from p_source_ref
       or (select coalesce(array_agg(distinct command_key order by command_key),'{}') from rose_ops.dependencies d join rose_ops.commands r on r.id=d.requires_id where d.command_id=c.id)
          is distinct from (select coalesce(array_agg(distinct k order by k),'{}') from unnest(p_dependencies) k) then
      raise exception 'Command key collision with different payload';
    end if;
    return c.id;
  end if;
  foreach dep in array p_dependencies loop
    select id into required from rose_ops.commands where command_key=dep;
    if required is null or required=c.id then raise exception 'Unknown or self dependency'; end if;
    insert into rose_ops.dependencies values(c.id,required) on conflict do nothing;
  end loop;
  insert into rose_ops.events(command_id,action,actor,detail) values(c.id,'submitted','management',p_source_ref);
  return c.id;
end $$;

create function rose_ops.claim(p_worker text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,rose_ops as $$
declare c rose_ops.commands;
begin
  if p_worker is null or length(trim(p_worker)) not between 1 and 160 then raise exception 'Worker identifier required'; end if;
  perform pg_advisory_xact_lock(742115031);
  if not exists(select 1 from public.rose_exec_settings where id=true and paused=false) then return null; end if;
  if exists(select 1 from rose_ops.commands where status='assigned') then return null; end if;
  select q.* into c from rose_ops.commands q join rose_ops.workstreams w on w.id=q.workstream
    where q.status='queued' and w.active
    and not exists(select 1 from rose_ops.dependencies d join rose_ops.commands r on r.id=d.requires_id where d.command_id=q.id and r.status<>'done')
    order by q.priority desc,q.created_at,q.id limit 1 for update of q;
  if not found then return null; end if;
  update rose_ops.commands set status='assigned',worker=p_worker,claim_token=gen_random_uuid(),claimed_at=clock_timestamp(),updated_at=clock_timestamp() where id=c.id returning * into c;
  insert into rose_ops.events(command_id,action,actor,detail) values(c.id,'assigned',p_worker,'Exclusive assignment acquired');
  return jsonb_build_object('id',c.id,'key',c.command_key,'workstream',c.workstream,'instruction',c.instruction,'source_ref',c.source_ref,'priority',c.priority,'token',c.claim_token);
end $$;

create function rose_ops.finish(p_id uuid,p_token uuid,p_worker text,p_outcome text,p_report text,p_evidence text default null,p_verification text default null)
returns void language plpgsql security invoker set search_path=pg_catalog,rose_ops as $$
declare c rose_ops.commands;
begin
  if p_outcome is null or p_outcome not in ('done','blocked') or nullif(trim(p_report),'') is null then raise exception 'Outcome and report required'; end if;
  if p_outcome='done' and (nullif(trim(p_evidence),'') is null or nullif(trim(p_verification),'') is null) then raise exception 'Completion requires evidence and verification'; end if;
  select * into c from rose_ops.commands where id=p_id for update;
  if not found or c.status<>'assigned' or p_token is null or c.claim_token is distinct from p_token or c.worker is distinct from p_worker then raise exception 'Assignment/token mismatch'; end if;
  update rose_ops.commands set status=p_outcome,claim_token=null,report=p_report,evidence=p_evidence,verification=p_verification,updated_at=clock_timestamp() where id=p_id;
  insert into rose_ops.events(command_id,action,actor,detail) values(p_id,p_outcome,p_worker,p_report);
end $$;

-- Explicit management review only. No automatic expired lease reassignment:
-- a disconnected worker might still be editing an external repository.
create function rose_ops.review(p_key text,p_priority integer,p_requeue boolean,p_note text)
returns void language plpgsql security invoker set search_path=pg_catalog,rose_ops as $$
declare c rose_ops.commands;
begin
  if p_requeue is null or p_priority is null or p_priority not between 0 and 100 or nullif(trim(p_note),'') is null then raise exception 'Review note and valid priority required'; end if;
  select * into strict c from rose_ops.commands where command_key=p_key for update;
  if c.status not in ('queued','blocked') or (p_requeue and c.status<>'blocked') then raise exception 'Cannot review this command state'; end if;
  update rose_ops.commands set priority=p_priority,status=case when p_requeue then 'queued' else status end,updated_at=clock_timestamp() where id=c.id;
  insert into rose_ops.events(command_id,action,actor,detail) values(c.id,case when p_requeue then 'requeued' else 'reprioritized' end,'management',p_note);
end $$;

create view rose_ops.report with (security_invoker=true) as
select c.command_key,c.workstream,c.priority,c.status,c.worker,c.claimed_at,c.report,c.evidence,c.verification,c.source_ref,c.updated_at,
  coalesce((select array_agg(r.command_key order by r.command_key) from rose_ops.dependencies d join rose_ops.commands r on r.id=d.requires_id where d.command_id=c.id and r.status<>'done'),'{}') as waiting_on
from rose_ops.commands c;

revoke all on all tables in schema rose_ops from public, anon, authenticated, service_role;
revoke all on all sequences in schema rose_ops from public, anon, authenticated, service_role;
revoke all on all functions in schema rose_ops from public, anon, authenticated, service_role;
