#!/usr/bin/env bash
# A likeness reference that the Private Image Library knows as anything but "Amanda alone" is refused by the database for
# new artwork, corrections and attachments. Existing links, approvals, live campaigns, take-down and publishing again stay
# as they are. Disposable local databases, synthetic metadata.
# PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/library-guard.sh
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"
I=database/private_image_intake.sql; L=database/private_image_library.sql; UNI=database/private_image_intake_rollback.sql; UNL=database/private_image_library_rollback.sql
NO='This likeness reference cannot be used: the Private Image Library does not say'
a=${pre}_empty; g=${pre}_rel; h=${pre}_people; x=${pre}_race
# as(db,sql,seconds): one signed-in request that keeps its locks for a while. Prints what it returns, on one line.
as(){ printf '%s\n' "set session authorization authenticator; set role authenticated; set request.jwt.claim.sub='00000000-0000-4000-8000-00000000ad01'; begin;" "$2;" "select from pg_sleep(${3:-0});" 'commit;' | su_ "$1" 2>&1 | tr '\n' ' ' | sed 's/ *$//'; }
val(){ su_ "$1" -c "select $3 from guard.c where name='$2'"; }
no(){ case "$3" in *"$4"*) ok "$1: $2";; *) bad "$1: $2" "$3";; esac; }
sql(){ printf "set session authorization authenticator; set role authenticated;\n\\\\i tests/db/library-guard.sql\n%s\n" "$2" | PGOPTIONS="$PGOPTIONS -c request.jwt.claim.sub=00000000-0000-4000-8000-00000000ad01" psql -X -q -At -v ON_ERROR_STOP=1 -d "$1" 2>&1; }
# What approval and the website say about every existing campaign.
state(){ su_ "$1" -c "select string_agg(c.name||' '||(s->>'fingerprint')||' '||(s->>'ready')||' '||coalesce(s->'publication'->>'state','')||' '||(public.rose_public_campaign(k.product_id) is not null)::text||' '||k.status||' '||(select string_agg(kind||status||output::text,'' order by kind) from rose_exec_tasks t where t.campaign_id=k.id),E'\n' order by c.name) from guard.c join rose_exec_campaigns k on k.id=c.campaign, lateral public.rose_exec_publication_status(k.id) s" | sed 's/^/ /'; }
photo(){ su_ "$1" -c "insert into rose_private_images(id,sha256,byte_size,media_type,store,stored_bytes,original_name,source,batch_id,status,created_by,subject) values('$2',encode(sha256('$2'::bytea),'hex'),$3,'image/png','none',0,'synthetic','file',gen_random_uuid(),'$4',gen_random_uuid(),nullif('$5',''))"; }
mark(){ su_ "$1" -c "update rose_private_images set status='$3',subject=nullif('$4','') where id='$2'"; }
P=99999999-9999-4999-8999-999999999999

