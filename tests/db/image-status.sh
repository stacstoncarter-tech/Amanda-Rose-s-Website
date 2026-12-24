#!/usr/bin/env bash
# image_generation_status.sql must say STOP for every way the queue's eight tables can be opened, unprotected or
# loosened, and PASS again afterwards. Local PostgreSQL with the STUB only.
# After an intended change to the tables: bash tests/db/image-status.sh --rebuild writes the checksums again.
source "$(dirname "${BASH_SOURCE[0]}")/rehearsal-lib.sh"; Q=database/image_generation_queue.sql; F=database/image_generation_status.sql; d=${pre}_is; make "$d"
base "$d" $CORE; editor "$d" $GATE; editor "$d" $REL; editor "$d" $PEOPLE >/dev/null; editor "$d" $Q
if [ "${1:-}" = --rebuild ]; then
 for t in $(sed -nE "s/^  \('(rose_image_[a-z_]+)','.*/\1/p" $F); do sum=$(own "$d" -c "$(sed '/^rows(n,item/,$d' $F | sed '$s/,$//') select now from found where tbl='$t'"); [ ${#sum} = 32 ] || { echo "no checksum for $t"; exit 1; }; sed -i -E "s/^(  \('$t',')[^']*/\1$sum/" $F; done
 git diff --stat $F; exit; fi
su_ "$d" -c "insert into rose_image_workers(user_id,label) values('00000000-0000-4000-8000-0000000000e1','Image worker')"
status(){ own "$d" -F ' | ' <<<"begin; ${1:-select}; $(cat $F) rollback;" 2>&1; }
same 'a correct installation passes' "$(status | head -1 | cut -d' ' -f1)" PASS
same 'it changes nothing and is one read-only statement' "$(sed 's/--.*//' $F | grep -c ';[[:space:]]*$')/$(PGOPTIONS="$PGOPTIONS -c default_transaction_read_only=on" own "$d" -F ' | ' -f $F | head -1 | cut -d' ' -f1)" 1/PASS
# Row that must report it, change, name. The change is made as the superuser and always undone.
see(){ local out; out=$(su_ "$d" -F ' | ' <<<"begin; $2; $(cat $F) rollback;" 2>&1); if grep -q '^STOP | OVERALL' <<<"$out" && grep -qF "STOP | $1 |" <<<"$out"; then ok "STOP: $3"; else bad "STOP: $3" "$(grep -E 'STOP|LOOK|ERROR' <<<"$out")"; fi; }
R='Only administrators can read them, nobody can write'; S='Row security and its rules'; T='History protection and triggers'; C='Columns, limits and constraints'; n=0
for t in $(sed -nE "s/^  \('(rose_image_[a-z_]+)','.*/\1/p" $F); do n=$((n+1)); col=$(su_ "$d" -c "select attname from pg_attribute where attrelid='$t'::regclass and attnum=1")
 for p in insert update delete truncate references trigger; do see "$R" "grant $p on $t to authenticated" "$t: signed-in people may $p"; done
 see "$R" "grant select on $t to anon" "$t: visitors may read"; see "$R" "grant select on $t to public" "$t: everyone may read"; see "$R" "grant select on $t to service_role" "$t: service_role may read"
 see "$R" "grant update($col) on $t to authenticated" "$t: one column can be written"; see "$R" "grant select on $t to authenticated with grant option" "$t: the right can be passed on"
 see "$R" "revoke select on $t from authenticated" "$t: administrators cannot read it"; see "$R" "alter table $t owner to rose_test_storage" "$t: another owner"; see "$R" "create view leak as select * from $t" "$t: a view shows it"
 see "$S" "alter table $t disable row level security" "$t: row security off"; see "$S" "alter table $t force row level security" "$t: row security for the owner too"
 see "$S" "create policy z on $t for select to anon using(true)" "$t: a rule for visitors"; see "$S" "create policy z on $t for all to authenticated using(true) with check(true)" "$t: a rule for writing"
 see "$S" "alter policy rose_image_admin_read on $t using(true)" "$t: the rule without its administrator test"; see "$S" "alter policy rose_image_admin_read on $t to public" "$t: the rule for everyone"; see "$S" "drop policy rose_image_admin_read on $t" "$t: no rule"
 see "$T" "create function noop() returns trigger language plpgsql as 'begin return new; end'; create trigger z before insert on $t for each row execute function noop()" "$t: another trigger"
 see "$T" "create rule z as on insert to $t do instead nothing" "$t: a rewrite rule"
 see "$C" "alter table $t add extra text" "$t: another column"
 while IFS= read -r c; do see "$C" "alter table $t drop constraint \"$c\" cascade" "$t: without $c"; done < <(su_ "$d" -c "select conname from pg_constraint where conrelid='$t'::regclass and contype<>'n' order by 1"); done
same 'every queue table was tried' "$n/$(su_ "$d" -c "select count(*) from pg_class where relkind='r' and relnamespace='public'::regnamespace and relname like 'rose\_image\_%'")" 8/8
for x in 'disable trigger rose_image_audit_fixed' 'disable trigger user' 'enable replica trigger rose_image_audit_fixed'; do see "$T" "alter table rose_image_audit $x" "history: $x"; done
see "$T" 'drop trigger rose_image_audit_fixed on rose_image_audit' 'history: trigger dropped'
see "$T" 'drop trigger rose_image_audit_fixed on rose_image_audit; create trigger rose_image_audit_fixed before delete on rose_image_audit for each statement execute function rose_image_audit_guard()' 'history: only deleting is stopped'
see "$T" 'alter table rose_image_jobs disable trigger all' 'links to other tables are not enforced'
see "$R" 'grant usage on sequence rose_image_audit_id_seq to authenticated' 'the history counter can be used'
see "$C" 'alter table rose_image_limits drop constraint rose_image_limits_daily_neurons_check, add constraint rose_image_limits_daily_neurons_check check(daily_neurons between 0 and 100000)' 'budget check raised'
see 'Daily limit' 'alter table rose_image_limits drop constraint rose_image_limits_daily_neurons_check; update rose_image_limits set daily_neurons=99999' 'budget check removed and 99,999 a day'
see "$C" 'alter table rose_image_engines alter automatic set default true' 'engines automatic by default'
see "$C" 'drop index rose_image_jobs_open_idx' 'two requests for one campaign at once'
see 'Never above the free allowance' "insert into rose_image_usage values('cloudflare',current_date,50,5500)" 'too much was counted'
see 'Likeness photos stay here' "update rose_image_limits set likeness_transfer=true,likeness_transfer_note='Synthetic note for this test only'" 'likeness transfer on'
see 'Worker account' "insert into shop_admins(user_id) values('00000000-0000-4000-8000-0000000000e1') on conflict do nothing" 'the worker is an administrator'
see 'Test pattern engine' "update rose_image_engines set enabled=true where kind='test'" 'the test engine is on'
same 'nothing was left behind' "$(status | head -1 | cut -d' ' -f1)" PASS
finish
