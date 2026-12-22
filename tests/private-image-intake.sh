#!/usr/bin/env bash
# Runs the intake migration against a disposable local PostgreSQL. Never point this at a live project.
# Usage: PGURL=postgres://postgres@127.0.0.1:5432 bash tests/private-image-intake.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PGURL:?Set PGURL to a disposable local server}"
case "$PGURL" in *@127.0.0.1:*|*@localhost:*) ;; *) echo 'Refusing: local servers only' >&2; exit 2;; esac
db="rose_intake_$$"; q() { psql -X -q -o /dev/null -v ON_ERROR_STOP=1 "$PGURL/$db" "$@"; }
v() { psql -X -q -At -v ON_ERROR_STOP=1 "$PGURL/$db" -c "$1"; }
psql -X -q "$PGURL/postgres" -c "create database $db"
trap 'psql -X -q "$PGURL/postgres" -c "drop database $db with (force)"' EXIT
q -f tests/private-image-intake-stub.sql
q -f database/private_image_intake.sql
q -f tests/private-image-intake.sql

# Two administrators racing for the last free space, then for the same checksum.
as="set request.jwt.sub='00000000-0000-0000-0000-00000000000a'; set role authenticated;"
race() { q -c "$as begin; select public.rose_private_image_reserve('$1',600,'image/png','r.png',gen_random_uuid(),'file',null); select pg_sleep(0.4); commit;" >/dev/null 2>&1 && echo ok || echo no; }
q -c "update public.rose_private_image_settings set max_total_bytes=1000"
h1=$(printf '1%.0s' {1..64}); h2=$(printf '2%.0s' {1..64})
r=$( (race "$h1" & race "$h2" & wait) | sort | xargs )
[ "$r" = "no ok" ] || { echo "cap race failed: $r"; exit 1; }
q -c "delete from public.rose_private_images; update public.rose_private_image_settings set max_total_bytes=100000"
r=$( (race "$h1" & race "$h1" & wait) | sort | xargs )
[ "$r $(v 'select count(*) from public.rose_private_images')" = "ok ok 1" ] || { echo "duplicate race failed: $r"; exit 1; }

if q -f database/private_image_intake_rollback.sql >/dev/null 2>&1; then echo 'rollback ran with records present'; exit 1; fi
q -c "delete from public.rose_private_images"
q -f database/private_image_intake_rollback.sql
[ "$(v "select count(*) from pg_proc where proname like 'rose\_private\_image%'")" = 0 ]
[ "$(v "select count(*) from storage.buckets where id='rose-private-originals'")" = 1 ]
# The bucket survives rollback: a changed one must be refused, an unchanged one reused.
for change in 'public=true' 'file_size_limit=1' "allowed_mime_types=array['image/svg+xml']" 'file_size_limit=null'; do
 q -c "update storage.buckets set $change"
 if q -f database/private_image_intake.sql >/dev/null 2>&1; then echo "accepted a bucket with $change"; exit 1; fi
 q -c "update storage.buckets set public=false,file_size_limit=52428800,allowed_mime_types=array['image/heif','image/heic','image/webp','image/png','image/jpeg']"
done
q -f database/private_image_intake.sql
echo 'PASS: private intake roles, reservation, object match, cap, races, review, rollback guard and reapply.'
