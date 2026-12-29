#!/usr/bin/env bash
# The release's own check file with the optional image queue: PASS with it, without it, and after its rollback, used or
# unused; and STOP or REVIEW as soon as a part of the queue is missing or different. Local PostgreSQL with the STUB only.
source "$(dirname "${BASH_SOURCE[0]}")/rehearsal-lib.sh"; Q=database/image_generation_queue.sql; UQ=database/image_generation_queue_rollback.sql; d=${pre}_iq; make "$d"
base "$d" $CORE $LEDGER; worker "$d" >/dev/null; psql -X -q -U postgres -d "$d" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1; confirm "$d"
pause "$d"; editor "$d" $GATE; editor "$d" $REL; editor "$d" $PEOPLE >/dev/null; resume "$d"; worker "$d" >/dev/null; su_ "$d" -c "insert into cron.job_run_details(jobid,status,start_time) values(1,'succeeded',now())"
stops(){ check "$d" "$1" | sed -nE 's/^STOP \| ([^|]*[^| ]) *\|.*/\1/p' | grep -v OVERALL | paste -sd';'; }
old="Functions are the released versions;No unknown functions;No approval without a valid review"; col="Exactly as released: columns and constraints"
for f in $POST $PEOPLEPRE; do same "without the queue: $(basename $f) says STOP, in the four rows of the artwork update" "$(stops $f)" "$old;$col"; done
same 'the release alone passes' "$(overall "$d" $PEOPLEPOST)" PASS
editor "$d" $Q; same 'with the queue it still passes, with the same confirmed codes' "$(overall "$d" $PEOPLEPOST)" PASS
for f in $POST $PEOPLEPRE; do same "with the queue: $(basename $f) says STOP in the same rows and in two more" "$(stops $f)" "$old;Exactly as released: triggers;$col;No unsafe rule on products, administrators or stored files"; done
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
for t in tasks reviews releases; do see "drop trigger rose_image_step on rose_exec_$t" "a missing check on $t"; done
see 'drop function rose_image_wake()' 'a missing wake-up function'
see 'drop function rose_image_worker_copy(text,text)' 'a missing helper'
see 'alter function rose_image_wake() owner to rose_test_storage' 'a queue function with another owner'
see 'grant execute on function rose_image_worker_copy(text,text) to anon' 'a helper opened to visitors'
see 'create policy rose_image_worker_more on storage.objects for delete to authenticated using(true)' 'an extra file rule'
editor "$d" $UQ; same 'passes after an unused rollback' "$(overall "$d" $PEOPLEPOST)" PASS
see "create policy rose_image_worker_read on storage.objects for select to authenticated using(bucket_id='rose-executive-assets')" 'a file rule left behind without the queue'
editor "$d" $Q; su_ "$d" -c "insert into rose_image_audit(event) values('test')"; editor "$d" $UQ; same 'passes after a used rollback' "$(overall "$d" $PEOPLEPOST)" PASS
# The wrong order. It is refused by the checks, no call can be made meanwhile, and the right order repairs it.
right=$(shape "$d"); editor "$d" $Q; full=$(shape "$d")
editor "$d" $PEOPLE >/dev/null; same 'the artwork file again, over the queue: nothing changes and the check passes' "$(shape "$d")/$(overall "$d" $PEOPLEPOST)" "$full/PASS"
editor "$d" $UNPEOPLE >/dev/null; same 'the artwork update rolled back under the queue: both checks say STOP' "$(overall "$d" $POST)$(overall "$d" $PEOPLEPOST)" STOPSTOP
same 'meanwhile no image is allowed for any campaign' "$(su_ "$d" -c "select count(*)>0 and bool_and(w->>'allowed'='false' and w->'reasons'?'artwork_update_missing') from (select public.rose_image_plan(id) w from rose_exec_campaigns where status<>'archived') x")" t
editor "$d" $UQ; same 'the queue rolled back, too late: the artwork pre-flight passes' "$(overall "$d" $PEOPLEPRE)" PASS
editor "$d" $PEOPLE >/dev/null; same 'the artwork update again: as before' "$(shape "$d")/$(overall "$d" $PEOPLEPOST)" "$right/PASS"
same 'the runbook lists the checksums of these very files' "$(sed -nE 's/^\| .* \| `(database[^`]*)` \| `([0-9a-f]{64})` \|$/\2  \1/p' workers/image-generation/RUNBOOK.md | sha256sum -c --quiet 2>&1 | wc -l)/$(grep -cE '^\| .*`[0-9a-f]{64}` \|$' workers/image-generation/RUNBOOK.md)" 0/9
# With the Private Image Library, installed after or before the queue: nothing stops, and 30 rows ask for a person to confirm
# the library's own functions. Each of the two files can be undone while the other stays.
IN=database/private_image_intake.sql; LI=database/private_image_library.sql; UIN=database/private_image_intake_rollback.sql; ULI=database/private_image_library_rollback.sql
rows(){ check "$d" $PEOPLEPOST | awk -F' \\| ' '!/OVERALL/{if($1=="STOP")s++;if($1=="WAIT")w++;if($1=="REVIEW")r++;if($1=="REVIEW"&&$2 ~ /^Function rose_private_image_/)p++} END{print s+0"/"w+0"/"r+0"/"p+0}'; }
same 'before the library: no row to confirm' "$(rows)" 0/0/0/0
base=$(shape "$d"); editor "$d" $IN; editor "$d" $LI; both=$(shape "$d"); same 'release and library: 30 rows of the library to confirm' "$(rows)" 0/0/30/30
editor "$d" $Q; all=$(shape "$d"); same 'and the queue on top: the same 30 rows and no other' "$(rows)" 0/0/30/30
editor "$d" $UQ; same 'the queue undone: the library as before' "$(shape "$d")/$(rows)" "$both/0/0/30/30"
H=$(printf a%.0s {1..64}); su_ "$d" -c "insert into rose_private_images(sha256,byte_size,media_type,store,stored_bytes,original_name,source,batch_id,status,created_by) values('$H',9,'image/png','external',9,'synthetic','file',gen_random_uuid(),'accepted',gen_random_uuid()); insert into storage.objects(bucket_id,name,metadata) values('rose-private-originals','previews/aa/$H.jpg','{\"size\":9,\"eTag\":\"00000000000000000000000000000000\"}')"
editor "$d" $Q; noted=$(su_ "$d" -c "select count(*) from rose_image_audit where event='private_file'"); editor "$d" $UQ; same 'a queue that only remembered a private file is undone completely, and the library works on' "$noted/$(shape "$d")/$(su_ "$d" -c "update rose_private_images set status='rejected' returning 1")" "1/$both/1"
su_ "$d" -c "delete from rose_private_images; delete from storage.objects where bucket_id='rose-private-originals'"
editor "$d" $Q; editor "$d" $ULI; editor "$d" $UIN; same 'the library undone under the queue: no row to confirm' "$(rows)" 0/0/0/0
editor "$d" $IN; editor "$d" $LI; editor "$d" $Q; same 'the library after the queue, and the queue file run again: the same result' "$(shape "$d")/$(rows)" "$all/0/0/30/30"
editor "$d" $UQ; editor "$d" $ULI; editor "$d" $UIN; same 'everything undone, the queue first: as before' "$(shape "$d")/$(rows)" "$base/0/0/0/0"
finish
