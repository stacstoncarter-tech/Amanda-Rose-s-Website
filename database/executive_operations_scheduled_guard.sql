-- Apply after scoped claim. Idempotent private scheduler guard and durable receipts.
begin;
create table if not exists rose_ops.scheduled_passes (
worker text primary key check (worker like 'hourly-executive:%' and length(worker) between 18 and 160),
workstream text not null references rose_ops.workstreams(id),
outcome text not null check (outcome in ('verified','blocked','no_change')),
report text not null check (length(trim(report)) between 1 and 8000),
evidence text not null check (length(trim(evidence)) between 1 and 4000),
verification text not null check (length(trim(verification)) between 1 and 4000),
created_at timestamptz not null default clock_timestamp()
);
alter table rose_ops.scheduled_passes enable row level security;
CREATE OR REPLACE FUNCTION rose_ops.claim_scoped(p_worker text, p_workstream text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'rose_ops'
AS $function$
declare c rose_ops.commands;
begin
  if p_worker is null or length(trim(p_worker)) not between 1 and 160 then raise exception 'Worker identifier required'; end if;
  if lower(trim(p_worker)) like 'hourly-executive:%' then raise exception 'Scheduled workers must not acquire persistent assignments'; end if;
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
end $function$;
CREATE OR REPLACE FUNCTION rose_ops.claim(p_worker text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'rose_ops'
AS $function$
  select rose_ops.claim_scoped(p_worker,null::text);
$function$;
CREATE OR REPLACE FUNCTION rose_ops.record_scheduled_pass(p_worker text, p_workstream text, p_outcome text, p_report text, p_evidence text, p_verification text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'rose_ops'
AS $function$
declare prior rose_ops.scheduled_passes;
begin
  if not exists(select 1 from rose_ops.workstreams where id=p_workstream and active)
    then raise exception 'Unknown or inactive workstream'; end if;
  insert into rose_ops.scheduled_passes(worker,workstream,outcome,report,evidence,verification)
    values(p_worker,p_workstream,p_outcome,p_report,p_evidence,p_verification)
    on conflict(worker) do nothing;
  select * into strict prior from rose_ops.scheduled_passes where worker=p_worker;
  if (prior.workstream,prior.outcome,prior.report,prior.evidence,prior.verification)
    is distinct from (p_workstream,p_outcome,p_report,p_evidence,p_verification)
    then raise exception 'Scheduled pass identifier already used with different receipt'; end if;
end $function$;
revoke all on rose_ops.scheduled_passes from public,anon,authenticated,service_role;
revoke all on function rose_ops.claim(text),rose_ops.claim_scoped(text,text),rose_ops.record_scheduled_pass(text,text,text,text,text,text) from public,anon,authenticated,service_role;
commit;
