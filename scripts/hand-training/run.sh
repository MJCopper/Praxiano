#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ -z "${PRAXIANO_TEST_STAGE:-}" ]]; then
  exec scripts/with-test-stage.sh bash scripts/hand-training/run.sh "$@"
fi
root=release/MIDI
audit=${1:?Specify the completed Hand-Benchmark run directory}
if [[ ! -f "$audit/routed.json" ]]; then
test -s "$audit/engine.txt"
grep -Eq 'V[34] right' <(head -n 1 "$audit/notes.tsv") || { echo "Run npm run hands:lessons with the neural check first"; exit 1; }
fi
python3 -B scripts/hand-training/test_recheck.py
python3 -B scripts/hand-training/test_score_review.py
store=${PRAXIANO_HAND_OUTPUT:-$root/Hand-Training}
version=${2:-$(date -u +%Y%m%dT%H%M%SZ)}
[[ "$version" =~ ^[a-zA-Z0-9_-]+$ ]]
test ! -e "$store/$version"
mkdir -p "$store"
stage="$PRAXIANO_TEST_STAGE/work"
mkdir "$stage"
for file in splits.json compositions.json reviewed.json; do
  if [[ -f "$store/$file" ]]; then cp "$store/$file" "$stage/"; fi
done
out="$stage/$version"
raw="$stage/notes.jsonl"
export PYTHONDONTWRITEBYTECODE=1
python3 -c 'import torch, numpy'
if [[ -f "$audit/routed.json" ]]; then
  python3 scripts/hand-training/load-repaired.py "$root" "$audit" "$out" "$raw"
else
  # A previous edition may have different file names and onset times.
  fresh="$stage/review"
  mkdir -p "$fresh/Independent-Review"
  cp "$root/Independent-Review/"{audit.py,read.cjs} "$fresh/Independent-Review/"
  for dir in Lessons Sources; do ln -s "$PWD/$root/$dir" "$fresh/$dir"; done
  NODE_PATH="$PWD/node_modules" python3 "$fresh/Independent-Review/audit.py"
  node --import ./scripts/ts-esbuild-hooks.mjs scripts/hand-training/extract.mjs "$root" "$audit" > "$raw"
  python3 scripts/hand-training/prepare.py "$fresh" "$audit" "$raw" "$out"
fi
python3 scripts/hand-training/train.py "$out"
node --import ./scripts/ts-esbuild-hooks.mjs scripts/hand-training/parity.mjs "$raw" "$out"
python3 scripts/hand-training/evaluate.py "$out"
python3 scripts/hand-training/finish.py "$root" "$audit" "$out"
python3 scripts/hand-training/gate.py "$out"
if [[ -f "$store/external-v2.json" ]]; then
  node --import ./scripts/ts-esbuild-hooks.mjs scripts/hand-training/external.mjs score "$store/external-v2.json" "$out"
fi
mkdir "$store/$version"
cp -R "$out/." "$store/$version/"
cp "$stage/splits.json" "$store/splits.json"
echo "Candidate ready for review in $store/$version"
