#!/usr/bin/env bash
# Release-order rehearsal over EXISTING rows: worker pause/resume, failed or interrupted application,
# reapply, row readback and rollback order. Synthetic data, Supabase STUB. Called by run.sh; same safety rules.
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${PGHOST:-127.0.0.1}" in 127.0.0.1|localhost|/*) ;; *) echo 'Refusing a non-local database host' >&2; exit 2;; esac
unset PGSERVICE PGSERVICEFILE PGHOSTADDR; export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGOPTIONS='-c client_min_messages=warning'
db="rose_exec_test_$$_rehearsal"; copy="${db}_copy"; tmp=$(mktemp -d)
trap 'wait; dropdb --if-exists "$copy"; dropdb --if-exists "$db"; rm -rf "$tmp"' EXIT
q(){ psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" "$@"; }
admin=00000000-0000-4000-8000-00000000ad01
owner(){ PGOPTIONS="$PGOPTIONS -c role=rose_test_owner -c request.jwt.claim.sub=$admin" q "$@"; }
check(){ if [ "$2" = "$3" ]; then echo "PASS: $1"; else echo "FAIL: $1 -> got [$2] want [$3]"; exit 1; fi; }
gate=database/executive_publication_gate.sql; release=database/executive_publication_release.sql
gate_back=database/executive_publication_gate_rollback.sql; release_back=database/executive_publication_release_rollback.sql
# Schema, functions, grants, triggers, policies and bucket flags.
shape(){ q -c "select md5(coalesce(string_agg(d,E'\n' order by d),'')) from (
 select pg_get_functiondef(oid)||coalesce(array_to_string(proacl,','),'') d from pg_proc where pronamespace='public'::regnamespace and proname like 'rose_%'
 union all select tgname||tgrelid::regclass from pg_trigger where not tgisinternal
 union all select polname||polrelid::regclass from pg_policy
 union all select table_name||'.'||column_name||data_type from information_schema.columns where table_schema='public'
 union all select id||public::text from storage.buckets) x"; }
rows(){ q -c "select md5(coalesce(string_agg(d,E'\n' order by d),'')) from (
 select 'o'||to_jsonb(o)::text d from public.shopping_offers o
 union all select 'c'||(to_jsonb(c)-'gate_checked_at')::text from public.rose_exec_campaigns c
 union all select 't'||to_jsonb(t)::text from public.rose_exec_tasks t
 union all select 'e'||to_jsonb(e)::text from public.rose_exec_events e
 union all select 's'||to_jsonb(s)::text from storage.objects s) x"; }
catalog(){ q -c "select count(*)||':'||md5(string_agg(to_jsonb(o)::text,E'\n' order by o.id)) from public.shopping_offers o"; }
identity(){ q -c "select count(*)||':'||md5(string_agg(c.id::text||c.product_id::text||c.product::text,E'\n' order by c.id)) from public.rose_exec_campaigns c"; }
paused(){ q -c "update public.rose_exec_settings set paused=$1 where id=true"; }
tick(){ q -c "select public.rose_exec_tick()->>'$1'"; }
sleeping(){ for _ in $(seq 100); do [ "$(q -c "select count(*) from pg_stat_activity where datname=current_database() and wait_event='PgSleep'")" != 0 ] && return; sleep .05; done; echo 'FAIL: other session never slept'; exit 1; }
# A file that fails, or stalls, just before its own commit: every statement in it has already run.
inject(){ [ "$(grep -c '^commit;' "$1")" = 1 ] || { echo "FAIL: $1 is not a single transaction" >&2; exit 1; }; sed "s/^commit;/$2\ncommit;/" "$1" >"$tmp/injected.sql"; }
atomic(){ local file=$1 label=$2 s r stop
 s=$(shape); r=$(rows)
 inject "$file" 'select 1\/0;'
 for stop in 1 0; do
  owner -v ON_ERROR_STOP=$stop -f "$tmp/injected.sql" >/dev/null 2>&1 || true
  check "$label failing before commit leaves nothing behind (ON_ERROR_STOP=$stop)" "$(shape)$(rows)" "$s$r"
 done
 inject "$file" 'select pg_sleep(30);'
 owner -f "$tmp/injected.sql" >/dev/null 2>&1 & sleeping
 q -c "select pg_terminate_backend(pid) from pg_stat_activity where datname=current_database() and wait_event='PgSleep'" >/dev/null; wait
 check "$label with its connection killed before commit leaves nothing behind" "$(shape)$(rows)" "$s$r"; }

createdb "$db"
q -f tests/db/supabase-stub.sql
q -f tests/db/release-roles.sql
for f in admin_catalog scalable_catalog scalable_catalog_readonly; do owner -f "database/$f.sql"; done
owner -1 -f database/catalog_stored_search.sql
for f in executive_agent executive_agent_assets executive_agent_mobile_capture; do owner -f "database/$f.sql"; done

# Existing rows made by the version on main: waiting campaigns and one marked ready by free text alone.
q -c "insert into public.shopping_offers(name,category,url,image,description,status) select 'existing '||n,'fashion','https://example.com/existing-'||n,'https://example.com/i.png','Synthetic','published' from generate_series(1,3) n"
check 'the old worker prepares campaigns for existing products' "$(tick status)/$(q -c 'select count(*) from public.rose_exec_campaigns')" ran/3
legacy=$(q -c "select c.id from public.rose_exec_campaigns c order by c.product->>'name' limit 1")
for k in affiliate image quality; do q -c "select public.rose_exec_record_output('$legacy','$k','https://go.shopmy.us/p/TEST-FIXTURE','Synthetic free-text evidence only')" >/dev/null; done
tick status >/dev/null
check 'the old worker leaves a free-text ready label' "$(q -c "select status from public.rose_exec_campaigns where id='$legacy'")" ready

# Backup and restore procedure, on the stub only.
# pg_dump refuses a server newer than itself, which says nothing about the migration.
if [ "$(pg_dump --version | grep -oE '[0-9]+' | head -1)" -ge "$(q -c "select current_setting('server_version_num')::int/10000")" ]; then
pg_dump -Fc -f "$tmp/before.dump" "$db"; createdb "$copy"; pg_restore --exit-on-error -d "$copy" "$tmp/before.dump"
check 'a dump taken before release restores the same rows' "$(db=$copy rows)" "$(rows)"; dropdb "$copy"
else echo 'SKIPPED dump and restore: pg_dump is older than the server'; fi
offers=$(catalog); campaigns=$(identity)

# 1. Pause. The settings row lock makes the pause wait for a run already in flight.
{ echo 'begin;'; echo 'select public.rose_exec_tick();'; echo 'select pg_sleep(2);'; echo 'commit;'; } | q >/dev/null & sleeping
started=$(date +%s%N); paused true; waited=$(( ($(date +%s%N)-started)/1000000 )); wait
check 'pausing returns only after the run in flight has finished' "$([ "$waited" -ge 1000 ] && echo waited || echo "${waited}ms")" waited
before=$(rows); last=$(q -c 'select last_tick from public.rose_exec_settings')
check 'a paused worker reports paused' "$(tick status)" paused
check 'a paused run changes no row and does not advance last_tick' "$(rows)$(q -c 'select last_tick from public.rose_exec_settings')" "$before$last"

# 2. Applying while another session still holds a campaign row gives up and changes nothing.
s=$(shape); r=$(rows)
{ echo 'begin;'; echo "select 1 from public.rose_exec_campaigns where id='$legacy' for update;"; echo 'select pg_sleep(6);'; echo 'commit;'; } | q >/dev/null & sleeping
out=$(owner -f $gate 2>&1) && out=applied; wait
check 'the gate gives up on a held lock' "$(echo "$out" | grep -c 'lock timeout')" 1
check 'a gate that timed out leaves nothing behind' "$(shape)$(rows)" "$s$r"

# 3. Failed, interrupted, then successful application, in release order.
atomic $gate 'the gate'
owner -f $gate
check 'the gate keeps every catalog row' "$(catalog)" "$offers"
check 'the gate keeps campaign ids, products and snapshots' "$(identity)" "$campaigns"
check 'the unsupported ready label is withdrawn and its quality task requeued' "$(q -c "select c.status||'/'||t.status from public.rose_exec_campaigns c join public.rose_exec_tasks t on t.campaign_id=c.id and t.kind='quality' where c.id='$legacy'")" queued/queued
check 'the withdrawn evidence is kept in the activity log' "$(q -c "select count(*) from public.rose_exec_events where event='review_gate_reset' and detail like '%Synthetic free-text evidence only%'")" 1
check 'the gate leaves the worker paused' "$(tick status)" paused
atomic $release 'the release file'
check 'with only the gate applied there is no public lookup' "$(q -c "select to_regprocedure('public.rose_public_campaign(uuid)') is null")" t
owner -f $release
check 'the release file keeps every catalog row' "$(catalog)" "$offers"

# 4. Resume.
last=$(q -c 'select last_tick from public.rose_exec_settings'); paused false
check 'the resumed worker runs with no failures' "$(tick status)/$(tick failed)" ran/0
check 'last_tick advances after resume' "$(q -c "select last_tick>'$last' from public.rose_exec_settings")" t
check 'the failure list is empty' "$(q -c 'select count(*) from public.rose_exec_worker_failures')" 0

# 5. A live synthetic publication, then the gate file reapplied without the release file.
s(){ { echo '\o /dev/null'; cat tests/db/gate-fixture.sql tests/db/release-fixture.sql; echo "select pg_temp.become('one');"; echo '\o'; cat; } | q; }
api(){ { echo '\o /dev/null'; cat tests/db/gate-fixture.sql tests/db/release-fixture.sql; echo "select pg_temp.become('one'); set session authorization authenticator; set role authenticated;"; echo '\o'; cat; } | q; }
c=$(echo "select pg_temp.approved('rehearsal live');" | s)
echo "select pg_temp.publish('$c')->>'state';" | api >"$tmp/state"
public(){ q -c "select coalesce((public.rose_public_campaign(product_id)->>'shop_url'),'hidden') from public.rose_exec_campaigns where id='$c'"; }
check 'a reviewed synthetic campaign publishes' "$(cat "$tmp/state")/$(public)" live/https://go.shopmy.us/p/TEST-FIXTURE
c2=$(echo "select pg_temp.approved('rehearsal second');" | s)
released=$(shape); paused true
owner -f $gate
check 'gate reapplied alone: the live campaign stays public (known follow-up)' "$(public)" https://go.shopmy.us/p/TEST-FIXTURE
out=$(echo "select pg_temp.publish('$c2');" | api 2>&1) && out=accepted
check 'gate reapplied alone: a new publication fails closed' "$(echo "$out" | grep -c 'Distribution is completed only\|No verified publishing adapter')" 1
owner -f $release
check 'reapplying the release file restores the released schema' "$(shape)" "$released"

# 6. Wrong rollback order, on a copy: nothing refuses it.
createdb -T "$db" "$copy"
( db=$copy
  owner -f $gate_back
  check 'gate rolled back first: accepted, and the campaign is hidden' "$(public)" hidden
  check 'gate rolled back first: the release still says live' "$(q -c "select count(*) from public.rose_exec_releases where state='live'")" 1
  owner -f $gate
  check 'gate then reapplied: the campaign is public again with no new Publish' "$(public)" https://go.shopmy.us/p/TEST-FIXTURE )
dropdb "$copy"

# 7. Rollback in the documented order, including failures part way.
offers=$(catalog); campaigns=$(identity)
history(){ q -c 'select (select count(*) from public.rose_exec_reviews)||$$/$$||(select count(*) from public.rose_exec_releases)'; }
kept=$(history)
atomic $release_back 'the release rollback'
check 'a failed release rollback leaves the campaign published' "$(public)" https://go.shopmy.us/p/TEST-FIXTURE
owner -f $release_back
atomic $gate_back 'the gate rollback'
owner -f $gate_back
check 'rollback keeps every catalog row' "$(catalog)" "$offers"
check 'rollback keeps campaign ids, products and snapshots' "$(identity)" "$campaigns"
check 'rollback keeps review and publication history' "$(history)" "$kept"
check 'rollback does not put the withdrawn free-text approval back' "$(q -c "select count(*) from public.rose_exec_tasks where campaign_id='$legacy' and kind='quality' and status='done'")" 0
paused false
check 'the previous worker runs after rollback' "$(tick status)" ran
