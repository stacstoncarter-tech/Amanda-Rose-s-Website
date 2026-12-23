#!/usr/bin/env bash
# Proves that the read-only pre-flight and verification files notice bad states, and rehearses the release
# from each starting state production might have. PR20_SQL=path adds the scheduled guard of PR #20.
# PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/rehearsal-checks.sh
# After an intended change to a migration file: bash tests/db/rehearsal-checks.sh --fingerprints prints the
# new function lists for the two check files.
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"
old=${pre}_old; new=${pre}_new; x=${pre}_x
make "$old"; base "$old" $CORE $LEDGER
if [ "${1:-}" = --fingerprints ]; then
 list(){ su_ "$old" -c "select format('  (%L,%L,%L),',replace(p.oid::regprocedure::text,'public.',''),md5(regexp_replace(prosrc,'\s','','g')||'|'||prosecdef||'|'||provolatile::text||'|'||coalesce(array_to_string(proconfig,','),'')),
  (select string_agg(case when has_function_privilege(r,p.oid,'execute') then 'y' else 'n' end,'' order by o) from unnest(array['anon','authenticated','service_role']) with ordinality u(r,o))) from pg_proc p where pronamespace='public'::regnamespace and proname ~ '^rose_(exec|public)_' and p.oid::regprocedure::text !~ 'rose_public_catalog' order by proname"; }
 echo "$PRE"; list; own "$old" -f $GATE; own "$old" -f $REL; echo "$POST"; list; exit; fi
psql -X -q -U postgres -d "$old" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1
make "$new" "$old"; own "$new" -f $GATE; own "$new" -f $REL; worker "$new" >/dev/null; su_ "$new" -c "insert into cron.job_run_details(jobid,status,start_time) select jobid,'succeeded',now() from cron.job"; pause "$old"
same 'both files are one read-only statement' "$(for f in $PRE $POST; do sed 's/--.*//' $f | grep -c ';[[:space:]]*$'; grep -ciE '^[[:space:]]*(insert|update|delete|create|alter|drop|grant|do|begin|commit)\b' $f; done | paste -sd,)" 1,0,1,0
same 'good states pass' "$(overall "$old" $PRE)$(overall "$new" $POST)" PASSPASS
same 'the answers do not change anything' "$(a=$(sum_ "$new"); overall "$new" $POST >/dev/null; [ "$a" = "$(sum_ "$new")" ] && echo same)" same
# Database, check file, wanted result, row that must report it, change. The change is always undone.
see(){ local db=$1 f=$2 want=$3 row=$4 sql=$5 out; out=$(su_ "$db" -F ' | ' <<<"begin; $sql; set local role ${as:-$OWNER}; $(cat "$f") rollback;" 2>&1)
 if grep -qF "$want | $row |" <<<"$out" && grep -q "^$want | OVERALL" <<<"$out"; then ok "$row: $6"; else bad "$row: $6" "$out"; fi; }
