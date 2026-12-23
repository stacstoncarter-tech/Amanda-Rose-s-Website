#!/usr/bin/env bash
# Disposable local database. Also proves that the test catches a version that ignores drafts.
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${PGHOST:-127.0.0.1}" in 127.0.0.1|localhost) ;; *) echo 'Refusing a non-local database host' >&2; exit 2;; esac
export PGHOST="${PGHOST:-127.0.0.1}" PGUSER="${PGUSER:-postgres}" PGOPTIONS='-c client_min_messages=warning'
db="rose_exec_test_$$_recurring"; tmp=$(mktemp -d); trap 'dropdb --if-exists "$db"; rm -rf "$tmp"' EXIT
createdb "$db"; psql -X -q -v ON_ERROR_STOP=1 -d "$db" -f tests/recurring-schedule.sql
mkdir -p "$tmp/database"; sed "s/ and status='published' for update/ for update/" database/recurring_schedule_keep_drafts.sql > "$tmp/database/recurring_schedule_keep_drafts.sql"
if cmp -s database/recurring_schedule_keep_drafts.sql "$tmp/database/recurring_schedule_keep_drafts.sql"; then echo 'FAIL the break was not made'; exit 1; fi
dropdb "$db"; createdb "$db"
if (cd "$tmp" && psql -X -q -v ON_ERROR_STOP=1 -d "$db" -f "$OLDPWD/tests/recurring-schedule.sql") >"$tmp/log" 2>&1 || ! grep -q 'draft was counted' "$tmp/log"; then echo 'FAIL a version that ignores drafts was not caught'; cat "$tmp/log"; exit 1; fi
echo 'PASS a version that ignores drafts is caught'
