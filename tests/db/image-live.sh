#!/usr/bin/env bash
# ONE REAL IMAGE through Cloudflare Workers AI, using the real worker, a made-up product, a drawn reference and a
# disposable local database. Never part of CI. "--rehearse" replaces only the provider's answer and needs no settings.
# Needed: ROSE_LIVE_IMAGE=cloudflare, ROSE_LIVE_FREE_PLAN and ROSE_LIVE_TERMS (who confirmed what, and when),
# CLOUDFLARE_ACCOUNT_ID_FILE, CLOUDFLARE_API_TOKEN, and ROSE_LIVE_OUT, a folder outside this repository.
# All runs for an account share one limit of 1,000 neurons. The ledger lies beside the account ID file, whatever
# ROSE_LIVE_OUT is. One run at a time holds its lock, and its cost is written down before the call.
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${PGHOST:-127.0.0.1}" in 127.0.0.1|localhost) ;; *) echo 'Refusing a non-local database host' >&2; exit 2;; esac
if [ "${1:-}" != --rehearse ]; then
 [ "${ROSE_LIVE_IMAGE:-}" = cloudflare ] || { echo 'Refusing: set ROSE_LIVE_IMAGE=cloudflare to allow a real call' >&2; exit 2; }
 for v in ROSE_LIVE_FREE_PLAN ROSE_LIVE_TERMS; do x="${!v:-}"; [ ${#x} -ge 20 ] || { echo "Refusing: $v must say who confirmed it and when" >&2; exit 2; }; done
 for v in CLOUDFLARE_ACCOUNT_ID_FILE CLOUDFLARE_API_TOKEN ROSE_LIVE_OUT; do [ -n "${!v:-}" ] || { echo "Refusing: $v is missing" >&2; exit 2; }; done
fi
if [ "${1:-}" = --rehearse ]; then ledger="${ROSE_REHEARSE_LEDGER:-$(mktemp)}"; else ledger="$CLOUDFLARE_ACCOUNT_ID_FILE.neurons.log"; fi
command -v flock >/dev/null || { echo 'Refusing: flock is needed so that two runs cannot share the limit' >&2; exit 2; }
exec 9>>"$ledger"; flock -n 9 || { echo 'Refusing: another live run is in progress' >&2; exit 2; }
export ROSE_LEDGER="$ledger"
unset PGSERVICE PGSERVICEFILE PGHOSTADDR; export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGOPTIONS='-c client_min_messages=warning'
db="rose_exec_test_$$_image"; trap 'dropdb --if-exists "$db"; [ "${1:-}" != --rehearse ] || [ -n "${ROSE_REHEARSE_LEDGER:-}" ] || rm -f "$ledger"' EXIT
q(){ psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" "$@"; }
owner(){ PGOPTIONS="$PGOPTIONS -c role=rose_test_owner -c request.jwt.claim.sub=00000000-0000-4000-8000-00000000ad01" q "$@"; }
createdb "$db"; q -f tests/db/supabase-stub.sql; q -f tests/db/release-roles.sql
for f in admin_catalog scalable_catalog scalable_catalog_readonly; do owner -f "database/$f.sql"; done; owner -1 -f database/catalog_stored_search.sql
for f in executive_agent executive_agent_assets executive_agent_mobile_capture executive_publication_gate executive_publication_release executive_artwork_people image_generation_queue; do owner -f "database/$f.sql"; done
q -c 'alter function rose_image_complete(uuid,text,jsonb) owner to postgres'
node tests/db/image-live.cjs "$db" "${1:-}"
