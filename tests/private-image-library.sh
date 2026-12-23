#!/usr/bin/env bash
# The image intake and library on top of the released campaign database. Disposable local PostgreSQL and a Supabase
# STUB only. PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/private-image-library.sh
set -euo pipefail
cd "$(dirname "$0")/.."
case "${PGHOST:-127.0.0.1}" in 127.0.0.1|localhost|/*) ;; *) echo 'Refusing a non-local database host' >&2; exit 2;; esac
unset PGSERVICE PGSERVICEFILE PGHOSTADDR; export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGOPTIONS='-c client_min_messages=warning'
db="rose_exec_test_$$_library"; trap 'dropdb --if-exists --force "$db"' EXIT
q(){ psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" "$@"; }
owner(){ PGOPTIONS="$PGOPTIONS -c role=rose_test_owner -c request.jwt.claim.sub=00000000-0000-4000-8000-00000000ad01" q "$@"; }
runtest(){ local out; out=$(q -f "$1" 2>&1) || { echo "$out"; echo "FAIL $1"; return 1; }; echo "$out" | grep -E '^(PASS|FAIL)'; ! echo "$out" | grep -q '^FAIL'; }
# Everything the released campaign files created: functions, tables, columns, constraints, triggers, rules, grants.
campaign(){ q -c "select md5(string_agg(d,E'\n' order by d)) from (
 select p.oid::regprocedure||pg_get_functiondef(p.oid)||coalesce(p.proacl::text,'') d from pg_proc p where pronamespace='public'::regnamespace and proname ~ '^rose_(exec|public)_'
 union all select tgname||tgrelid::regclass||pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
 union all select polname||polrelid::regclass||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy where polname not like 'rose_private_%'
 union all select c.oid::regclass||c.relrowsecurity::text||coalesce(c.relacl::text,'') from pg_class c where relnamespace in ('public'::regnamespace,'storage'::regnamespace) and relkind in ('r','v') and relname not like 'rose_private_%'
 union all select a.attrelid::regclass||a.attname||format_type(a.atttypid,a.atttypmod) from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and relname not like 'rose_private_%' and a.attnum>0 and not a.attisdropped
 union all select conname||conrelid::regclass||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace and conrelid::regclass::text not like 'rose_private_%') x"; }
createdb "$db"
q -f tests/db/supabase-stub.sql; q -f tests/db/release-roles.sql
for f in admin_catalog scalable_catalog scalable_catalog_readonly; do owner -f "database/$f.sql"; done
owner -1 -f database/catalog_stored_search.sql
for f in executive_agent executive_agent_assets executive_agent_mobile_capture; do owner -f "database/$f.sql"; done
if owner -f database/private_image_library.sql >/dev/null 2>&1; then echo 'FAIL library applied without intake'; exit 1; fi
owner -f database/executive_publication_gate.sql; owner -f database/executive_publication_release.sql
before=$(campaign)
owner -f database/private_image_intake.sql; owner -f database/private_image_library.sql
[ "$(campaign)" = "$before" ] || { echo 'FAIL intake or library changed a released campaign object'; exit 1; }
echo 'PASS intake and library install as a non-superuser owner and change nothing released'
runtest tests/private-image-library.sql
for t in executive-publication-release executive-single-reference executive-image-type executive-publication-gate; do runtest "tests/$t.sql"; done
echo 'PASS the released campaign tests still pass with intake and library installed'
# The campaign files can still be applied again and rolled back.
owner -f database/executive_publication_gate.sql; owner -f database/executive_publication_release.sql
[ "$(campaign)" = "$before" ] || { echo 'FAIL campaign files reapply differently'; exit 1; }
if owner -f database/private_image_intake_rollback.sql >/dev/null 2>&1; then echo 'FAIL intake rolled back under the library'; exit 1; fi
owner -f database/private_image_library_rollback.sql; owner -f database/private_image_intake_rollback.sql
[ "$(campaign)" = "$before" ] && [ "$(q -c "select count(*) from pg_proc where proname like 'rose_private_%'")" = 0 ] || { echo 'FAIL rollback left something'; exit 1; }
owner -f database/private_image_intake.sql; owner -f database/private_image_library.sql
runtest tests/private-image-library.sql
echo 'PASS campaign files reapply, both rollbacks and a second apply'
