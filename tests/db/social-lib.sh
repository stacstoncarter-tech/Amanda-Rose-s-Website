# Sourced by social.sh and social-sender.sh. Creates one disposable database with everything installed by a
# non-superuser owner. Same safety rules as run.sh.
case "${PGHOST:-127.0.0.1}" in 127.0.0.1|localhost|/*) ;; *) echo 'Refusing a non-local database host' >&2; exit 2;; esac
unset PGSERVICE PGSERVICEFILE PGHOSTADDR; export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGOPTIONS='-c client_min_messages=warning'
db="soc_test_$$"
trap 'dropdb --if-exists --force "$db"' EXIT
q(){ psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" "$@"; }
owner(){ PGOPTIONS="$PGOPTIONS -c role=rose_test_owner -c request.jwt.claim.sub=00000000-0000-4000-8000-00000000ad01" q "$@"; }
runtest(){ local out; out=$(q -f "$1" 2>&1) || { echo "$out"; echo "FAIL $1"; return 1; }; echo "$out" | grep -E '^(PASS|FAIL)'; ! echo "$out" | grep -q '^FAIL'; }
createdb "$db"
q -f tests/db/supabase-stub.sql -f tests/db/release-roles.sql
for f in admin_catalog scalable_catalog scalable_catalog_readonly; do owner -f "database/$f.sql"; done
owner -1 -f database/catalog_stored_search.sql
for f in executive_agent executive_agent_assets executive_agent_mobile_capture executive_publication_gate executive_publication_release; do owner -f "database/$f.sql"; done
