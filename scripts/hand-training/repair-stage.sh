#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ -z "${PRAXIANO_TEST_STAGE:-}" ]]; then
  exec scripts/with-test-stage.sh bash scripts/hand-training/repair-stage.sh "$@"
fi
root=${PRAXIANO_REFERENCE:-release/MIDI}
dest="${PRAXIANO_REPAIRS:-$root/Hand-Training/physical-repair}"
test ! -e "$dest"
out="$PRAXIANO_TEST_STAGE/repair"
mkdir -p "$out/Independent-Review"
mkdir "$out/current"
node --import ./scripts/ts-esbuild-hooks.mjs scripts/hand-training/refresh-readings.mjs "$root/Hand-Training/history/v2/training.sqlite" "$out/current/training.sqlite"
python3 -B scripts/hand-training/repair.py "$out/current" "$out"
node --import ./scripts/ts-esbuild-hooks.mjs scripts/hand-training/route-repairs.mjs "$root/Lessons" "$out"
cp -R "$root/Lessons" "$out/Lessons"
cp -R "$out/Corrected/." "$out/Lessons/"
cp "$root/Independent-Review/"{audit.py,read.cjs} "$out/Independent-Review/"
ln -s "$(realpath "$root/Sources")" "$out/Sources"
NODE_PATH="$PWD/node_modules" python3 -B "$out/Independent-Review/audit.py" > "$out/independent.log"
python3 -B scripts/hand-training/repair-dataset.py "$root" "$out"
mkdir "$dest"
cp -R "$out/"{Corrected,Before,Independent-Review,positions.tsv,remaining.tsv,labels.tsv,changes.json,routed.json,training.sqlite,README.md,independent.log} "$dest/"