p(){ see "$old" $PRE STOP "$@"; }; v(){ see "$new" $POST STOP "$@"; }
p 'Unexpected columns on shopping_offers' 'alter table shopping_offers add view_count int' 'an extra column'
p 'Missing or different columns on shopping_offers' 'alter table shopping_offers drop promo_genre cascade' 'a missing column'
p 'Missing or different columns on shopping_offers' 'drop view rose_offer_catalog cascade; alter table shopping_offers alter publish_at type text using publish_at::text' 'a column with another type'
p 'Triggers on shopping_offers' "create function bump() returns trigger language plpgsql as \$\$ begin new.updated_at:=now(); return new; end \$\$; create trigger bump before update on shopping_offers for each row execute function bump()" 'a trigger that changes updated_at'
p 'Triggers on campaign tables' "create function noop() returns trigger language plpgsql as \$\$ begin return new; end \$\$; create trigger other before update on rose_exec_tasks for each row execute function noop()" 'an unknown trigger'
p 'Missing functions' 'drop function rose_exec_attach_asset(uuid,uuid,text)' 'a missing function'
p 'Functions match this repository' "create or replace function rose_exec_assert_admin() returns void language plpgsql as 'begin end'" 'a changed function'
p 'Release not applied yet' "create function rose_exec_enqueue(p text) returns uuid language sql as 'select null::uuid'" 'a second function with a known name'
p 'Tables and columns this needs' 'alter table rose_exec_campaigns rename product to snapshot' 'a renamed campaign column'
p 'Tables and columns this needs' 'drop table rose_exec_assets cascade' 'a missing table'
p 'Tables and columns this needs' 'drop schema storage cascade' 'no storage at all'
p 'Worker schedule' "update cron.job set username='authenticated'" 'the job belongs to another role'
p 'Worker schedule' 'insert into cron.job(schedule,command) select schedule,command from cron.job' 'two jobs'
p 'Worker schedule' 'update cron.job set active=false' 'an inactive job'
p 'Worker schedule' 'drop schema cron cascade' 'no pg_cron'
su_ "$old" -c "do \$\$ begin if not exists(select 1 from pg_roles where rolname='rose_test_plain') then create role rose_test_plain; end if; end \$\$"; as=rose_test_plain
p 'Account running this' "grant usage on schema cron to rose_test_plain; grant $OWNER to rose_test_plain" 'an account that does not bypass row security'
as=$OWNER
p 'Ownership of tables and functions' "create role rose_test_other; alter table rose_exec_tasks owner to rose_test_other; grant all on rose_exec_tasks to $OWNER" 'a table owned by another role'
p 'Storage privileges' "alter table storage.objects owner to $PGUSER; revoke update on storage.objects from $OWNER,rose_test_storage,public; $([ "$OWNER" = postgres ] || echo 'select 1')" 'no right to lock stored files'
p 'Storage policies are limited to one bucket' 'create policy wide on storage.objects for update to authenticated using(true)' 'a policy for every bucket'
p 'Storage policies are limited to one bucket' "create policy wide on storage.objects for insert to public with check(bucket_id='banners' or auth.uid() is not null)" 'a policy with a way around the bucket'
p 'Private artwork bucket is private' "update storage.buckets set public=true where id='rose-executive-assets'" 'a public private bucket'
p 'Public campaign bucket' "insert into storage.buckets(id,name,public) values('rose-campaign-public','rose-campaign-public',true)" 'the bucket exists with other limits'
p 'Bulk image intake is not installed' 'create table rose_image_intake(id int)' 'the excluded intake table'
p 'Nobody can edit products without being an administrator' "$(cat database/temporary_open_manager.sql)" 'the temporary open manager'
p 'Row security is on' 'alter table shopping_offers disable row level security' 'row security off'
p 'Administrators' 'delete from shop_admins' 'no administrator'
p 'Distribution not already marked done' "update rose_exec_tasks set status='done' where kind='distribution'" 'old distribution results'
p 'Leftover tables' 'create table rose_exec_reviews(id int)' 'an older table with a name this needs'
p 'Leftover tables' "$(sed -n '/^create table if not exists public.rose_exec_reviews/,/^);/p' $GATE)" 'the first table of a piecewise run, open to visitors'
p 'Leftover tables' 'alter table rose_exec_campaigns add gate_checked_at timestamptz' 'the column of a piecewise run'
p 'Roles' "alter role authenticator rename to rose_test_gone" 'the API login role is missing'
taken="alter table storage.objects owner to $PGUSER; grant select,update on storage.objects to $OWNER"
[ "$OWNER" = postgres ] && p 'May create storage policies' "$taken; drop policy rose_exec_storage_read on storage.objects" 'no ownership and no earlier policy'
sed "s/current_setting('server_version_num')::int/150006/" $PRE >"$tmp/v15"; same 'PostgreSQL version: 15 is stopped as untested' "$(overall "$old" "$tmp/v15")/$(check "$old" "$tmp/v15" | grep -c '^STOP | PostgreSQL version')" STOP/1
su_ "$old" -c "begin; lock rose_exec_tasks in access share mode; select pg_sleep(2); rollback" >/dev/null & sleep .5
same 'Tables are not in use: another session makes it WAIT' "$(check "$old" $PRE | grep -c '^WAIT | Tables are not in use')/$(overall "$old" $PRE)" 1/WAIT; wait

