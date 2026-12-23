#!/usr/bin/env bash
# Two-session lock tests. COMMITS fixtures, so only run on the disposable database named in $1.
set -uo pipefail
cd "$(dirname "$0")/../.."; db="$1"; fail=0
case "$db" in rose_exec_test_*) ;; *) echo 'Refusing: not a disposable test database' >&2; exit 2;; esac
s(){ { echo "\\o /dev/null"; echo "select set_config('request.jwt.claim.sub',(select user_id::text from public.shop_admins order by user_id limit 1),false);"; cat tests/db/gate-fixture.sql; echo "\\o"; cat; } | psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" 2>&1; }
# Wait until the other session holds its lock (it is sleeping) instead of guessing.
held(){ for _ in $(seq 100); do [ "$(psql -X -q -At -d "$db" -c "select count(*) from pg_stat_activity where datname=current_database() and wait_event='PgSleep'")" != 0 ] && return; sleep .05; done; echo 'FAIL: other session never slept'; fail=1; }
check(){ if [ "$2" = "$3" ]; then echo "PASS: $1"; else echo "FAIL: $1 -> $2"; fail=1; fi; }

c=$(echo "select pg_temp.make('skew');" | s); echo "select pg_temp.review('$c'); update public.rose_exec_campaigns set status='queued' where id='$c';" | s >/dev/null
echo "begin; update public.rose_exec_tasks set output=output||'{\"url\":\"https://go.shopmy.us/p/OTHER\"}' where campaign_id='$c' and kind='affiliate'; select pg_sleep(1); commit;" | s >/dev/null & held
echo "update public.rose_exec_campaigns set status='ready' where id='$c';" | s >/dev/null; wait
check 'M3 concurrent evidence edit cannot leave a ready label' "$(echo "select case when pg_temp.label('$c')='ready' or pg_temp.live('$c') then 'ready' else 'closed' end;" | s)" closed

c=$(echo "select pg_temp.make('order');" | s); echo "select pg_temp.review('$c');" | s >/dev/null
out=$(mktemp)
: >"$out"; echo "begin; select 1 from public.rose_exec_tasks where campaign_id='$c' and kind='distribution' for update; select pg_sleep(1); update public.rose_exec_tasks set output=output||'{\"x\":1}' where campaign_id='$c' and kind='affiliate'; commit;" | s >>"$out" & held
echo "select pg_temp.review('$c');" | s >>"$out"; wait
check 'M5 direct evidence edit and review do not deadlock' "$(grep -ci deadlock "$out")" 0; rm -f "$out"
check 'M5 the later edit voids the approval' "$(echo "select pg_temp.live('$c')||pg_temp.label('$c');" | s)" falsequeued

# Documented limit: directly editing the quality row itself while reviewing may abort one side, never both.
c=$(echo "select pg_temp.make('abort');" | s); out=$(mktemp)
: >"$out"; echo "begin; select 1 from public.rose_exec_tasks where campaign_id='$c' and kind='quality' for update; select pg_sleep(1); update public.rose_exec_tasks set reason='edit' where campaign_id='$c' and kind='quality'; commit;" | s >>"$out" & held
echo "select pg_temp.review('$c');" | s >>"$out"; wait
n=$(grep -ci 'deadlock detected' "$out"); rm -f "$out"
state=$(echo "select (select case status when 'done' then 1 else 0 end from public.rose_exec_tasks where campaign_id='$c' and kind='quality')=(select count(*) from public.rose_exec_reviews where campaign_id='$c') and pg_temp.live('$c')=(pg_temp.label('$c')='ready');" | s)
check 'M5 same-row conflict aborts at most one side and stays consistent' "$([ "$n" -le 1 ] && echo "$state")" t
exit $fail
