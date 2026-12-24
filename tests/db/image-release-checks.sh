#!/usr/bin/env bash
# The release's own check file with the optional image queue: PASS with it, without it, and after its rollback, used or
# unused; and STOP or REVIEW as soon as a part of the queue is missing or different. Local PostgreSQL with the STUB only.
source "$(dirname "${BASH_SOURCE[0]}")/rehearsal-lib.sh"; Q=database/image_generation_queue.sql; UQ=database/image_generation_queue_rollback.sql; d=${pre}_iq; make "$d"
base "$d" $CORE $LEDGER; worker "$d" >/dev/null; psql -X -q -U postgres -d "$d" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1; confirm "$d"
pause "$d"; editor "$d" $GATE; editor "$d" $REL; editor "$d" $PEOPLE >/dev/null; resume "$d"; worker "$d" >/dev/null; su_ "$d" -c "insert into cron.job_run_details(jobid,status,start_time) values(1,'succeeded',now())"
same 'the release alone passes' "$(overall "$d" $PEOPLEPOST)" PASS
editor "$d" $Q; same 'with the queue it still passes, with the same confirmed codes' "$(overall "$d" $PEOPLEPOST)" PASS
# Every change is undone again. An unexpected or damaged part must never pass.
file $PEOPLEPOST >"$tmp/post.sql"
see(){ local out; out=$(su_ "$d" -F ' | ' <<<"begin; $1; set local role $OWNER; $(cat "$tmp/post.sql") rollback;" 2>&1); if grep -qE "^(STOP|REVIEW) \| OVERALL" <<<"$out"; then ok "noticed: $2"; else bad "noticed: $2" "$(head -5 <<<"$out")"; fi; }
see 'drop trigger rose_image_asset_source on rose_exec_assets' 'a missing trigger'
see 'alter table rose_exec_assets disable trigger rose_image_asset_source' 'a disabled trigger'
see 'drop policy rose_image_worker_read on storage.objects' 'a missing file rule'
see "alter policy rose_image_worker_read on storage.objects using(bucket_id='rose-executive-assets')" 'a wider file rule'
see "create or replace function rose_image_object_allowed(p_name text,p_write boolean) returns boolean language sql stable security definer as 'select true'" 'a changed file test'
see 'grant execute on function rose_image_wake() to authenticated; alter function rose_image_wake() security definer' 'an internal function opened to signed-in people'
see 'revoke execute on function rose_image_object_allowed(text,boolean) from authenticated' 'the file test can no longer be called'
see 'create policy rose_image_worker_more on storage.objects for delete to authenticated using(true)' 'an extra file rule'
editor "$d" $UQ; same 'passes after an unused rollback' "$(overall "$d" $PEOPLEPOST)" PASS
see "create policy rose_image_worker_read on storage.objects for select to authenticated using(bucket_id='rose-executive-assets')" 'a file rule left behind without the queue'
editor "$d" $Q; su_ "$d" -c "insert into rose_image_audit(event) values('test')"; editor "$d" $UQ; same 'passes after a used rollback' "$(overall "$d" $PEOPLEPOST)" PASS
finish
