#!/usr/bin/env bash
# This isolated fixture uses synthetic notes and a mock desktop bridge.
set -eu
cd "$(dirname "$0")/.."
if [[ -z "${PRAXIANO_TEST_STAGE:-}" ]]; then
  exec scripts/with-test-stage.sh bash scripts/check-workspace.sh "$@"
fi
export XDG_CACHE_HOME="$PRAXIANO_TEST_STAGE/cache" XDG_CONFIG_HOME="$PRAXIANO_TEST_STAGE/config" XDG_DATA_HOME="$PRAXIANO_TEST_STAGE/data"
npm install --prefix "$PRAXIANO_TEST_STAGE" --prefer-offline --ignore-scripts --no-save --no-audit --no-fund playwright-core@1.66.1
if [[ "${1:-}" == --shell ]]; then
  node scripts/check-workspace-shell.mjs
elif [[ "${1:-}" == --waterfall ]]; then
  node scripts/check-waterfall.mjs
else
  node scripts/check-workspace.mjs
fi
