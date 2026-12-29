#!/usr/bin/env bash
# Image queue acceptance on a disposable local PostgreSQL with the Supabase STUB. Installs as a non-superuser.
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${PGHOST:-127.0.0.1}" in 127.0.0.1|localhost) ;; *) echo 'Refusing a non-local database host' >&2; exit 2;; esac
unset PGSERVICE PGSERVICEFILE PGHOSTADDR; export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGOPTIONS='-c client_min_messages=warning'
db="rose_exec_test_$$_image"; trap 'dropdb --if-exists "$db"' EXIT
q(){ psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" "$@"; }
owner(){ PGOPTIONS="$PGOPTIONS -c role=rose_test_owner -c request.jwt.claim.sub=00000000-0000-4000-8000-00000000ad01" q "$@"; }
shape(){ q -c "select md5(coalesce(string_agg(d,E'\n' order by d),'')) from (select pg_get_functiondef(oid)||coalesce(array_to_string(proacl,','),'') d from pg_proc where pronamespace='public'::regnamespace and proname like 'rose_%' and proname<>'rose_image_audit_guard' union all select tgname||tgrelid::regclass from pg_trigger where not tgisinternal and tgname<>'rose_image_audit_fixed' union all select polname||polrelid::regclass from pg_policy where polrelid='storage.objects'::regclass) x"; }
createdb "$db"; q -f tests/db/supabase-stub.sql; q -f tests/db/release-roles.sql
for f in admin_catalog scalable_catalog scalable_catalog_readonly; do owner -f "database/$f.sql"; done; owner -1 -f database/catalog_stored_search.sql
for f in executive_agent executive_agent_assets executive_agent_mobile_capture executive_publication_gate executive_publication_release executive_artwork_people private_image_intake private_image_library; do owner -f "database/$f.sql"; done
# Statistics collected halfway through the hardening test make it take minutes instead of seconds (as in artwork-people.sh).
owner -c "do \$\$ declare t text; begin foreach t in array array['campaigns','tasks','assets','reviews','events'] loop execute format('alter table public.rose_exec_%I set (autovacuum_enabled=false)',t); end loop; end \$\$; alter table public.shopping_offers set (autovacuum_enabled=false)"
before=$(shape); owner -f database/image_generation_queue.sql; after=$(shape); owner -f database/image_generation_queue.sql
[ "$(shape)" = "$after" ] || { echo 'FAIL repeated apply differs'; exit 1; }
owner -f database/image_generation_queue_rollback.sql
[ "$(shape)" = "$before" ] && [ "$(q -c "select count(*) from pg_class where relname like 'rose_image%'")" = 0 ] || { echo 'FAIL unused rollback left something'; exit 1; }
owner -f database/image_generation_queue.sql; echo 'PASS installs without superuser rights, reapplies, and rolls back completely when unused'
# The existing release tests must behave the same with the queue installed.
for t in executive-artwork-people executive-publication-release executive-single-reference executive-image-type executive-publication-gate executive-publication-hardening; do out=$(q -f "tests/$t.sql" 2>&1) || { echo "$out"; exit 1; }; ! grep -q '^FAIL' <<<"$out" || { echo "$out"; exit 1; }; echo "PASS $t with the queue installed ($(grep -c '^PASS' <<<"$out") checks)"; done
# On Supabase every function belongs to postgres, which the release's task checks accept. Match that here.
q -c 'alter function rose_image_complete(uuid,text,jsonb) owner to postgres'
node tests/db/image-generation.cjs "$db"
q -c 'alter function rose_image_complete(uuid,text,jsonb) owner to rose_test_owner'
q -c "update rose_image_limits set likeness_transfer=true,likeness_transfer_note='Switched on by this test before the rollback'"
jobs=$(q -c 'select count(*) from rose_image_audit'); owner -f database/image_generation_queue_rollback.sql
[ "$(shape)" = "$before" ] && [ "$(q -c 'select count(*) from rose_image_audit')" = "$jobs" ] && [ "$(q -c "select count(*) from rose_image_jobs where status in ('queued','running')")" = 0 ] || { echo 'FAIL rollback'; exit 1; }
if q -c 'delete from rose_image_audit' 2>/dev/null; then echo 'FAIL history became editable'; exit 1; fi
off(){ [ "$(q -c 'select likeness_transfer from rose_image_limits')" = f ]; }
off || { echo 'FAIL likeness transfer survived the rollback'; exit 1; }
owner -f database/image_generation_queue.sql; [ "$(shape)" = "$after" ] && off || { echo 'FAIL reapply differs'; exit 1; }
echo 'PASS rollback after use restores the release, keeps the history protected, and can be reapplied'
# Tables of an earlier version: stop and change nothing. Their unused rollback then clears the way.
older(){ local out; if out=$(owner -f database/image_generation_queue.sql 2>&1); then echo "FAIL installed over older tables: $1"; exit 1; fi; grep -q 'earlier image queue version' <<<"$out" || { echo "$out"; exit 1; }; }
q -c 'alter table rose_image_limits rename likeness_transfer to earlier'; was=$(shape); older 'limits'; [ "$(shape)" = "$was" ]; q -c 'alter table rose_image_limits rename earlier to likeness_transfer'
q -c 'alter table rose_image_brand_rules rename kind to earlier'; older 'rules'; q -c 'alter table rose_image_jobs add attached boolean'; older 'attached by itself'; q -c 'alter table rose_image_jobs drop attached'; q -c 'drop table rose_image_brand_rules'; older 'no rules table'
q -c 'alter table rose_image_audit disable trigger user' -c 'delete from rose_image_audit' -c 'alter table rose_image_limits drop column likeness_transfer cascade'
owner -f database/image_generation_queue_rollback.sql; owner -f database/image_generation_queue.sql; [ "$(shape)" = "$after" ] || { echo 'FAIL install after clearing older tables'; exit 1; }
echo 'PASS older tables stop the install with a clear message; once cleared by the rollback it installs normally'
owner -c "create function public.rose_image_set_brand_rule(text,text,boolean,boolean,text) returns jsonb language sql as 'select null::jsonb'"
owner -f database/image_generation_queue.sql; [ "$(q -c "select count(*) from pg_proc where proname='rose_image_set_brand_rule'")" = 1 ] || { echo 'FAIL the earlier rule function is still there'; exit 1; }
echo 'PASS the earlier rule function, which asks for no confirmation, is removed'
