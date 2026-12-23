#!/usr/bin/env bash
# Proves that the read-only pre-flight and verification files notice bad states, and rehearses the release
# from each starting state production might have. PR20_SQL=path adds the scheduled guard of PR #20.
# PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/rehearsal-checks.sh
# Every rule, grant, trigger, constraint, index and view is also changed in turn (rehearsal-mutations.sql); no
# change may give PASS. ONLY=regex limits those by label.
# After an intended change to a migration file: bash tests/db/rehearsal-checks.sh --rebuild writes both check
# files again from what the repository's files create. Read the diff before committing it.
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"
old=${pre}_old; new=${pre}_new; x=${pre}_x
make "$old"; base "$old" $CORE $LEDGER
if [ "${1:-}" = --rebuild ]; then # after an intended change to a migration file: writes both check files again
 fns(){ su_ "$old" -c "select format('  (%L,%L,%L)',replace(p.oid::regprocedure::text,'public.',''),md5(regexp_replace(prosrc,'\s','','g')||'|'||prosecdef||'|'||provolatile::text||'|'||coalesce(array_to_string(proconfig,','),'')),
  (select string_agg(case when has_function_privilege(r,p.oid,'execute') then 'y' else 'n' end,'' order by o) from unnest(array['anon','authenticated','service_role']) with ordinality u(r,o))) from pg_proc p where pronamespace='public'::regnamespace and $1 order by proname collate \"C\""; }
 want="proname ~ '^rose_(exec|public)_' and p.oid::regprocedure::text !~ 'rose_public_catalog'"
 inv(){ su_ "$old" -c "$(python3 tests/db/check-files.py "$tmp" inventory) select kind||'|'||key||E'\t'||format('%L,%L,%L',kind,key,val) from inv where grp='rose' or grp='storage' and kind='rule' or kind='table' order by kind collate \"C\",key collate \"C\""; }
 su_ "$old" -c "select md5(regexp_replace(prosrc,'\s','','g')||prosecdef) from pg_proc where oid=to_regprocedure('auth.uid()')" >"$tmp/uid"
 fns "$want" >"$tmp/fn-pre"; fns "proname ~ '^rose_' and not ($want)" >"$tmp/fn-cat"; inv >"$tmp/before" || exit 1
 own "$old" -f $GATE; own "$old" -f $REL; fns "$want" >"$tmp/fn-post"; inv >"$tmp/after"; own "$old" -f $UNREL; own "$old" -f $UNGATE; inv >"$tmp/reverted"
 # Kept after a rollback: allowed before this release only when the history tables exist.
 sed 's/^[^\t]*\t/  (null,/;s/$/)/' "$tmp/before" >"$tmp/exp-pre"; sed 's/^[^\t]*\t/  (null,/;s/$/)/' "$tmp/after" >"$tmp/exp-post"
 grep -vxFf "$tmp/before" "$tmp/reverted" | sed -E "s/^[^\t]*(rose_exec_(reviews|releases))[^\t]*\t/  ('public.\1',/;s/\$/)/" >>"$tmp/exp-pre"
 grep -v "^  (\(null\|'public\)" "$tmp/exp-pre" && { echo 'A rollback leaves something unexpected'; exit 1; }
 python3 tests/db/check-files.py "$tmp" && wc -l $PRE $POST; exit; fi
