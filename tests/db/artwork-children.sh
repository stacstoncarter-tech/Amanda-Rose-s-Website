#!/usr/bin/env bash
# executive_artwork_children.sql over a copy that looks like production: without the Private Image Library, and with it in
# the installed order. Existing campaigns before and after, the check files, all earlier tests again, two administrators,
# errors after every statement, both orders of applying again, and a rollback that refuses once such a picture exists.
# PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/artwork-children.sh
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"
base_=${pre}_base; make "$base_"; base "$base_" $CORE $LEDGER
psql -X -q -U postgres -d "$base_" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1
confirm "$base_"
own "$base_" -f $GATE; own "$base_" -f $REL; own "$base_" -f $PEOPLE; worker "$base_" >/dev/null; su_ "$base_" -c "insert into cron.job_run_details(jobid,status,start_time) select jobid,'succeeded',now() from cron.job"
d=$base_
s(){ { echo '\o /dev/null'; cat tests/db/gate-fixture.sql tests/db/release-fixture.sql; echo "select pg_temp.become('${who:-one}');"; [ -z "${api:-}" ] || echo 'set session authorization authenticator; set role authenticated;'; echo '\o'; cat; } | su_ "$d" 2>&1; }
public(){ echo "select coalesce(public.rose_public_campaign((select product_id from public.rose_exec_campaigns where id='$1'))::text,'hidden');" | su_ "$d"; }
pub(){ local r f; f=$(echo "select pg_temp.fp('$1');" | s); r=$(api=1 s <<<"with p as materialized (select public.rose_exec_release_prepare('$1','$f') j) select j->>'release_id' from p, lateral pg_temp.upload(j);"); echo "select public.rose_exec_release_publish('$r','$f')->>'state';" | api=1 s; }
state(){ echo "select (g->>'state')||' '||(g->>'missing')||' '||(g->'publication'->>'state') from (select public.rose_exec_publication_status('$1') g) x;" | s; }
prints(){ su_ "$d" -c "select md5(string_agg(id||public.rose_exec_publication_state(id)::text||coalesce(public.rose_public_campaign(product_id)::text,'-')||coalesce(public.rose_exec_publication_binding(id)::text,'-'),'' order by id)) from rose_exec_campaigns"; }
# A campaign with artwork that shows $2 (none or children), approved.
with(){ echo "do \$\$ declare c uuid; f text; a uuid; begin c:=pg_temp.approved('$1','photo'); f:='campaigns/'||c||'/'||gen_random_uuid()||'.png'; insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',f,jsonb_build_object('eTag','\"'||md5(f)||'\"','size',68,'mimetype','image/png'));
 a:=public.rose_exec_import_artwork(f,c,null,'Synthetic picture, made up for this test','photo','$2'); perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only');
 perform public.rose_exec_review_campaign(c,pg_temp.fp(c),'approved','{\"product_accuracy\":true,\"people_shown\":true,\"image_type\":true,\"claims_and_disclosure\":true,\"affiliate_attribution\":true}','Synthetic combined review evidence only'); end \$\$; select id from public.rose_exec_campaigns where product->>'name'='$1';" | s; }
live=$(echo "select pg_temp.approved('used live','photo');" | s); echo "select pg_temp.approved('used approved','ai');" | s >/dev/null; echo "select pg_temp.make('used waiting','layout');" | s >/dev/null; none=$(with 'used product only' none)
same 'earlier campaigns are live, with Amanda and product only' "$(pub "$live")/$(pub "$none")" live/live
lib=${pre}_lib; make "$lib" "$base_"; own "$lib" -f database/private_image_intake.sql; own "$lib" -f database/private_image_library.sql
for x in "$base_" "$lib"; do S[$x]=$(shape "$x"); done
declare -A R=(["$base_"]=0 ["$lib"]=30) N=(["$base_"]='without the library' ["$lib"]='with the library')
line(){ grep -c "$1" <<<"$2"; }
for from in "$base_" "$lib"; do n=${N[$from]}; d=${pre}_run; make "$d" "$from"
 v0=$(check "$d" $PEOPLEPOST); same "$n: before, the pre-flight says PASS, V has no STOP, and the check for after stops" "$(overall "$d" $KIDSPRE)/$(line '^STOP' "$v0")/$(line '^REVIEW.*Function rose_private_image_' "$v0")/$(overall "$d" $KIDSPOST)" "PASS/0/${R[$from]}/STOP"
 before=$(prints); shown=$(public "$live")$(public "$none"); snap "$d" before
 editor "$d" $KIDS >/dev/null && ok "$n: applied as one editor query, worker not paused" || bad 'apply'
 snap "$d" after; same "$n: no row of any table changed" "$(diff_ "$d" before after)" ''
 same "$n: every fingerprint, state, approval basis and public answer is the same" "$(prints)/$(public "$live")$(public "$none")" "$before/$shown"
 v1=$(check "$d" $PEOPLEPOST); same "$n: after, V has no STOP and the same first row, the check for after says PASS, the pre-flight stops" "$(line '^STOP' "$v1")/$(head -1 <<<"$v1")/$(overall "$d" $KIDSPOST)/$(overall "$d" $KIDSPRE)" "0/$(head -1 <<<"$v0")/PASS/STOP"
 same "$n: V names the state, and its counts and checksums match" "$(grep '^NOTE . Children without Amanda' <<<"$v0$v1" | grep -oE '(not )?installed$' | paste -sd,)/$(diff <(grep ^RECORD <<<"$v0") <(grep ^RECORD <<<"$v1"))" 'not installed,installed/'
 first=$(shape "$d"); editor "$d" $KIDS >/dev/null; same "$n: applying again changes nothing" "$(shape "$d")" "$first"; S[$d]=$first
 worker "$d" >/dev/null; same "$n: the worker keeps the live campaigns" "$(state "$live")/$(state "$none")" 'ready [] live/ready [] live'
 editor "$d" $UNKIDS >/dev/null; same "$n: unused, the rollback restores exactly the state before, and V has no STOP" "$(shape "$d")/$(check "$d" $PEOPLEPOST | grep -c '^STOP')/$(prints)" "${S[$from]}/0/$before"
 editor "$d" $KIDS >/dev/null
 kids=$(with 'used children' children); same "$n: a campaign with children goes live, and the public answer has only the usual fields" "$(pub "$kids")/$(public "$kids" | sed -E 's/[0-9a-f]{64}/FILE/')" 'live/{"artwork": "FILE.png", "shop_url": "https://go.shopmy.us/p/TEST-FIXTURE", "image_type": "photo"}'
 same "$n: both checks still pass with such a campaign live" "$(check "$d" $PEOPLEPOST | grep -c '^STOP')/$(overall "$d" $KIDSPOST)" 0/PASS
 a=$(su_ "$d" -c "select output->>'asset_id' from rose_exec_tasks where campaign_id='$kids' and kind='image'")
 seen=$(su_ "$d" -c "select jsonb_build_object('note',source_note,'image_type',image_type,'people',people,'reference',reference_id) from rose_exec_assets where id='$a'")
 # Two administrators at the same moment.
 { echo "begin; select public.rose_exec_correct_artwork('$a','$seen','{\"note\":\"Synthetic note by the first administrator\"}',true); select pg_sleep(1); commit;" | api=1 s >"$tmp/r1" & }
 for _ in $(seq 100); do [ "$(psql -X -q -At -U postgres -d "$d" -c "select count(*) from pg_stat_activity where datname=current_database() and wait_event='PgSleep'")" != 0 ] && break; sleep .05; done
 echo "select public.rose_exec_correct_artwork('$a','$seen','{\"people\":\"none\"}',true);" | who=two api=1 s >"$tmp/r2"; wait
 same "$n: two administrators correct the same picture: the second is refused" "$(grep -c '"changed": true' "$tmp/r1")/$(grep -c 'changed after you opened it' "$tmp/r2")/$(su_ "$d" -c "select people from rose_exec_assets where id='$a'")" 1/1/children
 kids=$(with 'used children again' children); pub "$kids" >/dev/null
 # Once such a picture exists.
 g=$(shape "$d")$(sum_ "$d"); own "$d" -f $UNKIDS >/dev/null 2>"$tmp/err"; same "$n: the rollback refuses, says how many, and changes nothing" "$(grep -c 'nothing was changed: 2 artwork record' "$tmp/err")/$(shape "$d")$(sum_ "$d")" "1/$g"
 own "$d" -f $PEOPLE >/dev/null 2>"$tmp/err"; same "$n: applying the older file again is refused and changes nothing" "$(grep -c 'violated by some row' "$tmp/err")/$(shape "$d")$(sum_ "$d")" "1/$g"
 own "$d" -f $GATE >/dev/null 2>&1; own "$d" -f $REL >/dev/null 2>&1; same "$n: the gate and release files applied again block it; V and the check stop" "$(public "$kids")/$(overall "$d" $PEOPLEPOST)/$(overall "$d" $KIDSPOST)" hidden/STOP/STOP
 drop "$d"; done
# Errors, lost connections, wrong order, a busy table.
new=${pre}_new; make "$new" "$lib"; own "$new" -f $KIDS; S[$new]=$(shape "$new"); try $KIDS "$lib" "$new" 'children file'; try $UNKIDS "$new" "$lib" 'children rollback'
x=${pre}_x; make "$x" "$new"; own "$x" -c 'drop function rose_exec_people_shown()'; same 'V and the check stop on a half installed state' "$(overall "$x" $PEOPLEPOST)$(overall "$x" $KIDSPOST)" STOPSTOP
for bad_ in "grant execute on function rose_exec_people_shown() to anon" "create or replace function rose_exec_people_shown() returns text[] language sql as 'select null::text[]'" "alter table rose_exec_assets drop constraint rose_exec_assets_people_check"; do
 for f in $PEOPLEPOST $KIDSPOST; do o=$(su_ "$new" -F ' | ' <<<"begin; $bad_; set local role $OWNER; $(file $f) rollback;" 2>&1); same "$(basename $f) stops on: ${bad_:0:60}" "$(grep -c '^STOP | OVERALL' <<<"$o")" 1; done; done
for bad_ in "create or replace function rose_exec_attach_asset(p_campaign uuid,p_asset uuid,p_evidence text) returns void language sql as 'select'" "alter table rose_exec_assets drop constraint rose_exec_assets_people_check" "drop function rose_exec_import_artwork(text,uuid,uuid,text,text,text)"; do
 o=$(su_ "$lib" -F ' | ' <<<"begin; $bad_; set local role $OWNER; $(file $KIDSPRE) rollback;" 2>&1); same "the pre-flight stops on: ${bad_:0:60}" "$(grep -c '^STOP | OVERALL' <<<"$o")" 1; done
drop "$x"; make "$x"; base "$x" $CORE; own "$x" -f $GATE; own "$x" -f $REL; g=$(shape "$x"); own "$x" -f $KIDS >/dev/null 2>"$tmp/err"; same 'without the artwork update it is refused and changes nothing' "$(grep -c 'Apply executive_artwork_people.sql first' "$tmp/err")/$(shape "$x")/$(overall "$x" $KIDSPRE)" "1/$g/STOP"
psql -X -q -U postgres -d "$lib" -c 'begin; lock table rose_exec_assets in access share mode; select pg_sleep(6); commit' >/dev/null & sleep 1; w=$(overall "$lib" $KIDSPRE); t=$(date +%s); editor "$lib" $KIDS >/dev/null 2>"$tmp/err"; t=$(( $(date +%s)-t ))
same 'a busy table: the pre-flight says WAIT, the file stops within a few seconds and nothing changes' "$w/$(grep -c 'lock timeout' "$tmp/err")/$((t<6))/$(shape "$lib")" "WAIT/1/1/${S[$lib]}"; wait
# These tests expect a database without earlier campaigns. The earlier ones must still hold on top of the new file.
drop "$x"; make "$x"; base "$x" $CORE; own "$x" -f $GATE; own "$x" -f $REL; own "$x" -f $PEOPLE; own "$x" -f $KIDS
own "$x" -c "do \$\$ declare t text; begin foreach t in array array['campaigns','tasks','assets','reviews','events'] loop execute format('alter table public.rose_exec_%I set (autovacuum_enabled=false)',t); end loop; end \$\$; alter table public.shopping_offers set (autovacuum_enabled=false)"
for t in artwork-children artwork-people publication-release single-reference image-type publication-gate publication-hardening; do out=$(su_ "$x" -f tests/executive-$t.sql 2>&1); same "tests/executive-$t.sql" "$?/$(grep -cE '^FAIL|ERROR' <<<"$out")/$(($(grep -c '^PASS' <<<"$out")>0))" 0/0/1; [ $t != artwork-children ] || printf '%s\n' "$out" | grep -E 'ERROR|^PASS'; done
# The test must notice each of these. Every change makes the rules weaker.
broken(){ local y=${pre}_y n; n=$(grep -cF -- "$2" $KIDS); [ "$n" -ge 1 ] || { bad "could not break: $1"; return; }; make "$y" "$base_"; python3 -c 'import sys; sys.stdout.write(open(sys.argv[1]).read().replace(sys.argv[2],sys.argv[3]))' $KIDS "$2" "$3" >"$tmp/broken.sql"; own "$y" -f "$tmp/broken.sql" >/dev/null 2>&1 || { bad "broken file does not apply: $1"; drop "$y"; return; }
 su_ "$y" -f tests/executive-artwork-children.sql >/dev/null 2>&1 && bad "not noticed: $1" || ok "noticed: $1"; drop "$y"; }
broken 'AI pictures of children in the table' "and coalesce(image_type,'') in ('photo','layout')" ''
broken 'a likeness reference with children' "people='children' and reference_id is null" "people='children'"
broken 'the reviewer does not confirm who is shown' "in ('none','children') then array['people_shown']" "in ('none','children') then array[]::text[]"
broken 'anyone may ask which answers exist' ' perform public.rose_exec_assert_admin();
 return array' ' return array'
finish
