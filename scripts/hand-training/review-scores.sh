#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ -z "${PRAXIANO_TEST_STAGE:-}" ]]; then
  exec scripts/with-test-stage.sh bash scripts/hand-training/review-scores.sh "$@"
fi
root=${1:-release/MIDI}
snapshot="$root/Hand-Training/lesson-review"
audit=${2:-"$snapshot"}
dest="$root/Score-Review"
test -s "$dest/references.json"
stage="$PRAXIANO_TEST_STAGE/scores"
mkdir "$stage"
cp "$root/Hand-Training/splits.json" "$stage/"
python3 -B scripts/hand-training/test_score_review.py
python3 -B scripts/hand-training/load-repaired.py "$root" "$audit" "$stage/data" "$stage/input"
python3 -B scripts/hand-training/score_review.py "$root" "$stage/data"
cp "$stage/data/"{score-review,score-benchmark,classical}.tsv "$dest/"
