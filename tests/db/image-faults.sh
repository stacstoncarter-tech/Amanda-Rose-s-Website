#!/usr/bin/env bash
# A missing, damaged, unreadable or locked image queue may stop only the image queue. For each fault: private photos,
# uploads, image types, likeness, review, publishing and taking down go on as without the queue, in the database and
# on the real administrator pages; and nobody can read or save more than before. Local PostgreSQL with the STUB only.
# The pages need Playwright; without it that part is reported as SKIPPED.
source "$(dirname "${BASH_SOURCE[0]}")/rehearsal-lib.sh"; Q=database/image_generation_queue.sql; t=${pre}_ft; make "$t"; dbs+=("${pre}_image")
base "$t" $CORE; worker "$t" >/dev/null; editor "$t" $GATE; editor "$t" $REL; editor "$t" $PEOPLE >/dev/null; editor "$t" $Q
[ "$OWNER" = postgres ] || su_ "$t" -c 'alter function rose_image_complete(uuid,text,jsonb) owner to postgres'
node tests/db/image-faults.cjs "$t" "${pre}_image" "$OWNER"
