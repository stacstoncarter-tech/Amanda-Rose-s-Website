#!/usr/bin/env bash
# The scheduled worker meeting the migration: a run in progress when it starts, a run that starts while it
# is being applied, no pause at all, and what a pause does not stop. The last part uses the real pg_cron
# extension when the server has it loaded with cron.database_name=rose_exec_test_cron; otherwise it is skipped.
# PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/rehearsal-worker.sh
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"
old=${pre}_old; x=${pre}_x
make "$old"; base "$old" $CORE $LEDGER; confirm "$old"; psql -X -q -U postgres -d "$old" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1
before=$(shape "$old")
make "$x" "$old"; editor "$x" $GATE >/dev/null; gated=$(shape "$x"); editor "$x" $REL >/dev/null; new=$(shape "$x"); drop "$x"
# A worker run that stays open for $2 seconds after doing its work.
slow(){ psql -X -q -At -v ON_ERROR_STOP=1 -U postgres -d "$1" -c 'begin' -c 'select public.rose_exec_tick()' -c "select pg_sleep($2)" -c 'commit' 2>&1; }
held(){ for _ in $(seq 200); do [ "$(su_ "$x" -c "select count(*) from pg_stat_activity where datname=current_database() and wait_event='PgSleep'")" != 0 ] && return; sleep .05; done; bad 'the other session never slept'; }
ready(){ su_ "$x" -c "select count(*) from rose_exec_campaigns where status='ready'"; }
seen(){ su_ "$x" -c "select coalesce(string_agg(status,',' ),'none') from rose_exec_campaigns where status='ready'"; }

make "$x" "$old"; slow "$x" 6 >"$tmp/run" & held
same 'pre-flight says WAIT while a run is in progress' "$(check "$x" $PRE | grep -c '^WAIT | Worker is not running now')" 1
editor "$x" $GATE >/dev/null 2>"$tmp/err"; code=$?; wait
same 'not paused, long run in progress: the gate gives up, changes nothing, and the run completes' "$code/$(grep -c 'lock timeout' "$tmp/err")/$(shape "$x")/$(grep -c '"ran"' "$tmp/run")" "1/1/$before/1"; drop "$x"

make "$x" "$old"; slow "$x" 1 >"$tmp/run" & held
editor "$x" $GATE >/dev/null 2>"$tmp/err"; wait
same 'not paused, short run in progress: the gate waits for it and then applies' "$(shape "$x")/$(ready)/$(grep -c '"ran"' "$tmp/run")" "$gated/0/1"
worker "$x" >"$tmp/run"; same 'a run between the two files works' "$(grep -c '"failed": 0, "status": "ran"' "$tmp/run")" 1
editor "$x" $REL >/dev/null; worker "$x" >"$tmp/run"; same 'without a pause the result is the same database' "$(shape "$x")/$(grep -c '"failed": 0, "status": "ran"' "$tmp/run")" "$new/1"; drop "$x"

# A run that starts while the gate is being applied loaded the OLD worker and waits for the lock.
make "$x" "$old"; sed 's/^commit;/select pg_sleep(2);\ncommit;/' $GATE >"$tmp/slow.sql"
own "$x" -f "$tmp/slow.sql" >/dev/null 2>&1 & held; psql -X -q -At -U postgres -d "$x" -c 'select public.rose_exec_tick()' >"$tmp/run" 2>&1; wait
echo "-- old worker caught by the migration answered: $(head -1 "$tmp/run")"
same 'a run caught by the migration cannot leave a campaign ready' "$(shape "$x")/$(ready)/$(own "$x" -c "select count(*) from rose_exec_campaigns c where rose_exec_publication_approved(c.id)")" "$gated/0/0"
worker "$x" >"$tmp/run"; same 'and the next run works' "$(grep -c '"failed": 0, "status": "ran"' "$tmp/run")" 1; drop "$x"

