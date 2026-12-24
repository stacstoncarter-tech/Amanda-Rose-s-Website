#!/usr/bin/env bash
# executive_artwork_people.sql over a copy that looks like production after the campaign release: checks before and
# after, approvals and a live campaign that must survive, all earlier tests again, races, rollback without data loss,
# a failure after every statement, and proof that the test notices a broken rule.
# PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/artwork-people.sh
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"
fresh=${pre}_fresh; make "$fresh"; base "$fresh" $CORE $LEDGER
psql -X -q -U postgres -d "$fresh" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1
own "$fresh" -c "create function public.rose_advance_schedule_rules() returns integer language sql security definer set search_path to 'public' as 'select -1'; revoke all on function public.rose_advance_schedule_rules() from public"
# Live in production, but in the repository only once claude/recurring-draft-fix is merged.
recurring=database/recurring_schedule_keep_drafts.sql
if [ -f $recurring ]; then own "$fresh" -f $recurring || exit 1; echo 'with the recurring schedule fix'; else echo 'without the recurring schedule fix'; fi
confirm "$fresh"
own "$fresh" -f $GATE; own "$fresh" -f $REL; worker "$fresh" >/dev/null; su_ "$fresh" -c "insert into cron.job_run_details(jobid,status,start_time) select jobid,'succeeded',now() from cron.job"
d=$fresh
s(){ { echo '\o /dev/null'; cat tests/db/gate-fixture.sql tests/db/release-fixture.sql; echo "select pg_temp.become('${who:-one}');"; [ -z "${api:-}" ] || echo 'set session authorization authenticator; set role authenticated;'; echo '\o'; cat; } | su_ "$d" 2>&1; }
public(){ echo "set role anon; select coalesce(public.rose_public_campaign((select product_id from public.rose_exec_campaigns where id='$1'))::text,'hidden');" | sed "s/set role anon; //" | su_ "$d"; }
pub(){ local r f; f=$(echo "select pg_temp.fp('$1');" | s); r=$(api=1 s <<<"with p as materialized (select public.rose_exec_release_prepare('$1','$f') j) select j->>'release_id' from p, lateral pg_temp.upload(j);"); echo "select public.rose_exec_release_publish('$r','$f')->>'state';" | api=1 s; }
state(){ echo "select (g->>'state')||' '||(g->>'missing')||' '||(g->'publication'->>'state') from (select public.rose_exec_publication_status('$1') g) x;" | s; }
live=$(echo "select pg_temp.approved('used live','photo');" | s); appr=$(echo "select pg_temp.approved('used approved','ai');" | s); wait_=$(echo "select pg_temp.make('used waiting','layout');" | s)
same 'an earlier campaign is live' "$(pub "$live")" live
# A note padded with spaces, accepted by the released functions and stuck in the released gate.
stuck=$(echo "select pg_temp.make('used stuck','photo');" | s); su_ "$d" -c "update rose_exec_assets set source_note='my      own      photo' where id=(select (output->>'asset_id')::uuid from rose_exec_tasks where campaign_id='$stuck' and kind='image')"
same 'the defect: a padded note leaves the campaign stuck' "$(state "$stuck")" 'incomplete ["evidence"] none'
old=${pre}_old; make "$old" "$fresh"; d=$old
same 'release verification and pre-flight say PASS' "$(overall "$d" $POST)$(overall "$d" $PEOPLEPRE)" PASSPASS
same 'verification for after says STOP before' "$(overall "$d" $PEOPLEPOST)" STOP
prints(){ su_ "$d" -c "select md5(string_agg(id||coalesce(public.rose_exec_publication_state(id)->>'fingerprint','-')||(public.rose_exec_publication_state(id)->>'state')||coalesce(public.rose_public_campaign(product_id)::text,'-'),'' order by id)) from rose_exec_campaigns"; }
before=$(prints); shown=$(public "$live"); check "$d" $PEOPLEPRE | grep ^RECORD >"$tmp/rec1"; snap "$d" before
editor "$d" $PEOPLE >/dev/null && ok 'applied as one editor query, worker not paused' || bad 'apply'
snap "$d" after; same 'no row of any table changed' "$(diff_ "$d" before after)" ''
same 'every fingerprint, state and public answer is the same' "$(prints)/$(public "$live")" "$before/$shown"
same 'verification for after says PASS, the earlier one and the pre-flight now stop' "$(overall "$d" $PEOPLEPOST)$(overall "$d" $POST)$(overall "$d" $PEOPLEPRE)" PASSSTOPSTOP
same 'recorded counts and checksums match' "$(check "$d" $PEOPLEPOST | grep ^RECORD | diff "$tmp/rec1" - )" ''
first=$(shape "$d"); editor "$d" $PEOPLE >/dev/null; same 'applying again changes nothing' "$(shape "$d")" "$first"
worker "$d" >/dev/null; same 'the worker keeps the live and the approved campaign' "$(state "$live")/$(state "$appr")" 'ready [] live/ready [] none'
# These tests expect a database without earlier campaigns.
run(){ for t in artwork-people publication-release single-reference image-type publication-gate publication-hardening; do [ "$3$t" != skipartwork-people ] || continue; out=$(su_ "$1" -f tests/executive-$t.sql 2>&1); same "tests/executive-$t.sql $2" "$?/$(grep -cE '^FAIL|ERROR' <<<"$out")/$(($(grep -c '^PASS' <<<"$out")>0))" 0/0/1; done; }
clean=${pre}_clean; make "$clean"; base "$clean" $CORE; own "$clean" -f $GATE; own "$clean" -f $REL; own "$clean" -f $PEOPLE
# Statistics collected halfway through the hardening test make its 60 campaigns take minutes instead of seconds.
own "$clean" -c "do \$\$ declare t text; begin foreach t in array array['campaigns','tasks','assets','reviews','events'] loop execute format('alter table public.rose_exec_%I set (autovacuum_enabled=false)',t); end loop; end \$\$; alter table public.shopping_offers set (autovacuum_enabled=false)"
run "$clean" 'on top of it' ''
own "$clean" -f $UNPEOPLE; run "$clean" 'after its rollback' skip; drop "$clean"
fix(){ echo "select public.rose_exec_correct_artwork(id,jsonb_build_object('note',source_note,'image_type',image_type,'people',people,'reference',reference_id),'$2')->>'changed' from public.rose_exec_assets where id=(select (output->>'asset_id')::uuid from public.rose_exec_tasks where campaign_id='$1' and kind='image');" | api=1 s; }
same 'the stuck campaign only needs its note corrected' "$(fix "$stuck" '{"note":"My own photo, taken in December"}')/$(state "$stuck")" 'true/review_required [] none'

