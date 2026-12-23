#!/usr/bin/env bash
# Proves that executive_social_verify.sql notices bad states, and that the released executive_publication_verify.sql
# reports exactly the rows named in SOCIAL_PUBLISHING.md. PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/social-verify.sh
# After an intended change to executive_social.sql: --rebuild writes the two generated lists again.
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"; pre=soc_ver_$$; d=${pre}_a; V=database/executive_social_verify.sql
make "$d"; base "$d" $CORE $LEDGER; psql -X -q -U postgres -d "$d" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1
confirm "$d"; own "$d" -f $GATE; own "$d" -f $REL; worker "$d" >/dev/null; su_ "$d" -c "insert into cron.job_run_details(jobid,status,start_time) select jobid,'succeeded',now() from cron.job"
if [ "${1:-}" != --rebuild ]; then
 same 'before applying: STOP, not an error' "$(overall "$d" $V)/$(raw "$d" $V | grep -c ERROR)" STOP/0
 same 'the released check passes before applying' "$(overall "$d" $POST)" PASS
fi
own "$d" -f database/executive_social.sql
if [ "${1:-}" = --rebuild ]; then
 cte="$(sed "/^answers(pos/,\$d;/^-- functions/,/^-- end/c\\ ('','','')" $V | sed '$s/,$//')"; fns=$(own "$d" -c "$cte select string_agg(format('  (%L,%L,%L)',sig,got,acl),E',\n' order by sig collate \"C\") from have"); shp=$(own "$d" -c "$cte select got from got_shape")
 python3 - "$V" "$fns" "$shp" <<'P'
import re,sys
f,fns,shp=sys.argv[1:];s=open(f).read()
s=re.sub(r'(?s)(-- functions\n).*?(-- end\n)',lambda m:m[1]+fns+'\n'+m[2],s);s=re.sub(r"shape\(want\) as \(values \('[^']*'\)\)","shape(want) as (values ('"+shp+"'))",s);open(f,'w').write(s)
P
 exit; fi
same 'one read-only statement' "$(sed 's/--.*//' $V | grep -c ';[[:space:]]*$')/$(grep -ciE '^[[:space:]]*(insert|update|delete|create|alter|drop|grant|do|begin|commit)\b' $V)" 1/0
same 'passes right after applying' "$(overall "$d" $V)" PASS
[ "$(overall "$d" $V)" = PASS ] || raw "$d" $V
got=$(check "$d" $POST); fns=$(su_ "$d" -c "select 'Function '||replace(p.oid::regprocedure::text,'public.','') from pg_proc p where proname like 'rose\_social\_%' and proname<>'rose_social_guard' order by 1")
same 'the released check: one STOP, only for this trigger' "$(grep '^STOP' <<<"$got" | grep -v OVERALL | grep -o '^STOP | [^|]* | [^ ]* rose_social_release_down is\|^STOP | [^|]*$')" 'STOP | Exactly as released: triggers | public.rose_exec_releases: rose_social_release_down is'
same 'the released check: the trigger row names nothing else' "$(grep '^STOP | Exactly' <<<"$got" | grep -o 'which this release\|; public' | wc -l)" 1
same 'the released check: REVIEW exactly for the social functions' "$(grep '^REVIEW' <<<"$got" | cut -d'|' -f2 | sed 's/^ *//;s/ *$//' | sort)" "$(sort <<<"$fns")"
same 'and SOCIAL_PUBLISHING.md names each of them' "$(while read -r _ f; do n=${f#rose_social_}; grep -q "\`${n%%(*}\`" SOCIAL_PUBLISHING.md || echo "$f"; done <<<"$fns")/$(grep -o 'one STOP row and [0-9]* REVIEW rows' SOCIAL_PUBLISHING.md)" "/one STOP row and $(wc -l <<<"$fns") REVIEW rows"
see(){ local want=$1 row=$2 sql=$3 out; out=$(su_ "$d" -F ' | ' <<<"begin; $sql; set local role $OWNER; $(cat $V) rollback;" 2>&1)
 if grep -q "^$want | $row" <<<"$out" && grep -q "^$want | OVERALL" <<<"$out"; then ok "$row: $4"; else bad "$row: $4" "$out"; fi; }
see STOP Functions 'drop function rose_social_readback(uuid,text,text)' 'missing'
see STOP Functions "create or replace function rose_social_on(p_platform text) returns boolean language sql stable set search_path=pg_catalog,pg_temp as 'select true'" 'changed'
see STOP Functions "create function rose_social_extra() returns int language sql as 'select 1'" 'unknown'
see STOP Functions 'grant execute on function rose_social_next() to authenticated' 'open to signed-in users'
see STOP Functions "alter function rose_social_release_down() reset lock_timeout" 'the lock limit was removed'
see STOP Tables 'alter table rose_social_posts drop readback_attempts' 'a missing column'
see STOP Tables 'drop index rose_social_posts_one_idx' 'the never-twice index is gone'
see STOP Tables 'alter table rose_social_posts disable trigger rose_social_guard' 'the history guard is off'
see STOP Nobody 'alter table rose_social_posts disable row level security' 'row security off'
see STOP Nobody 'create policy p on rose_social_posts for select using(true)' 'a rule'
see STOP Nobody 'grant select on rose_social_settings to anon' 'a grant'
see STOP Nobody 'grant select(body) on rose_social_posts to authenticated' 'a column grant'
see STOP Nobody 'grant usage on sequence rose_social_events_id_seq to anon' 'the event numbers'
see STOP Ties 'drop trigger rose_social_release_down on rose_exec_releases' 'the trigger is gone'
see STOP Ties 'alter table rose_exec_releases disable trigger rose_social_release_down' 'the trigger is off'
see STOP Ties 'alter table rose_social_posts add foreign key(campaign_id) references rose_exec_campaigns(id)' 'a foreign key'
see STOP One 'alter table rose_social_events owner to rose_test_storage' 'another owner'
see STOP Sender "insert into cron.job(schedule,command,jobname) values('*/5 * * * *','x','rose-social-sender'),('*/5 * * * *','social_sender_url','y')" 'two jobs'
see LOOK Sender "insert into cron.job(schedule,command,jobname) values('*/5 * * * *','x','rose-social-sender')" 'one job'
see LOOK Sending 'update rose_social_settings set enabled=true' 'sending is on'
see LOOK Waiting "insert into rose_social_posts(campaign_id,release_id,platform,account,account_name,product_name,fingerprint,image_path,image_size,image_md5,image_mimetype,image_type,alt_text,shop_url,body,scheduled_at,expires_at,time_zone,approved_by) values(gen_random_uuid(),gen_random_uuid(),'facebook','1','x','x','x','x',1,md5(''),'x','ai','x','x','x',now()-interval '1 minute',now()+interval '1 hour','x',gen_random_uuid())" 'a due post, as after a restore'
finish
