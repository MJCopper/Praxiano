#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ -z "${PRAXIANO_TEST_STAGE:-}" ]]; then
  exec scripts/with-test-stage.sh bash scripts/hand-training/v4.sh
fi
export PYTHONDONTWRITEBYTECODE=1
dest=release/MIDI/Hand-Training/v4-1.10-1.75
test ! -e "$dest"
work="$PRAXIANO_TEST_STAGE/v4"
python3 scripts/hand-training/v4.py "$work"
python3 scripts/hand-training/train.py "$work"
node --import ./scripts/ts-esbuild-hooks.mjs scripts/hand-training/v4-check.mjs "$work"
python3 scripts/hand-training/v4-report.py "$work"
cp -R "$work" "$dest"