psql -X -q -U postgres -d "$old" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1
make "$new" "$old"; own "$new" -f $GATE; own "$new" -f $REL; worker "$new" >/dev/null; su_ "$new" -c "insert into cron.job_run_details(jobid,status,start_time) select jobid,'succeeded',now() from cron.job"; pause "$old"
same 'both files are one read-only statement' "$(for f in $PRE $POST; do sed 's/--.*//' $f | grep -c ';[[:space:]]*$'; grep -ciE '^[[:space:]]*(insert|update|delete|create|alter|drop|grant|do|begin|commit)\b' $f; done | paste -sd,)" 1,0,1,0
same 'nothing passes before a person has confirmed the rules this repository does not define' "$(raw "$old" $PRE | head -1 | cut -d' ' -f1)/$(raw "$new" $POST | head -1 | cut -d' ' -f1)/$(raw "$old" $PRE | grep -c '^STOP')" REVIEW/REVIEW/0
confirm "$old"
same 'the same codes serve both files' "$(raw "$new" $POST | grep -oE '^REVIEW .* code [0-9a-f]{12}' | grep -oE '[0-9a-f]{12}$' | sort | paste -sd,)" "$(grep -oE '[0-9a-f]{12}' <<<"$codes" | sort | paste -sd,)"
file $PRE >"$tmp/pre.sql"; file $POST >"$tmp/post.sql"
same 'good states pass' "$(overall "$old" $PRE)$(overall "$new" $POST)" PASSPASS
same 'the answers do not change anything' "$(a=$(sum_ "$new"); overall "$new" $POST >/dev/null; [ "$a" = "$(sum_ "$new")" ] && echo same)" same
# Database, check file, wanted result, row that must report it, change. The change is always undone.
see(){ local db=$1 f=$2 want=$3 row=$4 sql=$5 out; out=$(su_ "$db" -F ' | ' <<<"begin; $sql; set local role ${as:-$OWNER}; $(file "$f") rollback;" 2>&1)
 if grep -qF "$want | $row |" <<<"$out" && grep -q "^$want | OVERALL" <<<"$out"; then ok "$row: $6"; else bad "$row: $6" "$out"; fi; }
