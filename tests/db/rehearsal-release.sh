#!/usr/bin/env bash
# Full rehearsal of the release order in EXECUTIVE_PUBLICATION_RUNBOOK.md on a disposable local database:
# back up, check, pause, apply both files, verify, resume, use, reverse, apply again. After every step each
# row of every existing table is compared with the step before.
# PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/rehearsal-release.sh
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"
d=${pre}_main; make "$d"; base "$d" $CORE $LEDGER; confirm "$d"
psql -X -q -U postgres -d "$d" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1
echo "Files run as $OWNER"
counts(){ su_ "$d" -c "select string_agg(tbl||' '||n||' '||left(sum,8),', ' order by tbl) from rehearsal.sums where step='$1' and tbl !~ 'rose_ops'"; }
step(){ snap "$d" "$1"; echo "-- after $1: $(counts "$1")"; }
# A signed-in administrator: SQL from stdin, through the API's own login role when api=1.
s(){ { echo '\o /dev/null'; cat tests/db/gate-fixture.sql tests/db/release-fixture.sql; echo "select pg_temp.become('one');"; [ -z "${api:-}" ] || echo 'set session authorization authenticator; set role authenticated;'; echo '\o'; cat; } | su_ "$d" 2>&1; }
public(){ echo "set role anon; select coalesce(public.rose_public_campaign('$1')::text,'hidden');" | su_ "$d"; }
state(){ su_ "$d" -c "select x.status||'/'||(select string_agg(left(t.kind,3)||':'||t.status,' ' order by t.kind) from rose_exec_tasks t where t.campaign_id=x.id) from rose_exec_campaigns x join shopping_offers o on o.id=x.product_id where o.name='$1'"; }

step start; old=$(shape "$d")
[ "$(pg_dump --version | grep -oE '[0-9]+' | head -1)" -ge "$(su_ "$d" -c "select current_setting('server_version_num')::int/10000")" ] && dump=1 || dump=''
[ -z "$dump" ] || pg_dump -Fc -d "$d" -f "$tmp/backup" 2>"$tmp/err" || bad 'backup' "$(cat "$tmp/err")"
same 'pre-flight says WAIT until the worker is paused' "$(overall "$d" $PRE)" WAIT
pause "$d"
same 'pre-flight says PASS once it is paused' "$(overall "$d" $PRE)" PASS
same 'a paused run does nothing' "$(worker "$d")" '{"status": "paused"}'
step paused
same 'pausing changes one settings row only' "$(diff_ "$d" start paused)" 'rose_exec_settings CHANGED paused x1'
check "$d" $PRE | grep ^RECORD >"$tmp/before"

editor "$d" $GATE >/dev/null && ok 'gate file applied' || bad 'gate file'
step gate
typed(){ su_ "$d" -c "select public.rose_exec_publication_status(c.id)->>'state'||'/'||(public.rose_exec_publication_status(c.id)->'missing')::text from rose_exec_campaigns c join shopping_offers o on o.id=c.product_id where o.name='Rehearsal full-ready'"; }
same 'gate changes exactly: 2 false ready labels, 3 unreviewed quality results, 3 log entries keeping the old values, 6 drafted captions' "$(diff_ "$d" paused gate)" 'rose_exec_campaigns CHANGED status,updated_at x2
rose_exec_events ADDED x3
rose_exec_tasks CHANGED output,reason,status,updated_at x3
rose_exec_tasks CHANGED output,updated_at x6'
same 'the 6 captions lose one sentence and nothing else' "$(su_ "$d" -c "select count(*) from rehearsal.snap a join rehearsal.snap b using(tbl,pk) where a.step='paused' and b.step='gate' and tbl='rose_exec_tasks' and a.row->>'kind'='copy' and replace(a.row->'output'->>'caption',' Digitally generated product illustration where applicable.','')=b.row->'output'->>'caption' and a.row->'output'<>b.row->'output' and (a.row->'output')-'caption'=(b.row->'output')-'caption'")" 6
same 'the log holds the person'"'"'s note, old status and old label' "$(su_ "$d" -c "select count(*) from rose_exec_events where event='review_gate_reset' and detail like '%checked by a person%' and detail like '%\"quality_status\": \"done\"%' and detail ~ '\"campaign_status\": \"(ready|blocked)\"'")" 3
same 'verification stops between the two files' "$(overall "$d" $POST)" STOP
editor "$d" $REL >/dev/null && ok 'release file applied' || bad 'release file'
step release
same 'release changes no existing row and adds one empty public bucket' "$(diff_ "$d" gate release)" 'storage.buckets ADDED x1'
new=$(shape "$d")
same 'verification says WAIT while the worker is paused' "$(overall "$d" $POST)" WAIT
check "$d" $POST | grep ^RECORD >"$tmp/after"
same 'recorded counts and checksums match before and after, except 3 log entries' "$(diff "$tmp/before" "$tmp/after" | grep -c '^[<>]')/$(diff "$tmp/before" "$tmp/after" | grep -c 'activity log')" 2/2
same 'nothing is public' "$(su_ "$d" -c "select count(*) from rose_exec_releases")$(public "$(su_ "$d" -c "select id from shopping_offers where name='Rehearsal full-ready'")")" 0hidden

