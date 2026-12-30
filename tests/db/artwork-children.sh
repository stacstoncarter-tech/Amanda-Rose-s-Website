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
# A campaign with artwork that shows $2 (none, amanda, children, adults or amanda_adults), approved.
with(){ echo "do \$\$ declare c uuid; f text; a uuid; begin c:=pg_temp.approved('$1','photo'); f:='campaigns/'||c||'/'||gen_random_uuid()||'.png'; insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',f,jsonb_build_object('eTag','\"'||md5(f)||'\"','size',68,'mimetype','image/png'));
 a:=public.rose_exec_import_artwork(f,c,case when '$2' like 'amanda%' then (select reference_id from public.rose_exec_assets where campaign_id=c limit 1) end,'Synthetic picture, made up for this test','photo','$2'); perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only');
 perform public.rose_exec_review_campaign(c,pg_temp.fp(c),'approved','{\"product_accuracy\":true,\"people_shown\":true,\"authorized_likeness\":true,\"image_type\":true,\"claims_and_disclosure\":true,\"affiliate_attribution\":true}','Synthetic combined review evidence only'); end \$\$; select id from public.rose_exec_campaigns where product->>'name'='$1';" | s; }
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
 same "$n: V names the state, and its counts and checksums match" "$(grep '^NOTE . Only children, other adults' <<<"$v0$v1" | grep -oE '(not )?installed$' | paste -sd,)/$(diff <(grep ^RECORD <<<"$v0") <(grep ^RECORD <<<"$v1"))" 'not installed,installed/'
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
 kids=$(with 'used children again' children); pub "$kids" >/dev/null; both=$(with 'used Amanda and adults' amanda_adults); same "$n: other adults with Amanda go live in the same way" "$(pub "$both")/$(public "$both" | grep -ciE 'adult|people')" live/0
 # Once such a picture exists.
 g=$(shape "$d")$(sum_ "$d"); own "$d" -f $UNKIDS >/dev/null 2>"$tmp/err"; same "$n: the rollback refuses, says how many, and changes nothing" "$(grep -c 'nothing was changed: 3 artwork record' "$tmp/err")/$(shape "$d")$(sum_ "$d")" "1/$g"
 own "$d" -f $PEOPLE >/dev/null 2>"$tmp/err"; same "$n: applying the older file again is refused and changes nothing" "$(grep -c 'violated by some row' "$tmp/err")/$(shape "$d")$(sum_ "$d")" "1/$g"
 drop "$d"; done
# An older file applied again, and the one way back. Every kind of campaign, in every situation.
same 'the repair file is made from the two files it repairs' "$(python3 tests/db/repair-file.py | cmp - $REPAIR && echo same)" same
decide(){ echo "select public.rose_exec_review_campaign('$1',pg_temp.fp('$1'),'$2','{\"product_accuracy\":true,\"people_shown\":true,\"authorized_likeness\":true,\"image_type\":true,\"claims_and_disclosure\":true,\"affiliate_attribution\":true}','Synthetic combined review evidence only')->>'state';" | api=1 s; }
down(){ echo "select public.rose_exec_release_takedown((select id from public.rose_exec_releases where campaign_id='$1' and state='live'));" | api=1 s >/dev/null; }
seen_(){ local c; for c in "$@"; do [ "$(public "$c")" = hidden ] && printf 'hidden ' || printf 'public '; done; }
refuses(){ local g; g=$(shape "$d")$(sum_ "$d"); own "$d" -f "$2" >/dev/null 2>"$tmp/err"; same "$n: $1" "$(grep -c "$3" "$tmp/err")/$(shape "$d")$(sum_ "$d")" "1/$g"; }
for from in "$base_" "$lib"; do n="repair, ${N[$from]}"; start=${pre}_used; make "$start" "$from"; own "$start" -f $KIDS; d=$start; whole=$(shape "$d")
 kids=$(with 'r children live' children); pub "$kids" >/dev/null; am=$(with 'r amanda live' amanda); pub "$am" >/dev/null; again=$(with 'r amanda approved meanwhile' amanda); pub "$again" >/dev/null
 ad=$(with 'r adults live' adults); pub "$ad" >/dev/null; both=$(with 'r Amanda and adults live' amanda_adults); pub "$both" >/dev/null
 gone=$(with 'r adults taken down' adults); pub "$gone" >/dev/null; down "$gone"; no=$(with 'r Amanda and adults rejected' amanda_adults); pub "$no" >/dev/null; decide "$no" rejected >/dev/null; ready=$(with 'r children approved' children)
 goneold=$(echo "select pg_temp.approved('r earlier artwork taken down','photo');" | s); pub "$goneold" >/dev/null; down "$goneold"
 all="$live $none $am $kids $ad $both $again $gone $goneold $no $ready"; same "$n: at the start" "$(seen_ $all)" 'public public public public public public public hidden hidden hidden hidden '
 shown=$(public "$live")
 for how in 'gate alone' 'gate and release' 'gate, release and people'; do d=${pre}_run; make "$d" "$start"; n="repair, ${N[$from]}, $how"
  own "$d" -f $GATE; same "$n: everything with a recorded answer is hidden, V and the check stop and name the way back" "$(seen_ $all)/$(check "$d" $PEOPLEPOST | grep -c '^STOP .*Apply executive_publication_release.sql now, then executive_artwork_children_repair.sql, and nothing else')/$(check "$d" $KIDSPOST | grep -c '^STOP .*executive_artwork_children_repair.sql')" 'public hidden hidden hidden hidden hidden hidden hidden hidden hidden hidden /1/1'
  [ "$how" != 'gate alone' ] || refuses 'the repair without the release file is refused and changes nothing' $REPAIR 'Apply executive_publication_release.sql first'
  own "$d" -f $REL
  if [ "$how" = 'gate, release and people' ]; then refuses 'the people file is refused' $PEOPLE 'violated by some row'; refuses 'the children file is refused and names the repair' $KIDS 'use executive_artwork_children_repair.sql instead'
   # Someone approves and publishes before the repair, when nobody is asked who is shown.
   same "$n: approved and published before the repair" "$(decide "$again" approved)/$(pub "$again")" ready/live; fi
  same "$n: V now names only the repair" "$(check "$d" $PEOPLEPOST | grep -c '^STOP .*Apply executive_artwork_children_repair.sql, and nothing else')" 1
  worker "$d" >/dev/null; snap "$d" b; editor "$d" $REPAIR >/dev/null && ok "$n: repaired" || bad "$n: repair"; snap "$d" a
  same "$n: exactly the installed state, and no row of any table changed" "$(shape "$d")/$(diff_ "$d" b a)" "$whole/"
  same "$n: nothing became public, and the earlier campaign is the same" "$(seen_ $all)/$(public "$live")" "public hidden hidden hidden hidden hidden hidden hidden hidden hidden hidden /$shown"
  v=$(check "$d" $PEOPLEPOST); same "$n: V has no STOP, the check passes" "$(line '^STOP' "$v")/$(overall "$d" $KIDSPOST)" 0/PASS
  editor "$d" $REPAIR >/dev/null; worker "$d" >/dev/null; same "$n: repeated, and after a worker run, nothing more is public" "$(shape "$d")/$(seen_ $all)" "$whole/public hidden hidden hidden hidden hidden hidden hidden hidden hidden hidden "
  echo "$(for c in $all; do state "$c"; done | paste -sd,)" >"$tmp/states"; [ "$how" = 'gate alone' ] && echo "states: $(cat "$tmp/states")"
  same "$n: without a new review nothing can be published" "$(for c in $none $am $kids $ad $both $again $gone $no $ready; do pub "$c" | grep -c '^live'; done | paste -sd,)" 0,0,0,0,0,0,0,0,0
  same "$n: a new review and Publish bring back each of them" "$(for c in $none $am $kids $ad $both $again; do decide "$c" approved; pub "$c"; done | paste -sd,)/$(seen_ $all)" 'ready,live,ready,live,ready,live,ready,live,ready,live,ready,live/public public public public public public public hidden hidden hidden hidden '
  same "$n: and both checks still pass" "$(check "$d" $PEOPLEPOST | grep -c '^STOP')/$(overall "$d" $KIDSPOST)" 0/PASS
  drop "$d"; done
 # Only the artwork update was rolled back: approvals were never cleared, so what was live and still approved shows again.
 d=${pre}_run; make "$d" "$start"; n="repair, ${N[$from]}, artwork update rolled back"; before=$(prints); own "$d" -f $UNPEOPLE; own "$d" -f $REPAIR
 same "$n: the state before, taken down and rejected ones stay hidden, both checks pass" "$(shape "$d")/$(prints)/$(seen_ $all)/$(check "$d" $PEOPLEPOST | grep -c '^STOP')/$(overall "$d" $KIDSPOST)" "$whole/$before/public public public public public public public hidden hidden hidden hidden /0/PASS"
 own "$d" -f $UNPEOPLE; same "$n: Reject is refused then, Take down counts, also after the repair" "$(decide "$ad" rejected | grep -c 'incomplete or out of date')/$(down "$both"; own "$d" -f $REPAIR; seen_ "$ad" "$both")" '1/public hidden '; drop "$d"
 # The check at the end: a repair that would show anything it must not undoes itself.
 make "$d" "$start"; own "$d" -f $GATE; own "$d" -f $REL
 python3 - $REPAIR >"$tmp/shows.sql" <<'P'
import sys
s=open(sys.argv[1]).read();a="-- A visitor sees the same as before, or less.";assert s.count(a)==1
print(s.replace(a,"create or replace function public.rose_public_campaign(p_product uuid) returns jsonb language sql as $$ select '{\"artwork\":\"x\"}'::jsonb $$;\n"+a))
P
 refuses 'a repair that would show a hidden campaign undoes itself' "$tmp/shows.sql" 'Something would become public that must not'; drop "$d"
 [ "$from" = "$lib" ] || drop "$start"; done
# After the release file, an error or lost connection at every statement of the repair changes nothing.
bad_s=${pre}_hurt; make "$bad_s" "$start"; own "$bad_s" -f $GATE; own "$bad_s" -f $REL; S[$bad_s]=$(shape "$bad_s"); S[$start]=$whole; try $REPAIR "$bad_s" "$start" 'repair file'
d=${pre}_run; make "$d" "$lib"; n=repair; refuses 'without the children update there is nothing to repair' $REPAIR 'Nothing to repair'; drop "$d"
# Unused: after the repair the rollback still leaves exactly the state before the installation.
make "$d" "$lib"; own "$d" -f $KIDS; own "$d" -f $GATE; own "$d" -f $REL; own "$d" -f $REPAIR; own "$d" -f $UNKIDS; same 'repaired and never used, the rollback restores the state before the installation' "$(shape "$d")" "${S[$lib]}"; drop "$d"; drop "$bad_s"; drop "$start"
# Errors, lost connections, wrong order, a busy table.
new=${pre}_new; make "$new" "$lib"; own "$new" -f $KIDS; S[$new]=$(shape "$new"); try $KIDS "$lib" "$new" 'children file'; try $UNKIDS "$new" "$lib" 'children rollback'
# The earlier version of this update, which was never released: nothing is updated by half.
d=${pre}_v; make "$d" "$new"; n='earlier version'; own "$d" -c "create or replace function rose_exec_people_shown() returns text[] language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as 'begin perform public.rose_exec_assert_admin(); return array[''none'',''amanda'',''children'']; end'"
refuses 'the file is refused' $KIDS 'An earlier version of this update is installed'; refuses 'the repair is refused' $REPAIR 'An earlier version of this update is installed'
same "$n: V and both checks stop and name the way out" "$(check "$d" $PEOPLEPOST | grep -c '^STOP .*earlier version')/$(check "$d" $KIDSPOST | grep -c '^STOP .*earlier version')/$(overall "$d" $KIDSPRE)" 1/1/STOP
own "$d" -f $UNKIDS; own "$d" -f $KIDS; same "$n: rolled back and applied again it is the released state" "$(shape "$d")" "${S[$new]}"; drop "$d"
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
broken 'AI pictures of children and other adults in the table' "coalesce(image_type,'') in ('photo','layout') and" ''
broken 'a likeness reference without Amanda' "people in ('children','adults') and reference_id is null" "people in ('children','adults')"
broken 'Amanda and another adult without a likeness reference' "if p_people in ('none','children','adults') then" "if p_people in ('none','children','adults') or p_reference is null then"
broken 'the reviewer does not confirm who is shown' "in ('none','children','adults') then array['people_shown']" "in ('none','children','adults') then array[]::text[]"
broken 'anyone may ask which answers exist' ' perform public.rose_exec_assert_admin();
 return array' ' return array'
finish