p(){ see "$old" $PRE STOP "$@"; }; v(){ see "$new" $POST STOP "$@"; }; both(){ p "$@"; v "$@"; }
r(){ see "$old" $PRE REVIEW "$@"; see "$new" $POST REVIEW "$@"; }
r 'Unexpected columns on shopping_offers' 'alter table shopping_offers add view_count int' 'an extra column'
p 'Missing or different columns on shopping_offers' 'alter table shopping_offers drop promo_genre cascade' 'a missing column'
p 'Missing or different columns on shopping_offers' 'drop view rose_offer_catalog cascade; alter table shopping_offers alter publish_at type text using publish_at::text' 'a column with another type'
r 'Products: rules and access' "create function bump() returns trigger language plpgsql as \$\$ begin new.updated_at:=now(); return new; end \$\$; create trigger bump before update on shopping_offers for each row execute function bump()" 'a trigger that changes updated_at'
p 'Exactly as released: triggers' "create function noop() returns trigger language plpgsql as \$\$ begin return new; end \$\$; create trigger other before update on rose_exec_tasks for each row execute function noop()" 'an unknown trigger'
p 'Missing functions' 'drop function rose_exec_attach_asset(uuid,uuid,text)' 'a missing function'
p 'Functions match this repository' "create or replace function rose_exec_assert_admin() returns void language plpgsql as 'begin end'" 'a changed function'
p 'Release not applied yet' "create function rose_exec_enqueue(p text) returns uuid language sql as 'select null::uuid'" 'a second function with a known name'
p 'Tables and columns this needs' 'alter table rose_exec_campaigns rename product to snapshot' 'a renamed campaign column'
p 'Tables and columns this needs' 'drop table rose_exec_assets cascade' 'a missing table'
p 'Tables and columns this needs' 'drop schema storage cascade' 'no storage at all'
p 'Worker schedule' "update cron.job set username='authenticated'" 'the job belongs to another role'
p 'Worker schedule' 'insert into cron.job(schedule,command) select schedule,command from cron.job' 'two jobs'
p 'Worker schedule' 'update cron.job set active=false' 'an inactive job'
p 'Worker schedule' 'drop schema cron cascade' 'no pg_cron'
su_ "$old" -c "do \$\$ begin if not exists(select 1 from pg_roles where rolname='rose_test_plain') then create role rose_test_plain; end if; end \$\$"; as=rose_test_plain
p 'Account running this' "grant usage on schema cron to rose_test_plain; grant $OWNER to rose_test_plain" 'an account that does not bypass row security'
as=$OWNER
p 'Ownership of tables and functions' "create role rose_test_other; alter table rose_exec_tasks owner to rose_test_other; grant all on rose_exec_tasks to $OWNER" 'a table owned by another role'
p 'Storage privileges' "alter table storage.objects owner to $PGUSER; revoke update on storage.objects from $OWNER,rose_test_storage,public; $([ "$OWNER" = postgres ] || echo 'select 1')" 'no right to lock stored files'
p 'No unsafe rule on products, administrators or stored files' 'create policy wide on storage.objects for update to authenticated using(true)' 'a policy for every bucket'
p 'No unsafe rule on products, administrators or stored files' "create policy wide on storage.objects for insert to public with check(bucket_id='banners' or auth.uid() is not null)" 'a policy with a way around the bucket'
p 'Private artwork bucket is private' "update storage.buckets set public=true where id='rose-executive-assets'" 'a public private bucket'
p 'Public campaign bucket' "insert into storage.buckets(id,name,public) values('rose-campaign-public','rose-campaign-public',true)" 'the bucket exists with other limits'
p 'Bulk image intake is not installed' 'create table rose_image_intake(id int)' 'the excluded intake table'
p 'No unsafe rule on products, administrators or stored files' "$(cat database/temporary_open_manager.sql)" 'the temporary open manager'
p 'Exactly as released: tables and row security' 'alter table shopping_offers disable row level security' 'row security off'
p 'Administrators' 'delete from shop_admins' 'no administrator'
p 'Distribution not already marked done' "update rose_exec_tasks set status='done' where kind='distribution'" 'old distribution results'
p 'Exactly as released: columns and constraints' 'create table rose_exec_reviews(id int)' 'an older table with a name this needs'
p 'Exactly as released: tables and row security' "$(sed -n '/^create table if not exists public.rose_exec_reviews/,/^);/p' $GATE)" 'the first table of a piecewise run, open to visitors'
p 'Exactly as released: columns and constraints' 'alter table rose_exec_campaigns add gate_checked_at timestamptz' 'the column of a piecewise run'
p 'Roles' "alter role authenticator rename to rose_test_gone" 'the API login role is missing'
taken="alter table storage.objects owner to $PGUSER; grant select,update on storage.objects to $OWNER"
[ "$OWNER" = postgres ] && p 'May create storage policies' "$taken; drop policy rose_exec_storage_read on storage.objects" 'no ownership and no earlier policy'
sed "s/current_setting('server_version_num')::int/150006/" $PRE >"$tmp/v15"; same 'PostgreSQL version: 15 is stopped as untested' "$(overall "$old" "$tmp/v15")/$(check "$old" "$tmp/v15" | grep -c '^STOP | PostgreSQL version')" STOP/1
su_ "$old" -c "begin; lock rose_exec_tasks in access share mode; select pg_sleep(2); rollback" >/dev/null & sleep .5
same 'Tables are not in use: another session makes it WAIT' "$(check "$old" $PRE | grep -c '^WAIT | Tables are not in use')/$(overall "$old" $PRE)" 1/WAIT; wait