make "$a"; base "$a" $CORE; own "$a" -f $GATE; own "$a" -f $REL
make "$g" "$a"; su_ "$g" -c 'grant usage,create on schema public to authenticated' # only so that the fixture can make its helpers
su_ "$g" -c "$DATA" >/dev/null 2>&1; su_ "$g" -c "insert into shop_admins(user_id) values('00000000-0000-4000-8000-00000000ad01'),('00000000-0000-4000-8000-00000000ad02') on conflict do nothing"
su_ "$g" -c 'create schema guard; grant all on schema guard to authenticated; grant all on schema rehearsal to authenticated; grant all on schema public to authenticated'
out=$(sql "$g" "create table guard.r as select guard.ref(5000) as known,guard.ref(6000) as other;
 select guard.make(n,(select known from guard.r),n<>'5 IMPORTED') from unnest(array['1 LIVE','2 APPROVED','3 TAKEN DOWN','4 ATTACHED','5 IMPORTED']) n;
 select pg_temp.review(campaign) from guard.c where name in ('1 LIVE','2 APPROVED','3 TAKEN DOWN');
 select pg_temp.publish(campaign) from guard.c where name in ('1 LIVE','3 TAKEN DOWN');
 select public.rose_exec_release_takedown((select id from public.rose_exec_releases r where r.campaign_id=c.campaign and state='live')) from guard.c c where name='3 TAKEN DOWN';") || { echo "FAIL fixture"; echo "$out"; exit 1; }
su_ "$g" -c 'revoke create on schema public from authenticated'
make "$h" "$g"; own "$h" -f $PEOPLE
for d in "$a" "$g" "$h"; do
 n=${d#"${pre}_"}; post=$POST; [ $n = people ] && post=$PEOPLEPOST
 snap "$d" before; s0=$([ $n = empty ] || state "$d"); shape0=$(shape "$d"); v0=$(raw "$d" $post)
 own "$d" -f $I && own "$d" -f $L || { bad "$n: install"; continue; }; snap "$d" installed
 same "$n: installing changes no existing row" "$(diff_ "$d" before installed)" "rose_private_image_settings ADDED x1
storage.buckets ADDED x1"
 v1=$(raw "$d" $post); same "$n: the check after a release knows the two triggers" "$(grep -c '^STOP' <<<"$v0")/$(grep -c '^STOP' <<<"$v1")/$(grep -c '^REVIEW.*Function rose_private_image_' <<<"$v1")" 0/0/30
 for bad_ in 'drop trigger rose_private_image_guard on rose_exec_tasks' 'alter table rose_exec_assets disable trigger rose_private_image_guard' 'drop trigger rose_private_image_guard on rose_exec_assets; create trigger rose_private_image_guard after insert on rose_exec_assets for each row execute function rose_private_image_guard()'; do
  o=$(su_ "$d" -F ' | ' <<<"begin; $bad_; set local role $OWNER; $(cat $post) rollback;" 2>&1); no "$n" "the check stops on: ${bad_%% on *}" "$(grep '^STOP' <<<"$o")" 'Exactly as released: triggers'; done
 [ $n = empty ] && { own "$d" -f $UNL; own "$d" -f $UNI; same "$n: undone" "$(shape "$d")" "$shape0"; continue; }
 same "$n: approvals and the website are the same after installing" "$(state "$d")" "$s0"
 known=$(su_ "$d" -c 'select known from guard.r'); other=$(su_ "$d" -c 'select other from guard.r'); c4=$(val "$d" '4 ATTACHED' campaign); a4=$(val "$d" '4 ATTACHED' art); c5=$(val "$d" '5 IMPORTED' campaign); a5=$(val "$d" '5 IMPORTED' art)
 no "$n" 'a reference that the library does not know passes' "$(as "$d" "select 'ok '||guard.art('$c5','$known')")" ok
 photo "$d" $P 5000 pending child
 imp="select guard.art('$c5','$known')"; put="select guard.attach('$c5','$a5','Synthetic second look at this')"
 for m in pending/child accepted/child pending/other_people accepted/unsure pending/ rejected/amanda_alone deleting/ uploading/ uploading/amanda_alone; do mark "$d" $P ${m%/*} "${m#*/}"
  snap "$d" m1; r="$(as "$d" "$imp")|$(as "$d" "$put")|$(as "$d" "insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,reference_id,source_note) select 'direct','campaign_image','$c5',now(),'$known','Synthetic direct table write'")"
  if [ $n = people ]; then r="$r|$(as "$d" "select public.rose_exec_import_artwork(guard.file('campaigns/$c5/'||gen_random_uuid()||'.png',68),'$c5','$known','Synthetic artwork provenance','photo','amanda')")"; fi
  snap "$d" m2; same "$n: $m refuses import, attaching and a direct write, and leaves nothing" "$(grep -o "$NO" <<<"$r" | wc -l)$(diff_ "$d" m1 m2)" $([ $n = people ] && echo 4 || echo 3); done
 same "$n: every existing campaign is as before while the photo is marked" "$(state "$d")" "$s0"
 mark "$d" $P accepted child
 no "$n" 'another reference still works' "$(as "$d" "select 'ok '||guard.art('$c5','$other')")" ok
 c1=$(val "$d" '1 LIVE' campaign); no "$n" 'attaching the live artwork again is refused' "$(as "$d" "select guard.attach('$c1','$(val "$d" '1 LIVE' art)','Synthetic second look at this')")" "$NO"; same "$n: and it stays live" "$(state "$d")" "$s0"
 worker "$d" >/dev/null; worker "$d" >/dev/null; same "$n: the worker leaves them alone" "$(state "$d")" "$s0"
 # Live down and up again, the approved one published for the first time, the one taken down earlier published again.
 o=$(PGOPTIONS="$PGOPTIONS -c request.jwt.claim.sub=00000000-0000-4000-8000-00000000ad01" su_ "$d" 2>&1 <<S
set session authorization authenticator; set role authenticated;
\\i tests/db/library-guard.sql
select 'down '||(public.rose_exec_release_takedown((select id from public.rose_exec_releases where campaign_id='$c1' and state='live'))->>'state');
select name||' '||(pg_temp.publish(campaign)->>'state') from guard.c where name in ('1 LIVE','2 APPROVED','3 TAKEN DOWN') order by name;
select 'shown '||count(*) from guard.c where name in ('1 LIVE','2 APPROVED','3 TAKEN DOWN') and pg_temp.shown_(campaign);
S
)
 same "$n: take down, publish and publish again work with the photo marked as a child" "$o" "down down
1 LIVE live
2 APPROVED live
3 TAKEN DOWN live
shown 3"
 no "$n" 'campaign 4, attached before, can still be reviewed' "$(as "$d" "select public.rose_exec_review_campaign('$c4',public.rose_exec_publication_status('$c4')->>'fingerprint','approved','{\"product_accuracy\":true,\"authorized_likeness\":true,\"image_type\":true,\"claims_and_disclosure\":true,\"affiliate_attribution\":true}','Synthetic combined review evidence only')->>'ready'")" true
 if [ $n = people ]; then
  seen="(select jsonb_build_object('note',source_note,'image_type',image_type,'people',people,'reference',reference_id) from public.rose_exec_assets where id='$a5')"
  no "$n" 'a correction that keeps the reference works' "$(as "$d" "select public.rose_exec_correct_artwork('$a5',$seen,'{\"note\":\"Synthetic corrected provenance\"}')->>'changed'")" true
  no "$n" 'a correction to another reference works' "$(as "$d" "select public.rose_exec_correct_artwork('$a5',$seen,'{\"reference\":\"$other\"}')->>'changed'")" true
  no "$n" 'a correction to the marked one is refused' "$(as "$d" "select public.rose_exec_correct_artwork('$a5',$seen,'{\"reference\":\"$known\"}')")" "$NO"
  as "$d" "select public.rose_exec_correct_artwork('$a5',$seen,'{\"people\":\"none\"}')" >/dev/null
  no "$n" 'artwork without a person is not affected' "$(as "$d" "select guard.attach('$c5','$a5','Synthetic third look at this')::text||'ok'")" ok
  no "$n" 'and cannot become a picture of Amanda with it' "$(as "$d" "select public.rose_exec_correct_artwork('$a5',$seen,'{\"people\":\"amanda\",\"reference\":\"$known\"}')")" "$NO"
  mark "$d" $P accepted amanda_alone; no "$n" 'Amanda alone may be linked' "$(as "$d" "select public.rose_exec_correct_artwork('$a5',$seen,'{\"people\":\"amanda\",\"reference\":\"$known\"}')->>'changed'")" true
 fi
 mark "$d" $P accepted amanda_alone; no "$n" 'Amanda alone passes' "$(as "$d" "select 'ok '||guard.art('$c5','$known')")$(as "$d" "$put")" ok
 # Listed in the library: only the photo it is listed under counts, not another one of the same size.
 mark "$d" $P accepted child; createdb -T "$d" "$x"; dbs+=("$x"); as "$x" "select public.rose_private_image_reference_link('$P','$known')" >/dev/null
 su_ "$x" -c "update rose_private_images set byte_size=5001"; no "$n" 'a reference listed under a photo of a child is refused' "$(as "$x" "$imp")" "$NO"
 mark "$x" $P accepted amanda_alone; photo "$x" 88888888-8888-4888-8888-888888888888 5000 accepted child; no "$n" 'listed under Amanda alone it passes' "$(as "$x" "select 'ok '||guard.art('$c5','$known')")" ok
 dropdb --force "$x"
 # At the same moment, in both orders. The second waits for the first and sees what it saved.
 tag="select public.rose_private_image_tag(array['$P'::uuid],'{\"subject\":\"child\"}')"; gone="select public.rose_private_image_delete(array['$P'::uuid],false)"
 # The photo keeps a preview here, so its deletion stays unfinished until that file is gone.
 su_ "$d" -c "update rose_private_images set store='external',stored_bytes=500 where id='$P'; insert into storage.objects(bucket_id,name,metadata) select 'rose-private-originals',object_path,'{\"size\":500,\"mimetype\":\"image/jpeg\"}' from rose_private_images where id='$P'"
 for w in "import/$imp" "attach/${put/second/fourth}"; do for t in "mark/$tag" "delete/$gone"; do
  createdb -T "$d" "$x"; mark "$x" $P accepted amanda_alone
  (as "$x" "${t#*/}" 1 >"$tmp/r1") & sleep .4; r=$(as "$x" "${w#*/}"); wait; no "$n" "${t%%/*} first, ${w%%/*} at the same moment: refused" "$r" "$NO"
  dropdb --force "$x"; createdb -T "$d" "$x"; mark "$x" $P accepted amanda_alone
  (as "$x" "${w#*/}" 1 >"$tmp/r1") & sleep .4; t0=$(date +%s%N); r=$(as "$x" "${t#*/}"); ms=$((($(date +%s%N)-t0)/1000000)); wait
  if [ $ms -gt 300 ] && ! grep -q ERROR "$tmp/r1" && ! grep -q ERROR <<<"$r"; then ok "$n: ${w%%/*} first, ${t%%/*} waits and is saved"; else bad "$n: ${w%%/*} first, then ${t%%/*}" "$ms ms $r $(cat "$tmp/r1")"; fi
  no "$n" "and from then on ${w%%/*} is refused" "$(as "$x" "$([ "${w%%/*}" = import ] && echo "$imp" || echo "${put/second/fifth}")")" "$NO"
  dropdb --force "$x"; done; done
 # Undo and install again.
 mark "$d" $P accepted child; s1=$(state "$d"); snap "$d" u1; own "$d" -f $UNL || bad "$n: undo"; snap "$d" u2
 same "$n: undoing changes no campaign" "$(diff_ "$d" u1 u2 | grep -v rose_private_)$(state "$d")" "$s1"; no "$n" 'then the reference may be used again' "$(as "$d" "select 'ok '||guard.art('$c5','$known')")" ok
 own "$d" -f $L; no "$n" 'and is refused after installing again, because it is unmarked' "$(as "$d" "$imp")" "$NO"
done
# The artwork update applied after the library.
b=${pre}_late; make "$b" "$a"; own "$b" -f $I; own "$b" -f $L; own "$b" -f $PEOPLE; same 'the artwork update after the library' "$(raw "$b" $PEOPLEPOST | grep -c '^STOP')" 0
finish
