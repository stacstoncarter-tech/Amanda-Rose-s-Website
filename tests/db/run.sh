#!/usr/bin/env bash
# Disposable local acceptance for the executive campaign database. Uses a Supabase STUB, not Supabase.
# Needs a local superuser: PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${PGHOST:-127.0.0.1}" in 127.0.0.1|localhost|/*) ;; *) echo 'Refusing a non-local database host' >&2; exit 2;; esac
unset PGSERVICE PGSERVICEFILE PGHOSTADDR; export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGOPTIONS='-c client_min_messages=warning'
db="rose_exec_test_$$"; led="${db}_ledger"; con="${db}_lock"
trap 'dropdb --if-exists "$db"; dropdb --if-exists "$led"; dropdb --if-exists "$con"' EXIT
q(){ psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" "$@"; }
shape(){ q -c "select md5(coalesce(string_agg(d,E'\n' order by d),'')) from (select pg_get_functiondef(oid)||coalesce(array_to_string(proacl,','),'') d from pg_proc where pronamespace='public'::regnamespace and proname like 'rose_exec%' union all select tgname||tgrelid::regclass from pg_trigger where not tgisinternal) x"; }
probe(){ local got; got=$(q -f tests/db/legacy-ready-probe.sql); [ "$got" = "legacy path $1" ] || { echo "FAIL probe $2: $got"; exit 1; }; echo "PASS $2: $got"; }
runtest(){ local out; out=$(q -f "$1") || { echo "$out"; return 1; }; echo "$out" | grep -E "^(PASS|FAIL)"; ! echo "$out" | grep -q "^FAIL"; }
createdb "$db"
q -f tests/db/supabase-stub.sql
for f in admin_catalog scalable_catalog scalable_catalog_readonly; do q -f "database/$f.sql"; done
q -1 -f database/catalog_stored_search.sql
for f in executive_agent executive_agent_assets executive_agent_mobile_capture; do q -f "database/$f.sql"; done
echo 'Skipped by design: executive_agent_schedule.sql (pg_cron), temporary_open_manager.sql'
createdb -T "$db" "$led"
before=$(shape)
probe OPEN 'before gate (documents the defect)'
q -f database/executive_publication_gate.sql
gated=$(shape)
# Statistics collected while these tables are nearly empty make lookups 15 times slower and the hardening test take
# minutes (as in artwork-people.sh). The tests' own time limits stay as they are.
q -c "do \$\$ declare t text; begin foreach t in array array['campaigns','tasks','assets','reviews','events'] loop execute format('alter table public.rose_exec_%I set (autovacuum_enabled=false)',t); end loop; end \$\$; alter table public.shopping_offers set (autovacuum_enabled=false)"
probe CLOSED 'after gate'
{ echo 'begin;'; cat tests/executive-agent.sql; echo; echo 'rollback;'; } | q | grep '^PASS'
runtest tests/executive-assets.sql
runtest tests/executive-mobile-capture.sql
runtest tests/executive-publication-gate.sql
runtest tests/executive-publication-hardening.sql
runtest tests/db/temp-type-exploit.sql
runtest tests/db/publish-payload.sql
runtest tests/db/callers.sql
createdb -T "$db" "$con"; bash tests/db/gate-concurrency.sh "$con"
db="$con" runtest tests/db/legacy-quality.sql
[ "$(q -c 'select (select count(*) from shopping_offers)||$$/$$||(select count(*) from rose_exec_campaigns)||$$/$$||(select count(*) from rose_exec_reviews)')" = 1/0/0 ] || { echo 'FAIL fixtures survived'; exit 1; }
echo 'PASS no fixtures survived rollback'
q -f database/executive_publication_gate_rollback.sql
[ "$(shape)" = "$before" ] || { echo 'FAIL rollback did not restore prior functions'; exit 1; }
echo 'PASS rollback restores prior function bodies, grants and triggers'
probe OPEN 'after rollback (defect returns, as documented)'
q -f database/executive_publication_gate.sql; q -f database/executive_publication_gate.sql
[ "$(shape)" = "$gated" ] || { echo 'FAIL reapply differs'; exit 1; }
runtest tests/executive-publication-gate.sql
echo 'PASS gate reapplies cleanly and repeatedly'
db="$led" q -f database/executive_operations_ledger.sql -f database/tests/executive_operations_ledger.sql | grep PASS
bash tests/db/release.sh
bash tests/db/rehearsal.sh