v 'All functions installed' 'drop function rose_public_campaign(uuid)' 'a missing function'
v 'Functions are the released versions' "$(sed '/^begin;/d;/^commit;/d' $UNGATE | sed -n '/function public.rose_exec_tick/,/^end \$\$;/p')" 'the old worker put back'
v 'Who may call each function' "$(sed '1,/^-- No anonymous or public execution/d;/^commit;/d' database/executive_agent.sql)" 'executive_agent.sql applied again reopens grants'
v 'Who may call each function' 'grant execute on function rose_exec_publication_state(uuid) to anon' 'visitors can call an internal function'
v 'No unknown functions' "create function rose_exec_extra() returns int language sql as 'select 1'" 'an extra function'
v 'Function owner' 'alter function rose_public_campaign(uuid) owner to rose_test_storage' 'an owner under row security'
v 'Exactly as released: triggers' 'alter table rose_exec_tasks disable trigger rose_exec_guard_task' 'a disabled guard'
v 'Exactly as released: indexes' 'drop index rose_exec_releases_live_idx' 'a missing index'
v 'Exactly as released: tables and row security' 'alter table rose_exec_releases disable row level security' 'row security off'
v 'Exactly as released: who may use campaign tables' 'grant update on rose_exec_reviews to authenticated' 'editable reviews'
v 'Exactly as released: rules on campaign tables and campaign files' 'drop policy rose_campaign_public_insert on storage.objects' 'a missing policy'
v 'No unsafe rule on products, administrators or stored files' "create policy more on storage.objects for update to authenticated using(bucket_id='rose-campaign-public')" 'published files can be overwritten'
v 'Public campaign bucket' "update storage.buckets set public=false where id='rose-campaign-public'" 'a closed bucket'
v 'No unsafe rule on products, administrators or stored files' 'create policy wide on storage.objects for select to anon using(true)' 'every file can be listed'
v 'Private artwork bucket is private' "update storage.buckets set public=true where id='rose-executive-assets'" 'a public private bucket'
v 'Worker schedule' 'delete from cron.job' 'no schedule'
v 'Last scheduled run succeeded' "insert into cron.job_run_details(jobid,status,return_message,start_time) select jobid,'failed','ERROR: synthetic',now()+interval '1 second' from cron.job" 'a failed run'
v 'Products the worker could not process' "insert into rose_exec_worker_failures(product_id,step,error) values(gen_random_uuid(),'process','synthetic')" 'a product failure'
unguard='alter table rose_exec_campaigns disable trigger rose_exec_guard_campaign; alter table rose_exec_tasks disable trigger rose_exec_guard_task'
v 'Distribution only done while live' "$unguard; update rose_exec_tasks set status='done' where kind='distribution'" 'a false distribution result'

