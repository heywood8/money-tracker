#!/usr/bin/env bash
# Captures Penny's screens in light + dark themes with Maestro, by the same flow CI
# runs (.maestro/take-screenshots.yaml).
#
# Prerequisites: Maestro installed, an emulator running in English, Penny freshly
# installed and open on the first page of the tour: neither the flow nor this script
# clears the app's data for you. The flow works on the tour's sample data and resets
# that at the end.
#
# To compare two runs, bring the emulator to the same state before each install with
# scripts/prepare-screenshot-device.sh, then run scripts/compare-screenshots.js.
#
# Output: local/screenshots/*.png
# Run: bash scripts/screenshot.sh

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT" || exit 1

mkdir -p local/screenshots

# Maestro keeps takeScreenshot files inside its own output bundle, so they are lifted
# out of it afterwards. A new directory per run keeps an older run's frames out.
OUT="$(mktemp -d)"

maestro test --test-output-dir "$OUT" .maestro/take-screenshots.yaml
STATUS=$?

find "$OUT" -type f -path '*takeScreenshot*' -name '*.png' -exec cp {} local/screenshots/ \;
echo "Screenshots: local/screenshots, Maestro's log: $OUT"

exit "$STATUS"
