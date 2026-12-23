#!/usr/bin/env bash
# Social publishing database acceptance: PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/social.sh
set -euo pipefail
cd "$(dirname "$0")/../.."; . tests/db/social-lib.sh
shape(){ q -c "select md5(coalesce(string_agg(d,E'\n' order by d),'')) from (select pg_get_functiondef(oid)||coalesce(array_to_string(proacl,','),'') d from pg_proc where pronamespace='public'::regnamespace and proname like 'rose_%' and proname<>'rose_social_guard' union all select tgname||tgrelid::regclass from pg_trigger where not tgisinternal and tgrelid::regclass::text not like 'rose_social_%') x"; }
before=$(shape); owner -f database/executive_social.sql; after=$(shape); owner -f database/executive_social.sql
[ "$(shape)" = "$after" ] || { echo 'FAIL repeated apply differs'; exit 1; }
echo 'PASS installs and reapplies as a non-superuser owner'
runtest tests/executive-social.sql
runtest tests/executive-publication-release.sql
bash tests/db/social-concurrency.sh "$db"
bash tests/db/social-website.sh "$db"
if owner -f database/executive_social_rollback.sql >/dev/null 2>&1; then echo 'FAIL rolled back during a send'; exit 1; fi
q -c "update rose_social_posts set state='needs_review' where state='sending'"
owner -f database/executive_social_rollback.sql
[ "$(shape)" = "$before" ] || { echo 'FAIL rollback left something behind'; exit 1; }
[ "$(q -c "select (select count(*) from rose_social_posts where state in ('scheduled','preparing'))||'/'||(select count(*)>0 from rose_social_posts)||'/'||(select enabled or instagram_enabled or facebook_enabled from rose_social_settings)")" = 0/true/false ] || { echo 'FAIL rollback state'; exit 1; }
owner -f database/executive_social.sql
[ "$(shape)/$(q -c 'select enabled from rose_social_settings')" = "$after/f" ] || { echo 'FAIL reapply'; exit 1; }
node tests/db/social-sender.cjs "$db"
owner -f database/executive_social_rollback.sql; owner -f database/executive_publication_release_rollback.sql; owner -f database/executive_publication_gate_rollback.sql
echo 'PASS rollback refuses during a send, keeps history, restores the release, and reapplies switched off'
