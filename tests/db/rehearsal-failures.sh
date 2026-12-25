#!/usr/bin/env bash
# What is left behind when applying or reversing the publication files goes wrong: an error or a lost
# connection after every single statement, statements run one by one outside a transaction, files in the
# wrong order, two people applying at once, and a retry after each.
# PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/rehearsal-failures.sh
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"
old=${pre}_old; gated=${pre}_gated; new=${pre}_new; ungated=${pre}_ungated
make "$old"; base "$old" $CORE $LEDGER; confirm "$old"; psql -X -q -U postgres -d "$old" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1; pause "$old"
make "$gated" "$old"; own "$gated" -f $GATE; make "$new" "$gated"; own "$new" -f $REL; make "$ungated" "$new"; own "$ungated" -f $UNREL
for x in "$old" "$gated" "$new" "$ungated"; do S[$x]=$(shape "$x"); done
# Can a visitor or an ordinary account reach something that this release creates and later closes?
OPEN="select (select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and p.proname<>'rose_public_campaign' and p.proname like 'rose_exec_%' and has_function_privilege('anon',p.oid,'execute'))
 +(select count(*) from pg_class c where c.oid in (to_regclass('public.rose_exec_reviews'),to_regclass('public.rose_exec_releases'),to_regclass('public.rose_exec_worker_failures')) and not c.relrowsecurity and has_table_privilege('anon',c.oid,'select'))"

# One statement at a time without begin and commit. After each: is anything open, does the worker still run,
# is it noticed, and does running the whole file afterwards repair it?
bare(){ local f=$1 from=$2 to=$3 label=$4 n k x y t open=0 idle=0 missed=0 wrong=0 first=''; t="$tmp/$(basename "$f")"; n=$(split "$f" "$t"); x=${pre}_x; y=${pre}_y; make "$x" "$from"; resume "$x"
 for k in $(seq "$n"); do
  own "$x" -f "$t.$(printf %03d "$k")" >/dev/null 2>"$tmp/err" || { bad "$label: statement $k failed by itself" "$(cat "$tmp/err")"; break; }
  [ "$(su_ "$x" -c "$OPEN")" = 0 ] || open=$((open+1))
  psql -X -q -At -U postgres -d "$x" -v ON_ERROR_STOP=1 -c 'begin' -c 'select public.rose_exec_tick()' -c 'rollback' >/dev/null 2>"$tmp/err" || { idle=$((idle+1)); first="${first:-$(head -1 "$tmp/err")}"; }
  if [ "$(shape "$x")" != "${S[$from]}" ] && [ "$(shape "$x")" != "${S[$to]}" ]; then [ "$(overall "$x" $POST)" = STOP ] && [ "$(overall "$x" $PRE)" = STOP ] || { missed=$((missed+1)); }
   make "$y" "$x"; editor "$y" "$f" >/dev/null 2>&1; [ "$(shape "$y")" = "${S[$to]}" ] || wrong=$((wrong+1)); drop "$y"; fi
 done
 echo "-- $label, statement by statement: $open of $n partial states leave internal functions or tables open to visitors; the worker fails in $idle${first:+ ($first)}"
 same "$label: every partial state is caught by both checks" "$missed" 0
 same "$label: running the whole file again repairs every partial state" "$wrong" 0
 same "$label: running all statements one by one ends in the same place" "$(shape "$x")" "${S[$to]}"; drop "$x"
}
try $GATE "$old" "$gated" gate; try $REL "$gated" "$new" release; try $UNREL "$new" "$ungated" 'release rollback'
b=${pre}_back; make "$b" "$ungated"; own "$b" -f $UNGATE; S[$b]=$(shape "$b"); try $UNGATE "$ungated" "$b" 'gate rollback'
bare $GATE "$old" "$gated" gate; bare $REL "$gated" "$new" release

# Wrong order.
x=${pre}_x; make "$x" "$old"; editor "$x" $REL >/dev/null 2>"$tmp/err"; same 'release without the gate is refused and changes nothing' "$(grep -c 'Apply executive_publication_gate.sql first' "$tmp/err")/$(shape "$x")" "1/${S[$old]}"
editor "$x" $UNREL >/dev/null 2>&1; same 'release rollback on a database without it changes nothing' "$(shape "$x")" "${S[$old]}"
drop "$x"; make "$x" "$new"; editor "$x" $UNGATE >/dev/null 2>&1
same 'gate rolled back first: both checks stop' "$(overall "$x" $PRE)$(overall "$x" $POST)" STOPSTOP
same 'gate rolled back first: the emergency stop still ends live publications' "$(own "$x" -c "update public.rose_exec_releases set state='down' where state='live'" 2>&1)" ''
editor "$x" $GATE >/dev/null; editor "$x" $REL >/dev/null; same 'gate rolled back first: applying both files again repairs it' "$(shape "$x")" "${S[$new]}"
editor "$x" $GATE >/dev/null; same 'gate reapplied alone: verification names the file to apply' "$(check "$x" $POST | grep -c 'apply executive_publication_release.sql now')" 1
editor "$x" $REL >/dev/null; same 'and the release file repairs it' "$(shape "$x")" "${S[$new]}"; drop "$x"

# Two people press Run at the same moment.
two(){ local f=$1 from=$2 to=$3 label=$4 good=0 one=0 both=0 none=0 a c x=${pre}_x r; for r in 1 2 3 4 5 6; do make "$x" "$from"
  editor "$x" "$f" >/dev/null 2>"$tmp/e1" & a=$!; editor "$x" "$f" >/dev/null 2>"$tmp/e2"; c=$?; wait $a; a=$?
  case "$((a>0))$((c>0))" in 00) both=$((both+1));; 11) none=$((none+1));; *) one=$((one+1));; esac
  cat "$tmp/e1" "$tmp/e2" | grep ERROR >>"$tmp/race"
  if [ "$((a>0))$((c>0))" = 11 ]; then [ "$(shape "$x")" = "${S[$from]}" ]; else [ "$(shape "$x")/$(su_ "$x" -c "select count(*) from rose_exec_events where event='review_gate_reset'")" = "${S[$to]}/3" ]; fi && good=$((good+1)); drop "$x"; done
 same "$label applied twice at once, 6 rounds: always fully old or fully new, notes logged once" "$good" 6; echo "-- $label rounds: both succeeded $both, one refused $one, both refused $none"; }
: >"$tmp/race"; two $GATE "$old" "$gated" gate; two $REL "$gated" "$new" release; sort "$tmp/race" | uniq -c | cut -c1-150 | sed 's/^/-- /'

finish