# What a pause does not stop, and what else it stops.
make "$x" "$old"; pause "$x"; t=$(su_ "$x" -c 'select last_tick from rose_exec_settings'); worker "$x" >/dev/null
same 'an administrator can still capture a product while paused' "$(psql -X -q -At -U postgres -d "$x" -c "select (public.rose_exec_capture_mobile('{\"name\":\"Captured while paused\",\"url\":\"https://example.com/paused\",\"source\":\"mobile_link\"}','fashion')->>'campaign_id') is not null")" t
same 'pausing also stops every new claim in the coordination ledger' "$(own "$x" -c "select rose_ops.claim('synthetic') is null")" t
same 'last_tick does not move while paused' "$(su_ "$x" -c 'select last_tick from rose_exec_settings')" "$t"
editor "$x" $GATE >/dev/null; editor "$x" $REL >/dev/null; resume "$x"; worker "$x" >/dev/null
same 'after resuming, last_tick moves, the captured product is processed and claims work' "$(su_ "$x" -c "select (select last_tick>'$t' from rose_exec_settings)||'/'||(select status from rose_exec_campaigns where product->>'name'='Captured while paused')")/$(own "$x" -c "select rose_ops.claim('synthetic')->>'key'")" 'true/blocked/SYNTHETIC-1'; drop "$x"

if [ "$(psql -X -At -d template1 -c "select current_setting('cron.database_name',true)")" = rose_exec_test_cron ]; then
 REAL_CRON=1; x=rose_exec_test_cron; make "$x" || exit 1; su_ "$x" -c 'create extension pg_cron' -c "grant usage on schema cron to $OWNER,postgres" -c "grant select on cron.job,cron.job_run_details to $OWNER,postgres"
 base "$x" $CORE $LEDGER; psql -X -q -U postgres -d "$x" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1
 PGUSER=postgres su_ "$x" -f database/executive_agent_schedule.sql >/dev/null; same 'real pg_cron: the schedule file creates the job as postgres' "$(su_ "$x" -c 'select username||schedule from cron.job')" 'postgres*/5 * * * *'
 su_ "$x" -c "select cron.alter_job(jobid,schedule:='1 seconds') from cron.job" >/dev/null
 runs(){ su_ "$x" -c "select count(*) from cron.job_run_details where status='$1'"; }
 after(){ local n; n=$(runs succeeded); for _ in $(seq 80); do [ "$(runs succeeded)" -ge $((n+2)) ] && return; sleep .2; done; bad 'no scheduled runs'; }
 tick(){ su_ "$x" -c 'select last_tick from rose_exec_settings'; }
 a=$(tick); after; b=$(tick); same 'real pg_cron: last_tick advances on schedule' "$([[ "$b" > "$a" ]] && echo yes)" yes
 pause "$x"; a=$(tick); after; same 'real pg_cron: paused, runs still succeed but last_tick stands still' "$(tick)" "$a"
 same 'real pg_cron: pre-flight PASS' "$(for _ in 1 2 3 4 5; do r=$(overall "$x" $PRE); [ "$r" = PASS ] && break; sleep .3; done; echo "$r")" PASS
 editor "$x" $GATE >/dev/null; editor "$x" $REL >/dev/null; resume "$x"; after; after
 same 'real pg_cron: resumed, last_tick later than before, no failed run' "$([[ "$(tick)" > "$a" ]] && echo yes)/$(runs failed)" yes/0
 same 'real pg_cron: verification PASS' "$(overall "$x" $POST)" PASS
 # The migration while the schedule keeps firing and nobody paused it.
 own "$x" -f $UNREL; own "$x" -f $UNGATE; su_ "$x" -c 'drop table rose_exec_releases,rose_exec_reviews'; f=$(runs failed); good=0
 for _ in 1 2 3 4 5; do editor "$x" $GATE >/dev/null 2>&1 && editor "$x" $REL >/dev/null 2>&1 && good=$((good+1)); sleep .4; done; after
 same 'real pg_cron: applied 5 times under a firing schedule' "$good/$(overall "$x" $POST)" 5/PASS; echo "-- scheduled runs that failed meanwhile: $(($(runs failed)-f))"
 su_ "$x" -c 'select cron.unschedule(jobid) from cron.job' >/dev/null
else echo 'SKIPPED: real pg_cron is not loaded on this server'; fi
finish