# Product-only from import to the website, then two sessions at once.
only(){ echo "do \$\$ declare c uuid; f text; a uuid; begin c:=pg_temp.approved('$1','photo'); f:='campaigns/'||c||'/'||gen_random_uuid()||'.png'; insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',f,jsonb_build_object('eTag','\"'||md5(f)||'\"','size',68,'mimetype','image/png'));
 a:=public.rose_exec_import_artwork(f,c,null,'Synthetic product photo, nobody shown','photo','none'); perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only');
 perform public.rose_exec_review_campaign(c,pg_temp.fp(c),'approved','{\"product_accuracy\":true,\"people_shown\":true,\"image_type\":true,\"claims_and_disclosure\":true,\"affiliate_attribution\":true}','Synthetic combined review evidence only'); end \$\$; select id from public.rose_exec_campaigns where product->>'name'='$1';" | s; }
none=$(only 'used product only'); same 'a product-only campaign goes live' "$(pub "$none")/$(public "$none" | grep -c photo)" live/1
held(){ for _ in $(seq 100); do [ "$(psql -X -q -At -U postgres -d "$d" -c "select count(*) from pg_stat_activity where datname=current_database() and wait_event='PgSleep'")" != 0 ] && return; sleep .05; done; bad 'other session never slept'; }
asset(){ su_ "$d" -c "select output->>'asset_id' from rose_exec_tasks where campaign_id='$1' and kind='image'"; }
call(){ echo "public.rose_exec_correct_artwork('$1','$(su_ "$d" -c "select jsonb_build_object('note',source_note,'image_type',image_type,'people',people,'reference',reference_id) from rose_exec_assets where id='$1'")','$2')"; }
race(){ echo "begin; select $1; select pg_sleep(1); commit;" | api=1 s >"$tmp/r1" & held; echo "select $2;" | who=two api=1 s >"$tmp/r2"; wait $!; }
r=$(only 'race one'); a=$(asset "$r"); one=$(call "$a" '{"note":"Synthetic note by the first"}'); two=$(call "$a" '{"image_type":"ai"}')
race "$one" "$two"; same 'two administrators correct the same artwork: the second is refused' "$(grep -c '"changed": true' "$tmp/r1")/$(grep -c 'changed after you opened it' "$tmp/r2")/$(su_ "$d" -c "select image_type from rose_exec_assets where id='$a'")" 1/1/photo
r=$(only 'race two'); a=$(asset "$r"); one=$(call "$a" '{"image_type":"layout"}'); race "$one" "$one"
same 'the same correction sent twice is made and logged once' "$(grep -c '"changed": true' "$tmp/r1")/$(grep -c '"changed": false' "$tmp/r2")/$(su_ "$d" -c "select count(*) from rose_exec_events where campaign_id='$r' and event='artwork_corrected'")" 1/1/1
r=$(only 'race three'); a=$(asset "$r"); f=$(echo "select pg_temp.fp('$r');" | s)
race "$(call "$a" '{"image_type":"layout"}')" "public.rose_exec_release_prepare('$r','$f')"; same 'a correction committed first stops a publication' "$(grep -c 'changed since' "$tmp/r2")" 1
r=$(only 'race four'); a=$(asset "$r"); f=$(echo "select pg_temp.fp('$r');" | s); c=$(call "$a" '{"people":"amanda","reference":null}')
c=$(call "$a" '{"image_type":"ai"}'); plan=$(api=1 s <<<"with p as materialized (select public.rose_exec_release_prepare('$r','$f') j) select j->>'release_id' from p, lateral pg_temp.upload(j);")
race "public.rose_exec_release_publish('$plan','$f')" "$c"; same 'published first: the waiting correction is told that a live campaign would come down' "$(grep -c '"confirm": \["race four"\]' "$tmp/r2")/$(public "$r" | grep -c photo)" 1/1

# Rollback after use, and back.
snap "$d" used; rows=$(su_ "$d" -c 'select count(*) from rose_exec_assets'); editor "$d" $UNPEOPLE >/dev/null && ok 'rolled back' || bad 'rollback'
snap "$d" back; same 'the rollback changes no row' "$(diff_ "$d" used back)" ''
fns(){ su_ "$1" -c "select md5(string_agg(p.oid::regprocedure||pg_get_functiondef(p.oid)||coalesce((select string_agg(x::text,',' order by x::text) from unnest(p.proacl) x),''),'' order by p.oid::regprocedure::text)) from pg_proc p where pronamespace='public'::regnamespace and proname like 'rose_%'"; }
same 'every function and permission is back to the release' "$(fns "$d")" "$(fns "$fresh")"
same 'the earlier campaign stays live, the product-only one is blocked and hidden' "$(public "$live")/$(public "$none")/$(state "$none")" "$shown/hidden/incomplete [\"evidence\"] lapsed"
worker "$d" >/dev/null; same 'pre-flight accepts what the rollback keeps, once the worker has run' "$(overall "$d" $PEOPLEPRE)" PASS
editor "$d" $PEOPLE >/dev/null; same 'applied again: verification passes, no record is lost, and the product-only campaign waits for a new review' "$(overall "$d" $PEOPLEPOST)/$(state "$none")/$(su_ "$d" -c 'select count(*) from rose_exec_assets')" "PASS/review_outdated [] lapsed/$rows"

# Errors, lost connections, wrong order, a busy table.
new=${pre}_new; make "$new" "$fresh"; own "$new" -f $PEOPLE; undone=${pre}_undone; make "$undone" "$new"; own "$undone" -f $UNPEOPLE
for x in "$fresh" "$new" "$undone"; do S[$x]=$(shape "$x"); done
try $PEOPLE "$fresh" "$new" 'artwork file'; try $UNPEOPLE "$new" "$undone" 'artwork rollback'
x=${pre}_x; make "$x"; base "$x" $CORE; own "$x" -f $GATE; g=$(shape "$x"); editor "$x" $PEOPLE >/dev/null 2>"$tmp/err"; same 'without the release file it is refused and changes nothing' "$(grep -c 'Apply executive_publication_release.sql first' "$tmp/err")/$(shape "$x")" "1/$g"
d=$fresh; psql -X -q -U postgres -d "$d" -c 'begin; lock table rose_exec_assets in access share mode; select pg_sleep(6); commit' >/dev/null & held; t=$(date +%s); editor "$d" $PEOPLE >/dev/null 2>"$tmp/err"; t=$(( $(date +%s)-t ))
same 'a busy table stops it within a few seconds and nothing changes' "$(grep -c 'lock timeout' "$tmp/err")/$((t<6))/$(shape "$d")" "1/1/${S[$fresh]}"; wait $!

# The test must notice each of these. Every change makes the rules weaker.
broken(){ local n; n=$(grep -cF -- "$2" $PEOPLE); [ "$n" -ge 1 ] || { bad "could not break: $1"; return; }; make "$x" "$fresh"; python3 -c 'import sys; sys.stdout.write(open(sys.argv[1]).read().replace(sys.argv[2],sys.argv[3]))' $PEOPLE "$2" "$3" >"$tmp/broken.sql"; own "$x" -f "$tmp/broken.sql" >/dev/null 2>&1 || { bad "broken file does not apply: $1"; drop "$x"; return; }
 su_ "$x" -f tests/executive-artwork-people.sql >/dev/null 2>&1 && bad "not noticed: $1" || ok "noticed: $1"; drop "$x"; }
drop "$x"
broken 'a missing answer needs no reference' "else ro.id is not null end" "else ro.id is not null or a.people is null end"
broken 'the answer is not part of the approval' "||case when a.people is null then '{}'::jsonb else jsonb_build_object('people',a.people) end" ''
broken 'the reviewer does not confirm who is shown' "then array['people_shown'] else array['people_shown','authorized_likeness']" "then array[]::text[] else array['authorized_likeness']"
broken 'the likeness check is not required with Amanda' "else array['people_shown','authorized_likeness']" "else array['people_shown']"
broken 'a stale correction is accepted' "if p_seen is distinct from old then" 'if false then'
broken 'live campaigns come down without asking' 'if names is not null and p_confirm_live is not true' 'if false'
broken 'a correction keeps the review result' "where campaign_id=any(users) and kind='quality'" "where false"
broken 'a disabled reference is accepted again' "r.kind='likeness' and r.disabled_at is null and" "r.kind='likeness' and"
finish
