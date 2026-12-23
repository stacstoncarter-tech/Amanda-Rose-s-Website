#!/usr/bin/env bash
# What the release's own check file says once the optional image queue is applied: exactly two STOP rows, both
# about the queue, and none after its rollback, used or unused. Local PostgreSQL with the Supabase STUB only.
source "$(dirname "${BASH_SOURCE[0]}")/rehearsal-lib.sh"; Q=database/image_generation_queue.sql; UQ=database/image_generation_queue_rollback.sql; d=${pre}_iq; make "$d"
base "$d" $CORE $LEDGER; worker "$d" >/dev/null; su_ "$d" -f tests/db/rehearsal-fixture.sql >/dev/null; su_ "$d" -c "insert into cron.job_run_details(jobid,status,start_time) values(1,'succeeded',now())"; confirm "$d"
stops(){ check "$d" $POST | grep '^STOP' | grep -v OVERALL | cut -d'|' -f2 | sed 's/^ *//;s/ *$//'; }
own_only(){ check "$d" $POST | grep '^STOP' | grep -v OVERALL | grep -v rose_image_ || true; }
pause "$d"; editor "$d" $GATE; editor "$d" $REL; same 'the release alone has no STOP' "$(stops)" ''
editor "$d" $Q; same 'with the queue there are exactly the two documented STOP rows' "$(stops)" 'Exactly as released: triggers
No unsafe rule on products, administrators or stored files'
same 'both name the queue' "$(own_only)" ''
editor "$d" $UQ; same 'none after an unused rollback' "$(stops)" ''
editor "$d" $Q; su_ "$d" -c "insert into rose_image_audit(event) values('test')"; editor "$d" $UQ; same 'none after a used rollback' "$(stops)" ''
finish
