#!/usr/bin/env bash
# The image worker and the Private Image Library: nothing the library refuses is ever sent to a provider, at whatever
# moment it changes. Disposable local PostgreSQL with the STUB, synthetic pictures, and a stand-in for the provider.
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${PGHOST:-127.0.0.1}" in 127.0.0.1|localhost) ;; *) echo 'Refusing a non-local database host' >&2; exit 2;; esac
unset PGSERVICE PGSERVICEFILE PGHOSTADDR; export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGOPTIONS='-c client_min_messages=warning'
db="rose_exec_test_$$_image"; trap 'dropdb --if-exists --force "$db"' EXIT
q(){ psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" "$@"; }
owner(){ PGOPTIONS="$PGOPTIONS -c role=rose_test_owner -c request.jwt.claim.sub=00000000-0000-4000-8000-00000000ad01" q "$@"; }
createdb "$db"; q -f tests/db/supabase-stub.sql; q -f tests/db/release-roles.sql
for f in admin_catalog scalable_catalog scalable_catalog_readonly; do owner -f "database/$f.sql"; done; owner -1 -f database/catalog_stored_search.sql
# The queue first, without the library: the test installs the library itself, so both orders are covered.
for f in executive_agent executive_agent_assets executive_agent_mobile_capture executive_publication_gate executive_publication_release executive_artwork_people image_generation_queue; do owner -f "database/$f.sql"; done
q -c 'alter function rose_image_complete(uuid,text,jsonb) owner to postgres'
node tests/db/image-library.cjs "$db"
