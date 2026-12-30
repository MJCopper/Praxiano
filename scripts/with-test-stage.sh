#!/usr/bin/env bash
# Run a test packaging command with a private, disposable working directory.
# Example: scripts/with-test-stage.sh bash -c 'my-builder --out "$PRAXIANO_TEST_STAGE"'
set -eu
if (( $# == 0 )); then
  echo "Usage: $0 command [arguments ...]" >&2
  exit 2
fi

stage=$(mktemp -d -- "${TMPDIR:-/tmp}/praxiano-test.XXXXXXXX")
cleanup_stage() {
  # Only this invocation's directory. Never follow links to a release or toolchain.
  if [[ -d "$stage" && ! -L "$stage" ]]; then
    find "$stage" -xdev -depth -delete
  fi
}
trap cleanup_stage EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
export PRAXIANO_TEST_STAGE="$stage"
export TMPDIR="$stage"
"$@"
