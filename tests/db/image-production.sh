#!/usr/bin/env bash
# The production order of workers/image-generation/RUNBOOK.md on a disposable local database that already has the
# RELEASED gate, release and artwork files, with existing campaigns, private references, reviews and a live campaign. The
# runbook's own SQL is run word for word, and the packed Edge Function makes the picture, with stand-ins for Supabase's
# web address and for Cloudflare. Nothing here reaches a hosted project. DENO=path uses the real Edge runtime's engine;
# without it Node stands in. RECURRING=path also applies the recurring draft fix that production has.
source "$(dirname "${BASH_SOURCE[0]}")/rehearsal-lib.sh"; Q=database/image_generation_queue.sql; UQ=database/image_generation_queue_rollback.sql; SCH=database/image_generation_schedule.sql
d=${pre}_image; make "$d"; base "$d" $CORE $LEDGER
# Only their shape: what the runbook's SQL needs of Supabase's own schemas.
su_ "$d" -c "create table auth.users(id uuid primary key,email text); create schema vault; create table vault.decrypted_secrets(name text,decrypted_secret text); create schema net; create table net.calls(id bigint generated always as identity,url text,body jsonb,headers jsonb);
 create table net._http_response(id bigint,status_code int,error_msg text,created timestamptz default now());
 create function net.http_post(url text,body jsonb default '{}',params jsonb default '{}',headers jsonb default '{}',timeout_milliseconds int default 5000) returns bigint language sql as 'insert into net.calls(url,body,headers) values(url,body,headers) returning id';
 create function cron.schedule(job_name text,schedule text,command text) returns bigint language sql as 'delete from cron.job where jobname=job_name; insert into cron.job(schedule,command,jobname) values(schedule,command,job_name) returning jobid';
 create function cron.unschedule(job_name text) returns boolean language sql as 'delete from cron.job where jobname=job_name returning true';
 grant usage on schema vault,net to $OWNER,postgres; grant all on all tables in schema vault,net to $OWNER,postgres; grant select on auth.users to $OWNER"
if [ -n "${RECURRING:-}" ]; then own "$d" -c "create function public.rose_advance_schedule_rules() returns integer language sql security definer set search_path to 'public' as 'select 0'; revoke all on function public.rose_advance_schedule_rules() from public,anon,authenticated"; editor "$d" "$RECURRING"; fi
worker "$d" >/dev/null; psql -X -q -U postgres -d "$d" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1
pause "$d"; editor "$d" $GATE; editor "$d" $REL; editor "$d" $PEOPLE >/dev/null; resume "$d"; worker "$d" >/dev/null; su_ "$d" -c "insert into cron.job_run_details(jobid,status,start_time) values(1,'succeeded',now())"
s(){ { echo '\o /dev/null'; cat tests/db/gate-fixture.sql tests/db/release-fixture.sql; echo "select pg_temp.become('one');"; [ -z "${api:-}" ] || echo 'set session authorization authenticator; set role authenticated;'; echo '\o'; cat; } | su_ "$d" 2>&1; }
live=$(s <<<"select pg_temp.approved('Existing live');"); pub(){ local f r; f=$(s <<<"select pg_temp.fp('$1');"); r=$(api=1 s <<<"with p as materialized (select public.rose_exec_release_prepare('$1','$f') j) select j->>'release_id' from p, lateral pg_temp.upload(j);"); api=1 s <<<"select public.rose_exec_release_publish('$r','$f')->>'state';" >"$tmp/pub"; [ "$(cat "$tmp/pub")" = live ] || bad "publish $1" "$(cat "$tmp/pub"; echo "$f/$r")"; }
pub "$live"; kept=$(s <<<"select pg_temp.approved('Existing approved');"); taken=$(s <<<"select pg_temp.approved('Existing taken down');"); pub "$taken"; api=1 s <<<"select public.rose_exec_release_takedown(id) from rose_exec_releases where campaign_id='$taken';" >/dev/null
worker "$d" >/dev/null; confirm "$d"; codes="$codes$(raw "$d" $PEOPLEPOST | sed -nE "s/^REVIEW \\| .* \\| code ([0-9a-f]{12})\\. .*/,('\\1')/p" | tr -d '\n')"
states="select string_agg(c.product->>'name'||'='||c.status||'/'||coalesce(public.rose_exec_publication_status(c.id)->>'state','-')||'/'||coalesce(public.rose_exec_publication_status(c.id)->'publication'->>'state','-'),', ' order by c.product->>'name') from rose_exec_campaigns c"
state(){ s <<<"$states;"; }; public(){ su_ "$d" -c "set role anon" -c "select md5(coalesce(string_agg(o.id||coalesce(public.rose_public_campaign(o.id)::text,'hidden'),',' order by o.id),'')) from public.rose_public_catalog o"; }
echo "-- before: $(state)"; echo "-- $(su_ "$d" -c "select (select count(*) from rose_exec_campaigns)||' campaigns, '||(select count(*) from rose_exec_assets where kind='likeness')||' private references, '||(select count(*) from rose_exec_reviews)||' reviews, '||(select count(*) from rose_exec_releases where state='live')||' live, '||(select count(*) from storage.objects)||' files'")"
same 'before: the release passes, with one live campaign' "$(overall "$d" $PEOPLEPOST)/$(su_ "$d" -c "select count(*) from rose_exec_releases where state='live'")" PASS/1
before=$(state); page=$(public); shape0=$(shape "$d"); snap "$d" released

