#!/usr/bin/env bash
# What is left behind when applying or reversing the publication files goes wrong: an error or a lost
# connection after every single statement, statements run one by one outside a transaction, files in the
# wrong order, two people applying at once, and a retry after each.
# PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/rehearsal-failures.sh
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"
split(){ python3 - "$1" "$2" <<'PY'
import re,sys
src=open(sys.argv[1]).read(); out=[]; cur=''; i=0; tag=None
while i<len(src):
    if tag:
        j=src.index(tag,i); cur+=src[i:j+len(tag)]; i=j+len(tag); tag=None; continue
    if src.startswith('--',i): j=src.find('\n',i); j=len(src) if j<0 else j; i=j; continue
    if src[i]=="'": j=i+1
    if src[i]=="'":
        while True:
            j=src.index("'",j)
            if src[j:j+2]=="''": j+=2; continue
            break
        cur+=src[i:j+1]; i=j+1; continue
    m=re.match(r'\$[a-z_]*\$',src[i:])
    if m: cur+=m[0]; i+=len(m[0]); tag=m[0]; continue
    cur+=src[i]
    if src[i]==';': out.append(cur.strip()); cur=''
    i+=1
assert not cur.strip(),cur
assert out[0].lower()=='begin;' and out[-1].lower()=='commit;'
for n,s in enumerate(out[1:-1],1): open('%s.%03d'%(sys.argv[2],n),'w').write(s+'\n')
print(len(out)-2)
PY
}
old=${pre}_old; gated=${pre}_gated; new=${pre}_new; ungated=${pre}_ungated
make "$old"; base "$old" $CORE $LEDGER; psql -X -q -U postgres -d "$old" -f tests/db/rehearsal-fixture.sql >/dev/null || exit 1; pause "$old"
make "$gated" "$old"; own "$gated" -f $GATE; make "$new" "$gated"; own "$new" -f $REL; make "$ungated" "$new"; own "$ungated" -f $UNREL
declare -A S; for x in "$old" "$gated" "$new" "$ungated"; do S[$x]=$(shape "$x"); done
# Can a visitor or an ordinary account reach something that this release creates and later closes?
OPEN="select (select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and p.proname<>'rose_public_campaign' and p.proname like 'rose_exec_%' and has_function_privilege('anon',p.oid,'execute'))
 +(select count(*) from pg_class c where c.oid in (to_regclass('public.rose_exec_reviews'),to_regclass('public.rose_exec_releases'),to_regclass('public.rose_exec_worker_failures')) and not c.relrowsecurity and has_table_privilege('anon',c.oid,'select'))"

# file, database before, wanted database after, label, check that must stop on a partial state
try(){ local f=$1 from=$2 to=$3 label=$4 n k g x t; t="$tmp/$(basename "$f")"; n=$(split "$f" "$t"); x=${pre}_x; make "$x" "$from"; g=$(sum_ "$x"); local moved=0 killed=0
 for k in $(seq "$n"); do
  { echo 'begin;'; for j in $(seq "$k"); do cat "$t.$(printf %03d "$j")"; done; } >"$t.part"
  own "$x" -c "$(cat "$t.part") select 1/0; commit;" >/dev/null 2>&1 && moved=$((moved+1))
  own "$x" -c "$(cat "$t.part") select pg_terminate_backend(pg_backend_pid()); commit;" >/dev/null 2>&1 && killed=$((killed+1))
 done
 same "$label: error after each of $n statements, then a lost connection after each, changes nothing" "$moved/$killed/$(shape "$x")/$(sum_ "$x")" "0/0/${S[$from]}/$g"
 editor "$x" "$f" >/dev/null 2>&1; same "$label: the retry then completes" "$(shape "$x")" "${S[$to]}"; drop "$x"
}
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
S[back]=''; b=${pre}_back; make "$b" "$ungated"; own "$b" -f $UNGATE; S[$b]=$(shape "$b"); try $UNGATE "$ungated" "$b" 'gate rollback'
bare $GATE "$old" "$gated" gate; bare $REL "$gated" "$new" release

# Wrong order.
x=${pre}_x; make "$x" "$old"; editor "$x" $REL >/dev/null 2>"$tmp/err"; same 'release without the gate is refused and changes nothing' "$(grep -c 'Apply executive_publication_gate.sql first' "$tmp/err")/$(shape "$x")" "1/${S[$old]}"
editor "$x" $UNREL >/dev/null 2>&1; same 'release rollback on a database without it changes nothing' "$(shape "$x")" "${S[$old]}"
drop "$x"; make "$x" "$new"; editor "$x" $UNGATE >/dev/null 2>&1
same 'gate rolled back first: both checks stop' "$(overall "$x" $PRE)$(overall "$x" $POST)" STOPSTOP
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

# Another session keeps a table busy for longer than the lock timeout.
make "$x" "$old"; su_ "$x" -c "begin; select 1 from rose_exec_campaigns limit 1; select pg_sleep(8); rollback" >/dev/null & sleep 1
same 'pre-flight says WAIT while another session uses a campaign table' "$(overall "$x" $PRE)" WAIT
t0=$(date +%s%N); editor "$x" $GATE >/dev/null 2>"$tmp/err"; ms=$((($(date +%s%N)-t0)/1000000))
same 'a busy table: the gate gives up after about 3 seconds and changes nothing' "$(grep -c 'lock timeout' "$tmp/err")/$([ $ms -lt 5000 ] && echo quick)/$(shape "$x")" "1/quick/${S[$old]}"; wait
editor "$x" $GATE >/dev/null; same 'and works when tried again' "$(shape "$x")" "${S[$gated]}"
finish
