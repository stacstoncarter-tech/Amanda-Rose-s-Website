-- Release an assignment after a verified partial milestone without falsely marking done.
create function rose_ops.checkpoint(p_id uuid,p_token uuid,p_worker text,p_report text,p_evidence text,p_verification text)
returns void language plpgsql security invoker set search_path=pg_catalog,rose_ops as $$
declare c rose_ops.commands;
begin
  if nullif(trim(p_report),'') is null or nullif(trim(p_evidence),'') is null or nullif(trim(p_verification),'') is null then raise exception 'Checkpoint requires report, evidence, and verification'; end if;
  select * into c from rose_ops.commands where id=p_id for update;
  if not found or c.status<>'assigned' or p_token is null or c.claim_token is distinct from p_token or c.worker is distinct from p_worker then raise exception 'Assignment/token mismatch'; end if;
  update rose_ops.commands set status='queued',claim_token=null,report=p_report,evidence=p_evidence,verification=p_verification,updated_at=clock_timestamp() where id=p_id;
  insert into rose_ops.events(command_id,action,actor,detail) values(p_id,'checkpoint',p_worker,p_report);
end $$;
revoke all on function rose_ops.checkpoint(uuid,uuid,text,text,text,text) from public, anon, authenticated, service_role;
