#!/usr/bin/env bash
# Two-session social publishing races. COMMITS fixtures, so only run on the disposable database named in $1.
set -uo pipefail
cd "$(dirname "$0")/../.."; db="$1"; fail=0
case "$db" in soc_test_*) ;; *) echo 'Refusing: not a disposable test database' >&2; exit 2;; esac
s(){ { echo '\o /dev/null'; cat tests/db/gate-fixture.sql tests/db/release-fixture.sql tests/db/social-fixture.sql; echo "select pg_temp.become('one');"; [ -z "${as:-}" ] || echo "set session authorization authenticator; set role $as;"; echo '\o'; cat; } | psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" 2>&1; }
held(){ for _ in $(seq 100); do [ "$(psql -X -q -At -d "$db" -c "select count(*) from pg_stat_activity where datname=current_database() and wait_event='PgSleep'")" != 0 ] && return; sleep .05; done; echo 'FAIL: other session never slept'; fail=1; }
check(){ if [ "$2" = "$3" ]; then echo "PASS: $1"; else echo "FAIL: $1 -> $2"; fail=1; fi; }
live(){ local c; c=$(echo "select pg_temp.jpeg('social race $1');" | s); echo "select pg_temp.publish('$c');" | as=authenticated s >/dev/null; echo "$c"; }
due(){ local p; p=$(echo "select pg_temp.approve('$1');" | as=authenticated s); echo "select pg_temp.shift('$p','61 minutes');" | s >/dev/null; echo "$p"; }
claim(){ echo "select j->>'claim' from public.rose_social_next() j;" | as=service_role s; }
state(){ echo "select pg_temp.st('$1');" | s; }
# Both sessions append to $out: with '>' the first could overwrite the second's answer.
out=$(mktemp); trap 'rm -f "$out"' EXIT
echo "select public.rose_social_configure('instagram','17840000000000001','qa'),public.rose_social_switch('all',true),public.rose_social_switch('instagram',true);" | as=authenticated s >/dev/null

p=$(due "$(live next)")
: >"$out"; echo "begin; select coalesce(public.rose_social_next()->>'kind','none'); select pg_sleep(1); commit;" | as=service_role s | grep . >>"$out" & held
echo "select coalesce(public.rose_social_next()->>'kind','none');" | as=service_role s >>"$out"; wait
check 'two senders: one gets the post' "$(sort "$out" | paste -sd/)" again/post
echo "select public.rose_social_cancel('$p');" | as=authenticated s >/dev/null

p=$(due "$(live begin)"); k=$(claim)
: >"$out"; echo "begin; select public.rose_social_begin('$p','$k'); select pg_sleep(1); commit;" | as=service_role s | grep . >>"$out" & held
echo "select public.rose_social_begin('$p','$k');" | as=service_role s >>"$out"; wait
check 'two begins with one claim: one may send' "$(sort "$out" | paste -sd/)" f/t

c=$(live down); p=$(due "$c"); k=$(claim); r=$(echo "select id from public.rose_exec_releases where campaign_id='$c' and state='live';" | s)
echo "begin; select public.rose_exec_release_takedown('$r'); select pg_sleep(1); commit;" | as=authenticated s >/dev/null & held
echo "select public.rose_social_begin('$p','$k');" | as=service_role s >"$out"; wait
check 'a take down committed first stops the send' "$(cat "$out")/$(state "$p")" f/void:campaign_not_live

c=$(live after); p=$(due "$c"); k=$(claim); r=$(echo "select id from public.rose_exec_releases where campaign_id='$c' and state='live';" | s)
echo "begin; select public.rose_social_begin('$p','$k'); select pg_sleep(1); commit;" | as=service_role s >/dev/null & held
echo "select public.rose_exec_release_takedown('$r');" | as=authenticated s >"$out"; wait
check 'a take down after the send began does not hide it' "$(grep -c '"down"' "$out")/$(state "$p")" 1/sending

c=$(live edit); p=$(due "$c"); k=$(claim)
echo "begin; update public.shopping_offers set name='race edited' where id=pg_temp.product('$c'); select pg_sleep(1); commit;" | s >/dev/null & held
echo "select public.rose_social_begin('$p','$k');" | as=service_role s >"$out"; wait
check 'a product edit committed first stops the send' "$(cat "$out")/$(state "$p")" f/void:campaign_not_live

# Only the campaign lock stops these: each change is still being saved when the last check starts.
while IFS='|' read -r name sql; do
 c=$(live "$name"); p=$(due "$c"); k=$(claim)
 echo "begin; ${sql//CAMPAIGN/$c} select pg_sleep(1); commit;" | s >/dev/null & held
 echo "select public.rose_social_begin('$p','$k');" | as=service_role s >"$out"; wait
 check "$name saved at the last moment stops the send" "$(cat "$out")/$(state "$p" | cut -d: -f1)" f/void
done <<'SQL'
a caption|update public.rose_exec_tasks set output=output||'{"caption":"Another caption"}' where campaign_id='CAMPAIGN' and kind='copy';
a link|select public.rose_exec_attach_affiliate('CAMPAIGN','https://go.shopmy.us/p/OTHER-FIXTURE','Synthetic attribution; never a live link');
an image type|select public.rose_exec_set_image_type((select id from public.rose_exec_assets where campaign_id='CAMPAIGN' and kind='campaign_image'),'layout');
a rejection|select pg_temp.review('CAMPAIGN','rejected');
SQL

p=$(due "$(live cancel)"); k=$(claim)
echo "begin; select public.rose_social_cancel('$p'); select pg_sleep(1); commit;" | as=authenticated s >/dev/null & held
echo "select public.rose_social_begin('$p','$k');" | as=service_role s >"$out"; wait
check 'a cancellation committed first stops the send' "$(cat "$out")/$(state "$p")" f/cancelled:cancelled_by_administrator

p=$(due "$(live switch)"); k=$(claim)
echo "begin; select public.rose_social_switch('all',false); select pg_sleep(1); commit;" | as=authenticated s >/dev/null & held
echo "select public.rose_social_begin('$p','$k');" | as=service_role s >"$out"; wait
check 'switching off first stops the send' "$(cat "$out")/$(state "$p")" f/scheduled:switched_off

c=$(live approve)
echo "begin; select pg_temp.approve('$c'); select pg_sleep(1); commit;" | as=authenticated s >/dev/null & held
echo "select pg_temp.approve('$c');" | as=authenticated s >/dev/null; wait
check 'two approvals leave one scheduled post' "$(echo "select string_agg(state,'/' order by state) from public.rose_social_posts where campaign_id='$c';" | s)" cancelled/scheduled
exit $fail