v 'All functions installed' 'drop function rose_public_campaign(uuid)' 'a missing function'
v 'Functions are the released versions' "$(sed '/^begin;/d;/^commit;/d' $UNGATE | sed -n '/function public.rose_exec_tick/,/^end \$\$;/p')" 'the old worker put back'
v 'Who may call each function' "$(sed '1,/^-- No anonymous or public execution/d;/^commit;/d' database/executive_agent.sql)" 'executive_agent.sql applied again reopens grants'
v 'Who may call each function' 'grant execute on function rose_exec_publication_state(uuid) to anon' 'visitors can call an internal function'
v 'No unknown functions' "create function rose_exec_extra() returns int language sql as 'select 1'" 'an extra function'
v 'Function owner' 'alter function rose_public_campaign(uuid) owner to rose_test_storage' 'an owner under row security'
v 'Guards are active' 'alter table rose_exec_tasks disable trigger rose_exec_guard_task' 'a disabled guard'
v 'New tables, indexes and rules' 'drop index rose_exec_releases_live_idx' 'a missing index'
v 'Clients can only read the review and publication history' 'alter table rose_exec_releases disable row level security' 'row security off'
v 'Clients can only read the review and publication history' 'grant update on rose_exec_reviews to authenticated' 'editable reviews'
v 'Public bucket policies' 'drop policy rose_campaign_public_insert on storage.objects' 'a missing policy'
v 'Public bucket policies' "create policy more on storage.objects for update to authenticated using(bucket_id='rose-campaign-public')" 'published files can be overwritten'
v 'Public campaign bucket' "update storage.buckets set public=false where id='rose-campaign-public'" 'a closed bucket'
v 'Storage policies are limited to one bucket' 'create policy wide on storage.objects for select to anon using(true)' 'every file can be listed'
v 'Private artwork bucket is private' "update storage.buckets set public=true where id='rose-executive-assets'" 'a public private bucket'
v 'Worker schedule' 'delete from cron.job' 'no schedule'
v 'Last scheduled run succeeded' "insert into cron.job_run_details(jobid,status,return_message,start_time) select jobid,'failed','ERROR: synthetic',now()+interval '1 second' from cron.job" 'a failed run'
v 'Products the worker could not process' "insert into rose_exec_worker_failures(product_id,step,error) values(gen_random_uuid(),'process','synthetic')" 'a product failure'
unguard='alter table rose_exec_campaigns disable trigger rose_exec_guard_campaign; alter table rose_exec_tasks disable trigger rose_exec_guard_task'
v 'Distribution only done while live' "$unguard; update rose_exec_tasks set status='done' where kind='distribution'" 'a false distribution result'
see "$new" $POST WAIT 'No approval without a valid review' "alter table rose_exec_campaigns disable trigger rose_exec_guard_campaign; update rose_exec_campaigns set status='ready' where status='blocked'; alter table rose_exec_campaigns enable trigger rose_exec_guard_campaign" 'a false ready label the worker still has to correct'
see "$new" $POST WAIT 'Worker is running again' 'update rose_exec_settings set paused=true' 'still paused'
see "$new" $POST WAIT 'Worker has run recently' "update rose_exec_settings set last_tick=now()-interval '20 minutes'" 'a worker that stopped'
same 'the changes above were all undone' "$(overall "$old" $PRE)$(overall "$new" $POST)" PASSPASS

# Starting states: files applied earlier, in order. Each: pre-flight, apply, verify, reverse.
start(){ local label=$1 want=$2 before; shift 2; make "$x"; base "$x" "$@"; pause "$x" 2>/dev/null; before=$(shape "$x")
 local first; first=$(overall "$x" $PRE); [ "$first" = PASS ] || check "$x" $PRE | grep '^STOP | ' | grep -v OVERALL | cut -c1-170 | sed 's/^/-- /'
 editor "$x" $GATE >/dev/null 2>"$tmp/err" && editor "$x" $REL >/dev/null 2>>"$tmp/err"; local applied=$?
 if [ $applied = 0 ]; then resume "$x"; worker "$x" >"$tmp/run" 2>&1; su_ "$x" -c "insert into cron.job_run_details(jobid,status,start_time) select jobid,'succeeded',now() from cron.job"
  local after; after=$(overall "$x" $POST); editor "$x" $UNREL >/dev/null; editor "$x" $UNGATE >/dev/null; su_ "$x" -c 'drop table rose_exec_releases,rose_exec_reviews'
  same "start: $label" "$first/applied/$after/$([ "$(shape "$x")" = "$before" ] && echo restored)" "$want"
 else same "start: $label" "$first/refused/$([ "$(shape "$x")" = "$before" ] && echo unchanged)" "$want"; echo "-- $(grep -m1 ERROR "$tmp/err" | sed 's/.*ERROR: //')"; fi; drop "$x"; }
start 'documented files, no coordination ledger, empty campaigns' PASS/applied/PASS/restored $CORE
start 'with the coordination ledger, checkpoint and scoped claim' PASS/applied/PASS/restored $CORE $LEDGER
start 'open manager applied and later restored' PASS/applied/PASS/restored $CORE temporary_open_manager restore_shop_manager_auth
start 'without stored search columns' STOP/applied/PASS/restored ${CORE/catalog_stored_search /}
start 'without mobile capture' STOP/applied/STOP/restored ${CORE/ executive_agent_mobile_capture/}
start 'without private artwork' STOP/refused/unchanged ${CORE/ executive_agent_assets/}
start 'without the scalable catalog' STOP/applied/STOP/restored admin_catalog executive_agent executive_agent_assets
if [ -n "${PR20_SQL:-}" ]; then start 'with the PR #20 scheduled guard' PASS/applied/PASS/restored $CORE $LEDGER "$(realpath "$PR20_SQL")"
 make "$x"; base "$x" $CORE $LEDGER; own "$x" -f $GATE; own "$x" -f $REL; own "$x" -f "$PR20_SQL"; worker "$x" >/dev/null
 same 'PR #20 applied after this release changes nothing here' "$(check "$x" $POST | grep -c '^STOP')" 0; drop "$x"
else echo 'SKIPPED: PR20_SQL not given'; fi
dropuser --if-exists rose_test_plain 2>/dev/null
finish