# Access rules: the states that an earlier version of these files let through, then more of the same kind.
U='No unsafe rule on products, administrators or stored files'; R='Exactly as released: rules on campaign tables and campaign files'
both "$U" "create policy x on storage.objects for select to anon using(bucket_id='rose-executive-assets')" 'visitors can read private artwork'
both "$R" "alter policy rose_exec_storage_read on storage.objects using(bucket_id='rose-executive-assets')" 'private artwork read rule without its administrator test'
both "$U" 'create policy x on shop_admins for insert to authenticated with check(user_id=auth.uid())' 'people can make themselves administrators'
both "$U" 'create policy x on shopping_offers for update to authenticated using(auth.uid() is not null) with check(auth.uid() is not null)' 'any signed-in user can edit products'
both "$R" 'create policy x on rose_exec_campaigns for select to anon using(true); grant select on rose_exec_campaigns to anon' 'visitors can read campaigns'
both "$R" 'create policy x on rose_exec_campaigns for update to authenticated using(auth.uid() is not null)' 'any signed-in user can edit campaigns'
drafts=$(su_ "$old" -c "select 'create or replace view rose_public_catalog with (security_invoker=true) as '||replace(pg_get_viewdef('rose_public_catalog'::regclass),'(status = ''published''::text)','true')")
both 'Exactly as released: the public product view' "$drafts" 'the public product view shows drafts'
both 'Exactly as released: columns and constraints' 'alter table rose_exec_campaigns drop constraint rose_exec_campaigns_status_check' 'campaigns accept any status'
both 'Exactly as released: columns and constraints' 'alter table rose_exec_tasks drop constraint rose_exec_tasks_campaign_id_kind_key' 'a campaign can have the same task twice'
both 'Exactly as released: tables and row security' 'alter table rose_exec_assets disable row level security' 'row security off on private artwork records'
both 'Exactly as released: tables and row security' 'alter table shop_admins disable row level security' 'row security off on the administrator list'
v "$R" "alter policy rose_campaign_public_insert on storage.objects with check(bucket_id='rose-campaign-public')" 'public upload rule reduced to the bucket'
v "$R" "alter policy rose_campaign_public_delete on storage.objects using(bucket_id='rose-campaign-public' and exists(select 1 from shop_admins a where a.user_id=(select auth.uid())))" 'public delete rule without its in-use test'
v "$R" 'create policy x on rose_exec_reviews for select to authenticated using(true)' 'any signed-in user can read reviews'
v "$R" 'alter policy rose_exec_release_admin_read on rose_exec_releases using(auth.uid() is not null)' 'any signed-in user can read releases'
v 'Exactly as released: triggers' 'drop trigger rose_exec_guard_campaign on rose_exec_campaigns; create trigger rose_exec_guard_campaign before insert on rose_exec_campaigns for each row execute function rose_exec_guard_campaign()' 'a guard for new rows only'
v 'Exactly as released: triggers' "create function noop() returns trigger language plpgsql as \$\$ begin return new; end \$\$; drop trigger rose_exec_release_guard on rose_exec_releases; create trigger rose_exec_release_guard before insert or update on rose_exec_releases for each row execute function noop()" 'a guard that does nothing'
v 'Exactly as released: who may use campaign tables' 'grant update(state) on rose_exec_releases to authenticated; create policy x on rose_exec_releases for update to authenticated using(true)' 'one editable column of releases'
v 'Exactly as released: indexes' "drop index rose_exec_releases_live_product_idx; create index rose_exec_releases_live_product_idx on rose_exec_releases(product_id) where state='live'" 'two live publications of one product'
both 'Exactly as released: the public product view' 'drop view rose_public_catalog' 'the public product view is missing'
both 'Exactly as released: the public product view' 'alter view rose_public_catalog set (security_invoker=false)' 'the public product view ignores row security'
both 'Exactly as released: who may use campaign tables' 'grant select on rose_exec_campaigns to public' 'a right given to everyone'
both 'Website roles' 'grant service_role to authenticated' 'signed-in users inherit a stronger role'
both 'Exactly as released: columns and constraints' 'alter table rose_exec_tasks disable trigger all' 'foreign keys not enforced'
both "$U" "create policy x on storage.objects for select to anon using(bucket_id<>'banners')" 'a file rule for every other bucket'
both "$U" "create policy x on storage.objects for insert to authenticated with check(bucket_id like 'rose%')" 'a file rule by pattern'
both "$U" "create policy x on storage.objects for select to anon using(bucket_id='banners' or name like 'a%')" 'a file rule with an alternative'
both "$U" "create policy x on storage.objects for update to authenticated using(bucket_id='banners') with check(true)" 'files can be moved into another bucket'
both "$U" "create policy x on storage.objects for select to anon using((bucket_id='banners' and name='a') or (name='b' and bucket_id='banners2'))" 'alternatives that begin and end with a bucket'
both "$U" "create policy x on storage.objects for select to anon using(bucket_id=any(array['banners','rose-executive-assets']))" 'our private bucket in a list'
both "$U" "create policy x on storage.buckets for update to authenticated using(true)" 'anyone signed in can change buckets'
r 'Sign-in function auth.uid()' "create or replace function auth.uid() returns uuid language sql stable as 'select ''00000000-0000-4000-8000-00000000ad01''::uuid'" 'everyone is the same administrator'
r 'Other ways to these tables' 'create view leak as select * from rose_exec_campaigns' 'another view over campaigns'
r 'Other ways to these tables' "create function leak() returns setof shop_admins language sql security definer as 'select * from public.shop_admins'" 'another function over administrators'
r 'Shop functions' "create or replace function rose_catalog_slug(p_text text) returns text language sql immutable as 'select p_text'" 'a changed shop function' 
r 'Products: rules and access' "create policy x on shopping_offers for select to authenticated using(category='fashion')" 'a product rule nobody has read'
r 'Administrator list: rules and access' 'grant select(user_id) on shop_admins to public' 'a new right on the administrator list'
r 'Stored files: settings made by Supabase' "create policy x on storage.buckets for select to anon using(true)" 'the names of all buckets can be listed'
# A rule that is provably for other buckets does not stop the release, but its text is shown.
for f in "$old $PRE" "$new $POST"; do set -- $f; for q in "for select to anon using(bucket_id='banners')" "for all to authenticated using(bucket_id='banners' and auth.uid() is not null) with check(bucket_id='banners' and name like 'x%')" "for insert to authenticated with check(auth.uid() is not null and bucket_id in ('banners','logos'))"; do
 out=$(su_ "$1" -F ' | ' <<<"begin; create policy other on storage.objects $q; set local role $OWNER; $(file "$2") rollback;" 2>&1)
 if grep -q '^PASS | OVERALL' <<<"$out" && grep -q '^NOTE | File rules for other buckets only | storage.objects: other is ".*banners' <<<"$out"; then ok "$2 shows and allows: $q"; else bad "$2 shows and allows: $q" "$out"; fi; done; done

