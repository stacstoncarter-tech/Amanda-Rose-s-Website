#!/usr/bin/env bash
# Taking a campaign off the website must work whatever state the social tables are in, and the skipped post must
# still not be sent. COMMITS fixtures, so only run on the disposable database named in $1.
set -uo pipefail
cd "$(dirname "$0")/../.."; db="$1"; fail=0
case "$db" in soc_test_*) ;; *) echo 'Refusing: not a disposable test database' >&2; exit 2;; esac
raw(){ psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" "$@" 2>&1; }
s(){ { echo 'set check_function_bodies=off; \o /dev/null'; cat tests/db/gate-fixture.sql tests/db/release-fixture.sql tests/db/social-fixture.sql; echo "select pg_temp.become('one');"; [ -z "${as:-}" ] || echo "set session authorization authenticator; set role $as;"; echo '\o'; cat; } | raw; }
check(){ if [ "$2" = "$3" ]; then echo "PASS: $1"; else echo "FAIL: $1 -> $2 (want $3)"; fail=1; fi; }
echo "select public.rose_social_configure('instagram','17840000000000001','qa'),public.rose_social_switch('all',true),public.rose_social_switch('instagram',true);" | as=authenticated s >/dev/null
break_missing='alter table public.rose_social_posts rename to rose_social_gone;'; mend_missing='alter table public.rose_social_gone rename to rose_social_posts;'
break_history='alter table public.rose_social_events rename to rose_social_gone;'; mend_history='alter table public.rose_social_gone rename to rose_social_events;'
break_rights='revoke all on public.rose_social_posts from rose_test_owner;'; mend_rights='grant all on public.rose_social_posts to rose_test_owner;'
for fault in missing rights history locked; do for action in takedown emergency republish; do
 n="$fault $action"; c=$(echo "select pg_temp.jpeg('social website $n');" | s); echo "select pg_temp.publish('$c');" | as=authenticated s >/dev/null
 p=$(echo "select pg_temp.approve('$c');" | as=authenticated s); echo "select pg_temp.shift('$p','61 minutes');" | s >/dev/null
 # Posts left over from other tests would otherwise be handed out first.
 raw -c "update public.rose_social_posts set state='cancelled' where state in ('scheduled','preparing') and id<>'$p'"
 k=$(echo "select j->>'claim' from public.rose_social_next() j;" | as=service_role s)
 old=$(raw -c "select id from public.rose_exec_releases where campaign_id='$c' and state='live'")
 case $action in
  takedown) who=authenticated; sql="select public.rose_exec_release_takedown('$old');";;
  emergency) who=; sql="update public.rose_exec_releases set state='down' where state='live';";;
  republish) new=$(echo "select pg_temp.review('$c') is null; do \$\$ declare j jsonb:=public.rose_exec_release_prepare('$c',pg_temp.fp('$c')); begin perform pg_temp.upload(j); perform set_config('t.r',j->>'release_id',false); end \$\$; select current_setting('t.r');" | as=authenticated s | tail -1)
   who=authenticated; sql="select public.rose_exec_release_publish('$new',pg_temp.fp('$c'));";;
 esac
 b="break_$fault"; m="mend_$fault"
 if [ $fault = locked ]; then
  raw -c "begin; lock table public.rose_social_posts,public.rose_social_events in access exclusive mode; select pg_sleep(3); commit" >/dev/null & hold=$!
  for _ in $(seq 60); do [ "$(raw -c "select count(*) from pg_locks where relation='public.rose_social_events'::regclass and mode='AccessExclusiveLock' and granted")" = 1 ] && break; sleep .05; done
 else raw -c "${!b}" >/dev/null; fi
 out=$(echo "set lock_timeout='7s'; select set_config('t.t',clock_timestamp()::text,false) is null; begin; $sql select 'limit '||current_setting('lock_timeout')||', '||case when clock_timestamp()-current_setting('t.t')::timestamptz<interval '2 seconds' then 'quick' else 'slow' end; commit;" | as=$who s | tail -1)
 # The holder must still have been holding, otherwise nothing was tested.
 if [ $fault = locked ]; then kill -0 $hold 2>/dev/null || out="lock ended early"; wait $hold; else raw -c "${!m}" >/dev/null; fi
 check "website, $n: works, quickly, and keeps the caller's lock limit" "$out/$(raw -c "select state from public.rose_exec_releases where id='$old'")" 'limit 7s, quick/down'
 [ $action != republish ] || check "website, $n: the new version is live" "$(raw -c "select state from public.rose_exec_releases where id='$new'")" live
 check "website, $n: the skip is recorded" "$(raw -c "select count(*) from public.rose_exec_events where campaign_id='$c' and event='social_cancellation_skipped'")/$(raw -c "select state from public.rose_social_posts where id='$p'")" 1/preparing
 check "website, $n: the sender still refuses" "$(echo "select public.rose_social_begin('$p','$k'); select pg_temp.st('$p');" | as=service_role s | paste -sd/)" "$([ $action = republish ] && echo f/void:campaign_changed || echo f/void:campaign_not_live)"
done; done
# A sender stuck on a locked social table must not keep a campaign locked for long either.
c=$(echo "select pg_temp.jpeg('social website stuck');" | s); echo "select pg_temp.publish('$c');" | as=authenticated s >/dev/null
p=$(echo "select pg_temp.approve('$c');" | as=authenticated s); echo "select pg_temp.shift('$p','61 minutes');" | s >/dev/null; r=$(raw -c "select id from public.rose_exec_releases where campaign_id='$c' and state='live'")
raw -c "update public.rose_social_posts set state='cancelled' where state in ('scheduled','preparing') and id<>'$p'"
raw -c "begin; select 1 from public.rose_social_posts where id='$p' for update; select pg_sleep(8); commit" >/dev/null & hold=$!
sleep .5; echo "select public.rose_social_next();" | as=service_role s >/dev/null & sleep 1
check 'website: a stuck sender holds a take down back for at most a few seconds' "$(echo "set statement_timeout='6s'; select public.rose_exec_release_takedown('$r')->>'state';" | as=authenticated s | tail -1)/$(kill -0 $hold 2>/dev/null && echo 'still locked')" 'down/still locked'
wait
echo "select public.rose_social_sweep();" | as=service_role s >/dev/null
check 'website: the next run ends the skipped post' "$(raw -c "select state||':'||reason from public.rose_social_posts where id='$p'")" void:campaign_not_live
exit $fail
