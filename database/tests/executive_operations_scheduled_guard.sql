begin;
do $test$
declare k text := 'hourly-executive:rollback-test:'||gen_random_uuid(); before_count bigint; after_count bigint;
begin
select count(*) into before_count from rose_ops.commands where status='assigned';
begin perform rose_ops.claim(k); raise exception 'guard failed'; exception when others then if sqlerrm <> 'Scheduled workers must not acquire persistent assignments' then raise; end if; end;
begin perform rose_ops.claim_scoped('  HOURLY-EXECUTIVE:rollback ','executive'); raise exception 'guard failed'; exception when others then if sqlerrm <> 'Scheduled workers must not acquire persistent assignments' then raise; end if; end;
perform rose_ops.record_scheduled_pass(k,'executive','verified','synthetic rollback test','test evidence','test verification');
perform rose_ops.record_scheduled_pass(k,'executive','verified','synthetic rollback test','test evidence','test verification');
if (select count(*) from rose_ops.scheduled_passes where worker=k) <> 1 then raise exception 'receipt retry failed'; end if;
begin perform rose_ops.record_scheduled_pass(k,'executive','verified','different','test evidence','test verification'); raise exception 'collision accepted'; exception when others then if sqlerrm <> 'Scheduled pass identifier already used with different receipt' then raise; end if; end;
select count(*) into after_count from rose_ops.commands where status='assigned';
if before_count <> after_count then raise exception 'assignment changed'; end if;
if exists(select 1 from unnest(array['anon','authenticated','service_role']) r(role) where has_table_privilege(role,'rose_ops.scheduled_passes','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege(role,'rose_ops.record_scheduled_pass(text,text,text,text,text,text)','EXECUTE') or has_function_privilege(role,'rose_ops.claim_scoped(text,text)','EXECUTE')) then raise exception 'client access exposed'; end if;
end $test$;
rollback;