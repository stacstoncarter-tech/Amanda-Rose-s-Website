#!/usr/bin/env bash
# Two-session publication races. COMMITS fixtures, so only run on the disposable database named in $1.
set -uo pipefail
cd "$(dirname "$0")/../.."; db="$1"; fail=0
case "$db" in rose_exec_test_*) ;; *) echo 'Refusing: not a disposable test database' >&2; exit 2;; esac
s(){ { echo '\o /dev/null'; cat tests/db/gate-fixture.sql tests/db/release-fixture.sql; echo "select pg_temp.become('${who:-one}');"; [ -z "${api:-}" ] || echo 'set session authorization authenticator; set role authenticated;'; echo '\o'; cat; } | psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" 2>&1; }
held(){ for _ in $(seq 100); do [ "$(psql -X -q -At -d "$db" -c "select count(*) from pg_stat_activity where datname=current_database() and wait_event='PgSleep'")" != 0 ] && return; sleep .05; done; echo 'FAIL: other session never slept'; fail=1; }
check(){ if [ "$2" = "$3" ]; then echo "PASS: $1"; else echo "FAIL: $1 -> $2"; fail=1; fi; }
campaign(){ echo "select pg_temp.approved('race $1');" | s; }
plan(){ api=1 s <<<"with p as materialized (select public.rose_exec_release_prepare('$1',pg_temp.fp('$1')) j) select j->>'release_id' from p, lateral pg_temp.upload(j);"; }
go="select public.rose_exec_release_publish"; out=$(mktemp); trap 'rm -f "$out"' EXIT

c=$(campaign double); r=$(plan "$c"); f=$(echo "select pg_temp.fp('$c');" | s)
: >"$out"; echo "begin; $go('$r','$f')->>'published_at'; select pg_sleep(1); commit;" | api=1 s | grep . >>"$out" & held
echo "$go('$r','$f')->>'published_at';" | api=1 who=two s >>"$out"; wait
check 'double publish by two administrators is one publication' "$(sort -u "$out" | wc -l)/$(echo "select count(*) from public.rose_exec_events where campaign_id='$c' and event='website_published';" | s)" 1/1

c=$(campaign prepare)
: >"$out"; echo "begin; select public.rose_exec_release_prepare('$c',pg_temp.fp('$c'))->>'public_path'; select pg_sleep(1); commit;" | api=1 s | grep . >>"$out" & held
echo "select public.rose_exec_release_prepare('$c',pg_temp.fp('$c'))->>'public_path';" | api=1 s >>"$out"; wait
check 'two tabs preparing share one public name' "$(sort -u "$out" | wc -l)" 1

public="select coalesce(public.rose_public_campaign(pg_temp.product"
c=$(campaign edit); r=$(plan "$c"); f=$(echo "select pg_temp.fp('$c');" | s)
echo "begin; update public.shopping_offers set name='race edited' where id=pg_temp.product('$c'); select pg_sleep(1); commit;" | s >/dev/null & held
echo "$go('$r','$f');" | api=1 s >"$out"; wait
check 'a product edit committed first stops the publication' "$(grep -c 'changed since' "$out")/$(echo "$public('$c'))::text,'hidden');" | s)" 1/hidden

c=$(campaign after); r=$(plan "$c"); f=$(echo "select pg_temp.fp('$c');" | s)
echo "begin; $go('$r','$f'); select pg_sleep(1); commit;" | api=1 s >/dev/null & held
echo "update public.shopping_offers set status='draft' where id=pg_temp.product('$c');" | s >/dev/null; wait
check 'a product hidden during publication is not public afterwards' "$(echo "select pg_temp.site('$c');$public('$c'))::text,'hidden');" | s | paste -sd/)" lapsed/hidden

c=$(campaign reject); r=$(plan "$c"); f=$(echo "select pg_temp.fp('$c');" | s)
echo "begin; select pg_temp.review('$c','rejected'); select pg_sleep(1); commit;" | s >/dev/null & held
echo "$go('$r','$f');" | api=1 s >"$out"; wait
check 'a rejection committed first stops the publication' "$(grep -c 'cannot be published now' "$out")/$(echo "$public('$c'))::text,'hidden');" | s)" 1/hidden

art="(select (output->>'asset_id')::uuid from public.rose_exec_tasks where campaign_id"; c=$(campaign type); r=$(plan "$c"); f=$(echo "select pg_temp.fp('$c');" | s)
echo "begin; select public.rose_exec_set_image_type($art='$c' and kind='image'),'photo'); select pg_sleep(1); commit;" | api=1 s >/dev/null & held
echo "$go('$r','$f');" | api=1 who=two s >"$out"; wait
check 'an image type corrected first stops the publication' "$(grep -c 'changed since\|cannot be published now' "$out")/$(echo "$public('$c'))::text,'hidden');" | s)" 1/hidden

c=$(campaign typelate); r=$(plan "$c"); f=$(echo "select pg_temp.fp('$c');" | s)
echo "begin; $go('$r','$f'); select pg_sleep(1); commit;" | api=1 s >/dev/null & held
echo "select public.rose_exec_set_image_type($art='$c' and kind='image'),'photo');" | api=1 who=two s >/dev/null; wait
check 'an image type corrected during publication is not public afterwards' "$(echo "select pg_temp.site('$c');$public('$c'))::text,'hidden');" | s | paste -sd/)" lapsed/hidden

c=$(campaign down); r=$(plan "$c"); f=$(echo "select pg_temp.fp('$c');" | s)
echo "begin; select public.rose_exec_release_takedown('$r'); select pg_sleep(1); commit;" | api=1 s >/dev/null & held
echo "$go('$r','$f');" | api=1 who=two s >"$out"; wait
check 'a takedown committed first stops the publication' "$(grep -c 'taken down' "$out")/$(echo "$public('$c'))::text,'hidden');" | s)" 1/hidden
exit $fail