# Each rule, grant, trigger, constraint, index, view and function changed in turn. Nothing may pass.
mutate(){ local db=$1 f=$2 n; psql -X -q -At -d "$db" -v only="${ONLY:-}" -f tests/db/rehearsal-mutations.sql >"$tmp/m.$db" || { bad "$f: mutations could not be listed"; return; }
 { echo '\set ON_ERROR_STOP off'; while IFS=$'\t' read -r label sql; do printf '\\echo @@ %s\nbegin;\n%s\nset local role %s;\n\\i %s\nrollback;\n' "$label" "$sql" "$OWNER" "$f"; done <"$tmp/m.$db"; } >"$tmp/run.$db"
 psql -X -q -At -F ' | ' -d "$db" -f "$tmp/run.$db" 2>&1 | awk '/^@@ /{ if (l!="") print r "\t" l; l=substr($0,4); r="ERROR"; next } / \| OVERALL \| /{ r=$1 } /ERROR:/{ e=$0; if (r=="ERROR") l=l " -- " e } END{ print r "\t" l }' >"$tmp/got.$db"
 n=$(wc -l <"$tmp/m.$db"); grep -vE '^(STOP|REVIEW)' "$tmp/got.$db" >"$tmp/miss.$db"
 if [ "$n" -gt 0 ] && [ ! -s "$tmp/miss.$db" ] && [ "$(wc -l <"$tmp/got.$db")" = "$n" ]; then echo "PASS: $3: none of $n changes passes ($(grep -c ^STOP "$tmp/got.$db") stop, $(grep -c ^REVIEW "$tmp/got.$db") review)"; else echo "FAIL: $3: $(wc -l <"$tmp/miss.$db") of $n changes were missed"; head -${SHOW:-40} "$tmp/miss.$db" | cut -c1-260; fi; }
mutate "$old" "$tmp/pre.sql" 'pre-flight' >"$tmp/r1" & mutate "$new" "$tmp/post.sql" 'verification' >"$tmp/r2"; wait
# After a rollback the pre-flight also has to judge the two history tables that stay.
back=${pre}_back; make "$back" "$new"; own "$back" -f $UNREL; own "$back" -f $UNGATE; pause "$back"
same 'a clean state after a rollback passes' "$(overall "$back" $PRE)" PASS
ONLY="${ONLY:-rose_exec_(reviews|releases)}" mutate "$back" "$tmp/pre.sql" 'pre-flight after a rollback, history tables' >"$tmp/r3"
for f in "$tmp"/r[123]; do cat "$f"; if grep -q '^PASS' "$f"; then passes=$((passes+1)); else fails=$((fails+1)); fi; done
[ -z "${ONLY:-}" ] || { finish; exit; }

