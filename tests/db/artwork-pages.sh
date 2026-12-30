#!/usr/bin/env bash
# The real administrator pages in a browser on the real SQL, before and after executive_artwork_people.sql.
# Disposable local databases, synthetic pictures. NODE_PATH=... PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/artwork-pages.sh
set -uo pipefail
source "$(dirname "$0")/rehearsal-lib.sh"
start=${pre}_start; make "$start"; base "$start" $CORE; own "$start" -f $GATE; own "$start" -f $REL
# PART=pages, family, children, record or adults runs only that part.
PART=${PART:-all}; code=0
if [ $PART = pages ] || [ $PART = all ]; then
for width in ${WIDTHS:-390 1440}; do d=${pre}_$width; make "$d" "$start"; node tests/db/artwork-pages.cjs "$d" "$width" || code=1; done
# The clean copy that is made when a picture is chosen, and of artwork saved earlier.
for width in ${WIDTHS:-390 1440}; do d=${pre}_clean_$width; make "$d" "$start"; node tests/db/artwork-clean.cjs "$d" "$width" || code=1; done
# Artwork and children, without and with the Private Image Library.
for width in ${WIDTHS:-390 1440}; do d=${pre}_library_$width; make "$d" "$start"; node tests/db/artwork-library.cjs "$d" "$width" || code=1; done
fi
# Children in a campaign, without and with the library.
[ $PART != family ] && [ $PART != all ] || for width in ${WIDTHS:-390 1440}; do d=${pre}_family_$width; make "$d" "$start"; node tests/db/artwork-family.cjs "$d" "$width" || code=1; done
# Only children, without Amanda: before and after executive_artwork_children.sql, without and with the library.
case $PART in pages|family|adults|record) ;; *) for width in ${WIDTHS:-390 1440}; do d=${pre}_children_$width; make "$d" "$start"; node tests/db/artwork-children.cjs "$d" "$width" || code=1; done ;; esac
# The line about who is shown is written before the picture is saved. Together with the children part.
case $PART in pages|family|adults) ;; *) for width in ${WIDTHS:-390 1440}; do d=${pre}_record_$width; make "$d" "$start"; node tests/db/artwork-record.cjs "$d" "$width" || code=1; done ;; esac
# Other adults, alone, with Amanda and with children.
case $PART in pages|family|children|record) ;; *) for width in ${WIDTHS:-390 1440}; do d=${pre}_adults_$width; make "$d" "$start"; node tests/db/artwork-adults.cjs "$d" "$width" || code=1; done ;; esac
exit $code