editor "$d" $Q >/dev/null && ok 'queue applied over the release, as one text and without superuser rights' || bad 'queue'
snap "$d" queue; new='rose_image_engines ADDED x2
rose_image_limits ADDED x1'
same 'no existing row of any table changed; only the queue has rows of its own' "$(diff_ "$d" released queue)" "$new"
same 'every campaign, approval and live publication reads as before' "$(state)/$(public)" "$before/$page"
same 'the release still passes' "$(overall "$d" $PEOPLEPOST)" PASS
shape1=$(shape "$d"); editor "$d" $Q; same 'a second apply changes nothing' "$(shape "$d")$(snap "$d" twice; diff_ "$d" queue twice)" "$shape1"
worker "$d" >/dev/null; same 'the Executive worker goes on as before' "$(state)" "$before"
editor "$d" $UQ; snap "$d" gone; same 'rolling back unused leaves the database as it was' "$(shape "$d")/$(diff_ "$d" released gone | grep -vE '^rose_exec_(settings CHANGED last_tick(,updated_at)?|campaigns CHANGED gate_checked_at) x')" "$shape0/"
same 'the release passes again' "$(overall "$d" $PEOPLEPOST)" PASS

editor "$d" $Q; editor "$d" $SCH >/dev/null 2>"$tmp/err" && bad 'schedule without secrets' || same 'the schedule refuses to start without the Vault secrets' "$(grep -c 'in Vault first' "$tmp/err")" 1
# On Supabase every function belongs to postgres, which the release's task checks accept. Match that here.
[ "$OWNER" = postgres ] || su_ "$d" -c 'alter function rose_image_complete(uuid,text,jsonb) owner to postgres'
node tests/db/image-production.cjs "$d" "$OWNER" || fails=$((fails+1))
same 'after real use the release still passes' "$(overall "$d" $PEOPLEPOST)" PASS
same 'the existing campaigns read as before' "$(state | sed 's/, /\n/g' | grep -v '^TEST ' | paste -sd, | sed 's/,/, /g')" "$before"
same 'the live page is unchanged' "$(public)" "$page"
snap "$d" used; same 'existing rows after use: only the times of the Executive worker moved' "$(su_ "$d" -c "select a.tbl||' '||coalesce((select string_agg(k,',') from jsonb_object_keys(a.row) k where a.row->k is distinct from b.row->k),'removed') from rehearsal.snap a left join rehearsal.snap b on b.step='used' and b.tbl=a.tbl and b.pk=a.pk where a.step='released' and a.row is distinct from b.row" | grep -vE '^rose_exec_(settings last_tick(,updated_at)?|campaigns gate_checked_at)$')" ''
editor "$d" $SCH >/dev/null; same 'the schedule is one job, also when applied twice' "$(editor "$d" $SCH >/dev/null; su_ "$d" -c "select count(*)||schedule from cron.job where jobname='rose-image-worker' group by schedule")" '12-59/5 * * * *'
same 'the release check accepts the schedule' "$(overall "$d" $PEOPLEPOST)" PASS
[ "$OWNER" = postgres ] || su_ "$d" -c "alter function rose_image_complete(uuid,text,jsonb) owner to $OWNER"
editor "$d" $UQ; same 'rollback after use: schedule gone, history and draft kept, release passes' "$(su_ "$d" -c "select (select count(*) from cron.job where jobname='rose-image-worker')||'/'||(select count(*) from rose_image_jobs)||'/'||(select count(*) from rose_exec_assets where source_note like 'AI-generated image from the image worker%')")/$(overall "$d" $PEOPLEPOST)/$(public)" "0/2/1/PASS/$page"
same 'the live campaign can still be taken down afterwards' "$(api=1 s <<<"select public.rose_exec_release_takedown(id)->>'state' from rose_exec_releases where campaign_id='$live' and state='live';")" down
finish
