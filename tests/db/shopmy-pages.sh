#!/usr/bin/env bash
# The ShopMy step on the real administrator pages and the real SQL: earlier, possible, several, no and pasted links.
# Disposable local databases, invented links. NODE_PATH=... PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/shopmy-pages.sh
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"
start=${pre}_start; make "$start"; base "$start" $CORE; own "$start" -f $GATE; own "$start" -f $REL; own "$start" -f $PEOPLE
code=0; for width in ${WIDTHS:-390 1440}; do d=${pre}_shopmy_$width; make "$d" "$start"; node tests/db/shopmy-pages.cjs "$d" "$width" || code=1; done; exit $code
