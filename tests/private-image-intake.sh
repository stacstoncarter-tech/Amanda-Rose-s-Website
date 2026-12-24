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
q -c 'select storage.own_like_supabase()'
q -f tests/private-image-intake.sql

# Two administrators racing for the last free space, then for the same checksum.
as="set request.jwt.sub='00000000-0000-0000-0000-00000000000a'; set role authenticated;"
race() { q -c "$as begin; select public.rose_private_image_reserve('$1',600,'image/png','r.png',gen_random_uuid(),'file',null); select pg_sleep(0.4); commit;" >/dev/null 2>&1 && echo ok || echo no; }
q -c "update public.rose_private_image_settings set max_total_bytes=1000,store='website'"
h1=$(printf '1%.0s' {1..64}); h2=$(printf '2%.0s' {1..64})
r=$( (race "$h1" & race "$h2" & wait) | sort | xargs )
[ "$r" = "no ok" ] || { echo "cap race failed: $r"; exit 1; }
q -c "delete from public.rose_private_images; update public.rose_private_image_settings set max_total_bytes=100000"
r=$( (race "$h1" & race "$h1" & wait) | sort | xargs )
[ "$r $(v 'select count(*) from public.rose_private_images')" = "ok ok 1" ] || { echo "duplicate race failed: $r"; exit 1; }

# A delete racing a completion, in both orders, following how Storage deletes: lock the object, test the policy, delete.
h3=$(printf '3%.0s' {1..64}); o3="originals/33/$h3.png"; del="set storage.allow_delete_query='true';"
seed() { q -c "$del delete from storage.objects; delete from public.rose_private_images"; q -c "$as select public.rose_private_image_reserve('$h3',5,'image/png','r.png',gen_random_uuid(),'file',null); insert into storage.objects values('rose-private-originals','$o3','{\"size\":5,\"mimetype\":\"image/png\"}')"; }
state() { v "select status||' '||(select count(*) from storage.objects) from public.rose_private_images"; }
seed; q -c "$del begin; select 1 from storage.objects where name='$o3' for update; delete from storage.objects where name='$o3'; select pg_sleep(0.6); commit" &
sleep 0.2; q -c "$as select public.rose_private_image_complete('$h3')" 2>/dev/null || true; wait
[ "$(state)" = 'uploading 0' ] || { echo "completed during a delete: $(state)"; exit 1; }
seed; q -c "$as begin; select public.rose_private_image_complete('$h3'); select pg_sleep(0.6); commit" &
sleep 0.2; q -c "$del begin; select 1 from storage.objects where name='$o3' for update; set local request.jwt.sub='00000000-0000-0000-0000-00000000000a'; set local role authenticated; delete from storage.objects where name='$o3'; commit"; wait
[ "$(state)" = 'pending 1' ] || { echo "deleted during a completion: $(state)"; exit 1; }
q -c "$del delete from storage.objects; delete from public.rose_private_images where sha256='$h3'; insert into public.rose_private_images(sha256,byte_size,stored_bytes,store,media_type,original_name,source,batch_id,created_by) values('$h1',1,1,'website','image/png','x','file',gen_random_uuid(),gen_random_uuid())"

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
