#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ -z "${PRAXIANO_TEST_STAGE:-}" ]]; then
  exec scripts/with-test-stage.sh bash scripts/hand-training/edition.sh
fi
base="$TMPDIR/base"
mkdir -p "$base/Hand-Training/history"
cp -R release/MIDI/Lessons "$base/"
cp -R release/MIDI/Hand-Training/physical-repair/Before/. "$base/Lessons/"
for folder in Independent-Review Sources Hand-Training/history/v2; do
  ln -s "$PWD/release/MIDI/$folder" "$base/$folder"
done
PRAXIANO_REFERENCE="$base" PRAXIANO_REPAIRS=release/MIDI/Hand-Training/musical-repair bash scripts/hand-training/repair-stage.sh
