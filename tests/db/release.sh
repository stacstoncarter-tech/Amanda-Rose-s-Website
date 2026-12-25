#!/usr/bin/env bash
# Website publication acceptance: installs everything as a NON-SUPERUSER owner, then tests permissions,
# tampering, lapses, takedown, races, rollback and reapply. Called by run.sh; same safety rules.
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${PGHOST:-127.0.0.1}" in 127.0.0.1|localhost|/*) ;; *) echo 'Refusing a non-local database host' >&2; exit 2;; esac
unset PGSERVICE PGSERVICEFILE PGHOSTADDR; export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGOPTIONS='-c client_min_messages=warning'
db="rose_exec_test_$$_release"
trap 'dropdb --if-exists "$db"' EXIT
q(){ psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" "$@"; }
# The migration owner: no superuser rights, but bypasses row security, like "postgres" on Supabase. It may
# create storage policies through membership in the storage owner (Supabase uses an extension for that).
owner(){ PGOPTIONS="$PGOPTIONS -c role=rose_test_owner -c request.jwt.claim.sub=00000000-0000-4000-8000-00000000ad01" q "$@"; }
runtest(){ local out; out=$(q -f "$1" 2>&1) || { echo "$out"; echo "FAIL $1"; return 1; }; echo "$out" | grep -E '^(PASS|FAIL)'; ! echo "$out" | grep -q '^FAIL'; }
shape(){ q -c "select md5(coalesce(string_agg(d,E'\n' order by d),'')) from (select pg_get_functiondef(oid)||coalesce(array_to_string(proacl,','),'') d from pg_proc where pronamespace='public'::regnamespace and proname like 'rose_%' union all select tgname||tgrelid::regclass from pg_trigger where not tgisinternal union all select polname||polrelid::regclass from pg_policy where polrelid='storage.objects'::regclass) x"; }
createdb "$db"
q -f tests/db/supabase-stub.sql
q -f tests/db/release-roles.sql
for f in admin_catalog scalable_catalog scalable_catalog_readonly; do owner -f "database/$f.sql"; done
owner -1 -f database/catalog_stored_search.sql
for f in executive_agent executive_agent_assets executive_agent_mobile_capture executive_publication_gate; do owner -f "database/$f.sql"; done
# Statistics collected while these tables are nearly empty make lookups 15 times slower and the hardening test take
# minutes (as in artwork-people.sh). The tests' own time limits stay as they are.
q -c "do \$\$ declare t text; begin foreach t in array array['campaigns','tasks','assets','reviews','events'] loop execute format('alter table public.rose_exec_%I set (autovacuum_enabled=false)',t); end loop; end \$\$; alter table public.shopping_offers set (autovacuum_enabled=false)"
gated=$(shape)
owner -f database/executive_publication_release.sql
released=$(shape)
owner -f database/executive_publication_release.sql
[ "$(shape)" = "$released" ] || { echo 'FAIL repeated apply differs'; exit 1; }
[ "$(q -c "select count(*) from pg_proc where pronamespace='public'::regnamespace and proname like 'rose_%' and proowner='postgres'::regrole")" = 0 ] || { echo 'FAIL something was installed by a superuser'; exit 1; }
echo 'PASS release installs and reapplies as a non-superuser owner'
runtest tests/executive-publication-release.sql
runtest tests/executive-single-reference.sql
runtest tests/executive-image-type.sql
runtest tests/executive-publication-gate.sql
runtest tests/executive-publication-hardening.sql
bash tests/db/release-concurrency.sh "$db"
# The concurrency test leaves one live publication behind for the rollback.
[ "$(q -c "select count(*) from rose_exec_releases where state='live'")" -ge 1 ] || { echo 'FAIL no live publication to roll back'; exit 1; }
owner -f database/executive_publication_release_rollback.sql
[ "$(shape)" = "$gated" ] || { echo 'FAIL rollback did not restore the gate'; exit 1; }
[ "$(q -c "select (select count(*) from rose_exec_releases where state<>'down')||'/'||(select count(*) from rose_exec_tasks where kind='distribution' and status='done')||'/'||(select public from storage.buckets where id='rose-campaign-public')")" = 0/0/false ] || { echo 'FAIL rollback left something published'; exit 1; }
echo 'PASS rollback restores the gate, ends every publication and closes the bucket'
if owner -f database/executive_publication_release.sql >/dev/null 2>&1; then echo 'FAIL reapply reopened leftover files'; exit 1; fi
[ "$(shape)" = "$gated" ] || { echo 'FAIL refused reapply changed something'; exit 1; }
q -c "delete from storage.objects where bucket_id='rose-campaign-public'"
owner -f database/executive_publication_release.sql
[ "$(shape)" = "$released" ] || { echo 'FAIL reapply differs'; exit 1; }
[ "$(q -c "select count(*) from rose_exec_releases where state<>'down'")" = 0 ] || { echo 'FAIL reapply republished'; exit 1; }
runtest tests/executive-publication-release.sql
echo 'PASS reapply is refused while old files remain, then works and republishes nothing'
owner -f database/executive_publication_release_rollback.sql; owner -f database/executive_publication_gate_rollback.sql
echo 'PASS both migrations roll back in order'
