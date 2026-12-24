# Shared helpers for the migration rehearsal scripts. Source it from a script in tests/db.
# Local only. Uses the Supabase STUB with synthetic rows; nothing here can reach a hosted project.
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
case "${PGHOST:-127.0.0.1}" in 127.0.0.1|localhost|/*) ;; *) echo 'Refusing a non-local database host' >&2; exit 2;; esac
unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGDATABASE; export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGOPTIONS='-c client_min_messages=warning'
GATE=database/executive_publication_gate.sql; REL=database/executive_publication_release.sql
UNGATE=database/executive_publication_gate_rollback.sql; UNREL=database/executive_publication_release_rollback.sql
PRE=database/executive_publication_preflight.sql; POST=database/executive_publication_verify.sql
PEOPLE=database/executive_artwork_people.sql; UNPEOPLE=database/executive_artwork_people_rollback.sql
PEOPLEPRE=database/executive_artwork_people_preflight.sql; PEOPLEPOST=database/executive_artwork_people_verify.sql
pre="rose_exec_test_$$"; dbs=(); fails=0; passes=0; tmp=$(mktemp -d)
cleanup(){ wait; for d in "${dbs[@]}"; do dropdb --if-exists --force "$d"; done; rm -rf "$tmp"; }
trap cleanup EXIT
# When "postgres" is not the superuser the files run as "postgres" itself, as on a hosted project.
# Otherwise they run as a non-superuser stand-in, which must also claim to be an administrator: the new guards
# trust only the names postgres and supabase_admin, so the gate file refuses to clear rows for any other owner.
if [ "$(psql -X -At -d template1 -c "select count(*) from pg_roles where rolname='postgres' and not rolsuper")" = 1 ]; then OWNER=postgres; else OWNER=rose_test_owner; fi
make(){ dbs+=("$1"); if [ -n "${2:-}" ]; then createdb -T "$2" "$1" && su_ "$1" -c 'update cron.job set database=current_database()'; else createdb "$1"; fi; }
drop(){ dropdb --if-exists --force "$1"; }
su_(){ local d="$1"; shift; psql -X -q -At -v ON_ERROR_STOP=1 -d "$d" "$@"; }
own(){ local d="$1"; shift; if [ "$OWNER" = postgres ]; then PGUSER=postgres su_ "$d" "$@"; else PGOPTIONS="$PGOPTIONS -c role=$OWNER -c request.jwt.claim.sub=00000000-0000-4000-8000-00000000ad01" su_ "$d" "$@"; fi; }
# The SQL editor sends the whole text as one simple query; psql -c does the same.
editor(){ own "$1" -c "$(cat "$2")"; }
worker(){ psql -X -q -At -v ON_ERROR_STOP=1 -U postgres -d "$1" -c 'select public.rose_exec_tick()'; }
ok(){ passes=$((passes+1)); echo "PASS: $1"; }
bad(){ fails=$((fails+1)); echo "FAIL: $1"; [ -z "${2:-}" ] || printf '%s\n' "$2" | sed 's/^/   /' | head -30; }
same(){ if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "got:
$2
want:
$3"; fi; }
finish(){ echo "$passes passed, $fails failed"; [ "$fails" = 0 ]; }
# Everything the four files can create, as one fingerprint: functions with grants, tables, columns,
# constraints, indexes, triggers, policies, row security.
SHAPE="select md5(string_agg(d,E'\n' order by d)) from (
 select p.oid::regprocedure||pg_get_functiondef(p.oid)||coalesce((select string_agg(a::text,',' order by a::text) from unnest(coalesce(p.proacl,'{}'::aclitem[])) a),'')||p.proowner::regrole d from pg_proc p where pronamespace='public'::regnamespace and proname like 'rose_%'
 union all select tgname||tgrelid::regclass||tgenabled::text||pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
 union all select polname||polrelid::regclass||polcmd::text||coalesce(pg_get_expr(polqual,polrelid),'')||coalesce(pg_get_expr(polwithcheck,polrelid),'') from pg_policy
 union all select c.oid::regclass||c.relkind::text||c.relrowsecurity||coalesce((select string_agg(a::text,',' order by a::text) from unnest(coalesce(c.relacl,'{}'::aclitem[])) a),'') from pg_class c where relnamespace in ('public'::regnamespace,'storage'::regnamespace)
 union all select a.attrelid::regclass||a.attname||format_type(a.atttypid,a.atttypmod)||a.attnotnull from pg_attribute a join pg_class c on c.oid=a.attrelid where c.relnamespace='public'::regnamespace and a.attnum>0 and not a.attisdropped
 union all select conname||conrelid::regclass||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace) x"
# Never comparable when the query itself fails, so two failures cannot look equal.
shape(){ su_ "$1" -c "$SHAPE" | grep . || echo "no fingerprint $RANDOM$RANDOM"; }
# Row counts and checksums of every table, or one number for all of them.
DATA="create schema if not exists rehearsal; create table if not exists rehearsal.snap(step text,tbl text,pk text,row jsonb);
create or replace function rehearsal.take(p text) returns void language plpgsql as \$f\$ declare t record; begin
 delete from rehearsal.snap where step=p;
 for t in select c.oid::regclass::text n,(select string_agg(format('(to_jsonb(x)->>%L)',a.attname),'||''/''||') from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum=any(i.indkey) where i.indrelid=c.oid and i.indisprimary) k
  from pg_class c where c.relkind='r' and c.relnamespace::regnamespace::text in ('public','storage','rose_ops') loop
  execute format('insert into rehearsal.snap select %L,%L,%s,to_jsonb(x) from %s x',p,t.n,t.k,t.n); end loop; end \$f\$;
create or replace view rehearsal.sums as select step,tbl,count(*) n,md5(string_agg(row::text,'' order by pk)) sum from rehearsal.snap group by 1,2;
create or replace function rehearsal.diff(a text,b text) returns setof text language sql as \$f\$
 select line||' x'||count(*) from (
  select coalesce(o.tbl,n.tbl)||case when o.pk is null then ' ADDED' when n.pk is null then ' REMOVED' else ' CHANGED '||(select string_agg(k,',' order by k collate \"C\") from jsonb_object_keys(o.row||n.row) k where o.row->>k is distinct from n.row->>k) end as line
  from (select * from rehearsal.snap where step=a) o full join (select * from rehearsal.snap where step=b) n on n.tbl=o.tbl and n.pk=o.pk
  where o.row is distinct from (n.row-coalesce((select array_agg(k) from unnest(array['gate_checked_at','image_type','people','disabled_at','disabled_by']) k where o.row is not null and not o.row ? k and n.row->>k is null),'{}'))) x group by line order by line collate \"C\" \$f\$;"
snap(){ su_ "$1" -c "select rehearsal.take('$2')" >/dev/null; }
diff_(){ su_ "$1" -c "select rehearsal.diff('$2','$3')"; }
sum_(){ snap "$1" now; su_ "$1" -c "select md5(string_agg(tbl||n||sum,'' order by tbl)) from rehearsal.sums where step='now'"; }
# The rules on products, administrators and Supabase's own tables are not defined in this repository, so the
# check files ask a person to confirm them. confirm does that once for the stand-in rules of supabase-stub.sql.
codes="('')"
confirm(){ codes="$codes$(raw "$1" "$PRE" | sed -nE "s/^REVIEW \\| .* \\| code ([0-9a-f]{12})\\. .*/,('\\1')/p" | tr -d '\n')"; }
file(){ sed "s/^with confirmed(code) as (values ('')/with confirmed(code) as (values $codes/" "$1"; }
raw(){ PGOPTIONS="$PGOPTIONS -c default_transaction_read_only=on" own "$1" -F ' | ' -f "$2" 2>&1; }
# First line of a check file: OVERALL and its result. Always run read only.
# The files answer WAIT while any other process uses a campaign table. PostgreSQL's own cleanup (autovacuum) does that at
# moments of its own choosing, which made results depend on timing. A cleanup lock taken by the checking session itself
# waits for a running cleanup and keeps others away; every other session still counts, and nothing is run twice.
QUIET="begin read write; do \$\$ declare t text; begin for t in select c.oid::regclass::text from pg_class c where c.relkind='r' and c.relnamespace='public'::regnamespace and (c.relname like 'rose\\_exec\\_%' or c.relname in ('shop_admins','shopping_offers')) order by 1 loop execute format('lock table %s in share update exclusive mode',t); end loop; end \$\$; set transaction read only;"
check(){ { echo "$QUIET"; file "$2"; echo 'rollback;'; } | PGOPTIONS="$PGOPTIONS -c default_transaction_read_only=on" own "$1" -F ' | ' -f - 2>&1; }
overall(){ check "$1" "$2" | head -1 | cut -d'|' -f1-1 | tr -d ' '; }
# Storage and API roles, a stand-in cron schema, then the repository files in their documented order.
base(){ local d="$1" f; shift
 su_ "$d" -f tests/db/supabase-stub.sql; su_ "$d" -f tests/db/release-roles.sql
 [ "$OWNER" = rose_test_owner ] || su_ "$d" -c "grant rose_test_storage to $OWNER; alter table shop_admins owner to $OWNER; alter table shopping_offers owner to $OWNER; grant usage,create on schema public to $OWNER; grant usage on schema auth,storage to $OWNER;
  alter default privileges for role $OWNER in schema public grant all on tables to anon,authenticated,service_role; alter default privileges for role $OWNER in schema public grant all on sequences to anon,authenticated,service_role; alter default privileges for role $OWNER in schema public grant execute on functions to anon,authenticated,service_role;"
 su_ "$d" -c "$DATA" -c "grant create on database $d to $OWNER"
 [ "${REAL_CRON:-}" = 1 ] || su_ "$d" -c "create schema cron; create table cron.job(jobid bigint generated always as identity primary key,schedule text,command text,nodename text default 'localhost',nodeport int default 5432,database text default current_database(),username text default 'postgres',active boolean default true,jobname text);
  create table cron.job_run_details(jobid bigint,runid bigint generated always as identity,job_pid int,database text,username text,command text,status text,return_message text,start_time timestamptz,end_time timestamptz);
  insert into cron.job(schedule,command,jobname) values('*/5 * * * *','select public.rose_exec_tick()','rose-executive-worker'); grant usage on schema cron to $OWNER,postgres; grant all on all tables in schema cron to $OWNER,postgres;"
 for f in "$@"; do case "$f" in catalog_stored_search) own "$d" -1 -f "database/$f.sql";; /*) own "$d" -f "$f";; *) own "$d" -f "database/$f.sql";; esac || { echo "FAIL: could not apply $f"; exit 1; }; done; }
CORE='admin_catalog scalable_catalog scalable_catalog_readonly catalog_stored_search executive_agent executive_agent_assets executive_agent_mobile_capture'
LEDGER='executive_operations_ledger executive_operations_checkpoint executive_operations_scoped_claim'
pause(){ own "$1" -c "update public.rose_exec_settings set paused=true where id=true"; }
resume(){ own "$1" -c "update public.rose_exec_settings set paused=false where id=true"; }
# One file per statement, without begin and commit. Prints how many.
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
declare -A S # shape of each named database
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
