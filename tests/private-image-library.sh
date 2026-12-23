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
# Two administrators at once, in a copy. s(): one signed-in request that keeps its locks for a moment.
race="${db}_race"; trap 'dropdb --if-exists --force "$race"; dropdb --if-exists --force "$db"' EXIT; createdb -T "$db" "$race"
r(){ psql -X -q -At -v ON_ERROR_STOP=1 -d "$race" "$@"; }
s(){ printf '%s\n' "set session authorization authenticator; set role authenticated; set request.jwt.claim.sub='00000000-0000-4000-8000-00000000ad01'; begin;" "$1;" "select from pg_sleep(${2:-0});" 'commit;' | r 2>&1 | tr '\n' ' ' || true; }
r -v race=1 -f tests/private-image-library.sql >/dev/null # commits one live and one approved campaign, then stops
ref=$(r -c "select id from rose_private_image_references where kind='likeness'"); c2=$(r -c "select id from rose_exec_campaigns where product->>'name'='LIB TWO'"); live=$(r -c "select string_agg(campaign_id::text,',') from rose_exec_releases where state='live'")
[ -n "$ref$c2$live" ] || { echo 'FAIL race fixture'; exit 1; }
fp=$(s "select public.rose_exec_publication_status('$c2')->>'fingerprint'" | tr -d ' ')
plan=$(s "select public.rose_exec_release_prepare('$c2','$fp')"); rel=$(r -c "select id from rose_exec_releases where state='preparing'")
r -c "insert into storage.objects(bucket_id,name,metadata) select 'rose-campaign-public',public_path,jsonb_build_object('eTag',etag,'size',size,'mimetype',mimetype) from rose_exec_releases where state='preparing'"
remove="select public.rose_private_image_reference_remove('$ref','Synthetic permission withdrawn',array['$live'::uuid])"
(s "select public.rose_exec_release_publish('$rel','$fp')" 1 >/dev/null) & sleep 0.4; got=$(s "$remove"); wait
case "$got" in *'live campaign: LIB TWO'*) ;; *) echo "FAIL a campaign going live was not noticed: $got"; exit 1;; esac
[ "$(r -c "select count(*) from rose_exec_releases where state='live'")" = 2 ] || { echo 'FAIL publish during a removal'; exit 1; }
i4=$(r -c "select id from rose_private_images i where not exists(select 1 from rose_private_image_references where image_id=i.id) order by sha256 limit 1")
r -c "update rose_private_images set subject='amanda_alone',permission='Synthetic written permission text',status='pending' where id='$i4'; insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets','references/11111111-1111-4111-8111-111111111111.png','{\"size\":5000,\"mimetype\":\"image/png\"}')"
r -c "update rose_private_images set media_type='image/png',byte_size=5000 where id='$i4'"
(s "select public.rose_private_image_tag(array['$i4'::uuid],'{\"subject\":\"child\"}')" 1 >/dev/null) & sleep 0.4; got=$(s "select public.rose_private_image_promote('$i4','pose','references/11111111-1111-4111-8111-111111111111.png')"); wait
case "$got" in *'Amanda alone'*) ;; *) echo "FAIL a photo marked as a child during the save became a reference: $got"; exit 1;; esac
[ "$(r -c "select subject from rose_private_images where id='$i4'")" = child ] || { echo 'FAIL the mark was not saved'; exit 1; }
# Deleting a photo while it becomes a reference, in both orders.
i5=$(r -c "update rose_private_images set subject='amanda_alone',permission='Synthetic written permission text',media_type='image/png',byte_size=5000,status='pending' where id=(select id from rose_private_images i where id<>'$i4' and not exists(select 1 from rose_private_image_references where image_id=i.id) limit 1) returning id")
promote="select public.rose_private_image_promote('$i5','pose','references/11111111-1111-4111-8111-111111111111.png')"
(s "$promote" 1 >/dev/null) & sleep 0.4; got=$(s "select public.rose_private_image_delete(array['$i5'::uuid],false)"); wait
case "$got" in *'in use as a reference'*) ;; *) echo "FAIL a photo was deleted while it became a reference: $got"; exit 1;; esac
r -c "delete from rose_private_image_references where image_id='$i5'; delete from rose_exec_assets where object_path like 'references/11111111%'"
(s "select public.rose_private_image_delete(array['$i5'::uuid],false)" 1 >/dev/null) & sleep 0.4; got=$(s "$promote"); wait
case "$got" in *'Image not found'*) ;; *) echo "FAIL a photo being deleted became a reference: $got"; exit 1;; esac
dropdb --force "$race"; echo 'PASS races: publishing during a removal, marking a child or deleting the photo while a reference is saved'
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
