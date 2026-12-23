#!/usr/bin/env bash
# The live script's own limits, checked with its rehearsal. Makes no real call.
set -euo pipefail
cd "$(dirname "$0")/../.."; t=$(mktemp -d); trap 'rm -rf "$t"' EXIT; export ROSE_REHEARSE_LEDGER="$t/ledger"
run(){ bash tests/db/image-live.sh --rehearse 2>&1; }
refused(){ local out; if out=$(run); then echo "FAIL $1: it ran"; exit 1; fi; grep -q "$2" <<<"$out" || { echo "FAIL $1"; tail -3 <<<"$out"; exit 1; }; echo "PASS $1"; }
for v in '' cloudflare; do ! ROSE_LIVE_IMAGE=$v bash tests/db/image-live.sh 2>/dev/null || { echo 'FAIL ran without settings'; exit 1; }; done; echo 'PASS refuses to run without explicit settings'
echo '2026-01-01T00:00:00Z 780' >"$t/ledger"; out=$(run) || { tail -5 <<<"$out"; exit 1; }; grep -q '^PASS rehearsal' <<<"$out"; [ "$(awk '{n+=$2} END{print n}' "$t/ledger")" = 890 ]; echo 'PASS the cost is written down before the call and added to earlier runs'
run >/dev/null; [ "$(awk '{n+=$2} END{print n}' "$t/ledger")" = 1000 ]; refused 'nothing runs above 1,000 neurons' 'neuron limit'
echo 'unreadable' >"$t/ledger"; refused 'an unreadable ledger counts as used up' 'neuron limit'
: >"$t/ledger"; exec 8>>"$t/ledger"; flock 8; refused 'a second run at the same time is refused' 'in progress'; [ ! -s "$t/ledger" ]