echo "-- campaigns before the first run: full-ready=$(state 'Rehearsal full-ready'); edited=$(state 'Rehearsal edited')"
resume "$d"; worker "$d" >/dev/null; su_ "$d" -c "insert into cron.job_run_details(jobid,status,start_time) select jobid,'succeeded',now() from cron.job"
step firstrun
same 'products, files, assets, administrators and ledger are untouched by the first run' "$(diff_ "$d" release firstrun | grep -vE '^rose_exec_(campaigns|tasks|events|settings) ')" ''
diff_ "$d" release firstrun | sed 's/^/   first run: /'
echo "-- campaigns after the first run: full-ready=$(state 'Rehearsal full-ready'); edited=$(state 'Rehearsal edited')"
same 'a campaign with complete evidence keeps it and waits for the new review' "$(state 'Rehearsal full-ready')" 'blocked/aff:done cop:done cre:done dis:blocked ima:done qua:blocked'
same 'its artwork has no recorded type, so it cannot be reviewed yet' "$(typed)" 'incomplete/["image_type"]'
echo "select public.rose_exec_set_image_type((select (output->>'asset_id')::uuid from public.rose_exec_tasks t join public.rose_exec_campaigns c on c.id=t.campaign_id where t.kind='image' and c.product->>'name'='Rehearsal full-ready'),'layout');" | api=1 s >/dev/null
same 'recording the type is all it needs before the review' "$(typed)" 'review_required/[]'
same 'a campaign whose product was edited unnoticed loses its evidence, as the pre-flight warned' "$(state 'Rehearsal edited')" 'blocked/aff:blocked cop:done cre:done dis:blocked ima:blocked qua:blocked'
same 'verification says PASS after a run' "$(overall "$d" $POST)" PASS

# Real use: one campaign published, one published and taken down, one approved only.
live=$(echo "select pg_temp.approved('used live');" | s); gone=$(echo "select pg_temp.approved('used gone');" | s); appr=$(echo "select pg_temp.approved('used approved');" | s)
pub(){ local r f; f=$(echo "select pg_temp.fp('$1');" | s); r=$(api=1 s <<<"with p as materialized (select public.rose_exec_release_prepare('$1','$f') j) select j->>'release_id' from p, lateral pg_temp.upload(j);"); echo "select public.rose_exec_release_publish('$r','$f')->>'state';" | api=1 s; }
# Evidence attached after a refresh by the new worker, to see what the old worker does with it later.
echo "select pg_temp.fill(id) from public.shopping_offers where name='Rehearsal edited';" | s >/dev/null
down(){ echo "select public.rose_exec_release_takedown(id)->>'state' from public.rose_exec_releases where campaign_id='$1' and state='live';" | api=1 s; }
prod(){ su_ "$d" -c "select product_id from rose_exec_campaigns where id='$1'"; }
same 'two campaigns publish' "$(pub "$live")$(pub "$gone")" livelive
same 'one is taken down' "$(down "$gone")" down
worker "$d" >/dev/null
visible(){ echo "$(public "$(prod "$live")" | grep -c shop_url)/$(public "$(prod "$gone")")/$(public "$(prod "$appr")")"; }
same 'one page shows its campaign, the others do not' "$(visible)" 1/hidden/hidden
same 'verification still says PASS in use' "$(overall "$d" $POST)" PASS
step used

# Reverse, following the runbook: pause, then release rollback, then gate rollback. One campaign is still live.
pause "$d"; snap "$d" used
editor "$d" $UNREL >/dev/null && ok 'release rolled back with a campaign still live' || bad 'release rollback'
step unreleased
same 'release rollback changes the live release, its task, the bucket and the log only' "$(diff_ "$d" used unreleased)" 'rose_exec_events ADDED x1
rose_exec_releases CHANGED end_reason,ended_at,state x1
rose_exec_tasks CHANGED output,reason,status,updated_at x1
storage.buckets CHANGED public x1'
editor "$d" $UNGATE >/dev/null && ok 'gate rolled back' || bad 'gate rollback'
step ungated
same 'gate rollback changes no row except the removed column' "$(diff_ "$d" unreleased ungated | grep -v 'CHANGED gate_checked_at x')" ''
same 'reviews and publication history are kept' "$(su_ "$d" -c "select (select count(*) from rose_exec_reviews)||'/'||(select count(*) from rose_exec_releases)||'/'||(select count(*) from rose_exec_releases where state='down')")" 3/2/2
same 'only the two history tables and the recorded image types are left over' "$(su_ "$d" <<<"begin; drop table rose_exec_releases,rose_exec_reviews; alter table rose_exec_assets drop image_type; $SHAPE; rollback;")" "$old"
same 'pre-flight refuses to apply again while public files remain' "$(overall "$d" $PRE)/$(check "$d" $PRE | grep -c '^STOP | Public campaign bucket')" STOP/1
editor "$d" $REL >/dev/null 2>&1 && bad 'release applied without the gate' || ok 'release file refuses without the gate'