see "$new" $POST WAIT 'No approval without a valid review' "alter table rose_exec_campaigns disable trigger rose_exec_guard_campaign; update rose_exec_campaigns set status='ready' where status='blocked'; alter table rose_exec_campaigns enable trigger rose_exec_guard_campaign" 'a false ready label the worker still has to correct'
see "$new" $POST WAIT 'Worker is running again' 'update rose_exec_settings set paused=true' 'still paused'
see "$new" $POST WAIT 'Worker has run recently' "update rose_exec_settings set last_tick=now()-interval '20 minutes'" 'a worker that stopped'
same 'the changes above were all undone' "$(overall "$old" $PRE)$(overall "$new" $POST)" PASSPASS

# Starting states: files applied earlier, in order. Each: pre-flight, apply, verify, reverse.
start(){ local label=$1 want=$2 before; shift 2; make "$x"; base "$x" "$@"; pause "$x" 2>/dev/null; before=$(shape "$x")
 local first; first=$(overall "$x" $PRE); [ "$first" = PASS ] || check "$x" $PRE | grep '^STOP | ' | grep -v OVERALL | cut -c1-170 | sed 's/^/-- /'
 editor "$x" $GATE >/dev/null 2>"$tmp/err" && editor "$x" $REL >/dev/null 2>>"$tmp/err"; local applied=$?
 if [ $applied = 0 ]; then resume "$x"; worker "$x" >"$tmp/run" 2>&1; su_ "$x" -c "insert into cron.job_run_details(jobid,status,start_time) select jobid,'succeeded',now() from cron.job"
  local after; after=$(overall "$x" $POST); editor "$x" $UNREL >/dev/null; editor "$x" $UNGATE >/dev/null; su_ "$x" -c 'drop table rose_exec_releases,rose_exec_reviews'
  same "start: $label" "$first/applied/$after/$([ "$(shape "$x")" = "$before" ] && echo restored)" "$want"
 else same "start: $label" "$first/refused/$([ "$(shape "$x")" = "$before" ] && echo unchanged)" "$want"; echo "-- $(grep -m1 ERROR "$tmp/err" | sed 's/.*ERROR: //')"; fi; drop "$x"; }
start 'documented files, no coordination ledger, empty campaigns' PASS/applied/PASS/restored $CORE
start 'with the coordination ledger, checkpoint and scoped claim' PASS/applied/PASS/restored $CORE $LEDGER
start 'open manager applied and later restored' PASS/applied/PASS/restored $CORE temporary_open_manager restore_shop_manager_auth
start 'without stored search columns' STOP/applied/STOP/restored ${CORE/catalog_stored_search /}
start 'without mobile capture' STOP/applied/STOP/restored ${CORE/ executive_agent_mobile_capture/}
start 'without private artwork' STOP/refused/unchanged ${CORE/ executive_agent_assets/}
start 'without the scalable catalog' STOP/applied/STOP/restored admin_catalog executive_agent executive_agent_assets
if [ -n "${PR20_SQL:-}" ]; then start 'with the PR #20 scheduled guard' PASS/applied/PASS/restored $CORE $LEDGER "$(realpath "$PR20_SQL")"
 make "$x"; base "$x" $CORE $LEDGER; own "$x" -f $GATE; own "$x" -f $REL; own "$x" -f "$PR20_SQL"; worker "$x" >/dev/null
 same 'PR #20 applied after this release changes nothing here' "$(check "$x" $POST | grep -c '^STOP')" 0; drop "$x"
else echo 'SKIPPED: PR20_SQL not given'; fi
dropuser --if-exists rose_test_plain 2>/dev/null
finish