# Forward again while still paused.
su_ "$d" -c "delete from storage.objects where bucket_id='rose-campaign-public'"
same 'pre-flight says PASS after the files are removed' "$(overall "$d" $PRE)" PASS
snap "$d" ungated; editor "$d" $GATE >/dev/null; editor "$d" $REL >/dev/null; step again
same 'second apply restores the same database' "$(shape "$d")" "$new"
same 'valid approvals survive reverse and second apply; nothing is reset' "$(diff_ "$d" ungated again | grep -v 'CHANGED gate_checked_at x')" 'storage.buckets CHANGED public x1'
same 'nothing is republished by itself' "$(visible)" 0/hidden/hidden
same 'an administrator can publish it again with the same approval' "$(pub "$live")/$(visible)" live/1/hidden/hidden

# What is lost when the worker is NOT paused after a rollback.
clone=${pre}_run; make "$clone" "$d"; own "$clone" -f $UNREL; own "$clone" -f $UNGATE
ready(){ su_ "$clone" -c "select count(*) from rose_exec_tasks t where kind='image' and status='done'"; }
b=$(ready); resume "$clone"; worker "$clone" >/dev/null; a=$(ready)
echo "-- old worker run after a rollback: campaigns with artwork evidence $b before, $a after"
same 'known limit: the old worker discards evidence attached after a refresh, so stay paused after a rollback' "$((b-a))" 1

if [ -n "$dump" ]; then
# Restore the backup somewhere else and compare it with the start, not with the current database.
r=${pre}_restored; make "$r"; pg_restore -d "$r" "$tmp/backup" 2>"$tmp/err"; [ -s "$tmp/err" ] && sed 's/^/   /' "$tmp/err" | head -5
same 'the backup restores to the starting functions, grants and rules' "$(shape "$r")" "$old"
su_ "$r" -c "select rehearsal.take('restored')" >/dev/null; same 'every restored row equals the row at the start' "$(diff_ "$r" start restored)$(su_ "$r" -c "select count(*)>0 from rehearsal.snap where step='start'")" "$(su_ "$r" -c "select count(*)>0 from rehearsal.snap where step='restored'")"
same 'the RECORD rows of the pre-flight match on the restored copy' "$(check "$r" $PRE | grep ^RECORD)" "$(cat "$tmp/before")"
# Data only, into tables that already exist: what the "circular foreign-key constraints" warning is about.
# plain: loaded as it is. off: triggers and foreign keys off while loading, with session_replication_role.
dataonly(){ local from=$1 how=$2; r=${pre}_data; drop "$r"; make "$r"; pg_dump --schema-only -d "$from" -f "$tmp/schema.sql"; psql -X -q -d "$r" -f "$tmp/schema.sql" >/dev/null 2>&1
 pg_dump --data-only -n public -n storage -d "$from" -f "$tmp/data.sql" 2>"$tmp/warn"; snap "$from" source
 { [ "$how" = off ] && echo "set session_replication_role=replica;"; cat "$tmp/data.sql"; } | su_ "$r" -1 -f - >/dev/null 2>"$tmp/err" || { grep -m1 ERROR "$tmp/err" | sed 's/.*ERROR: */-- refused: /' >&2; echo refused; return; }
 su_ "$r" -c "select rehearsal.take('restored')" >/dev/null; [ "$(su_ "$r" -c "select string_agg(tbl||n||sum,',' order by tbl) from rehearsal.sums where step='restored'")" = "$(su_ "$from" -c "select string_agg(tbl||n||sum,',' order by tbl) from rehearsal.sums where step='source' and tbl not like 'rose_ops%'")" ] || echo -n 'rows differ, '
 [ "$(su_ "$r" -c "select count(*) from rose_exec_assets a where reference_id is not null and not exists(select 1 from rose_exec_assets b where b.id=a.reference_id)")" = 0 ] && echo "same rows, $(su_ "$r" -c 'select count(*) from rose_exec_assets where reference_id is not null') linked"; }
dbs+=("${pre}_data") # made in a subshell, so clean up from here
c=${pre}_start; make "$c"; pg_restore -d "$c" "$tmp/backup" 2>/dev/null
same 'data only, before the release: loads as it is, artwork links complete' "$(dataonly "$c" plain)" "$(dataonly "$c" off)"
same 'pg_dump warns about rose_exec_assets' "$(grep -c 'rose_exec_assets' "$tmp/warn")" 1; echo "-- $(dataonly "$c" plain)"
same 'data only, after the release: the guards refuse it unless they are off while loading' "$(dataonly "$d" plain)/$(dataonly "$d" off | sed 's/[0-9]* linked/linked/')" 'refused/same rows, linked'
else echo 'SKIPPED restore: pg_dump is older than the server'; fi
finish
