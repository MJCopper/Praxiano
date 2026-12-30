#!/usr/bin/env bash
# Run from the repository root inside scripts/with-test-stage.sh.
set -euo pipefail
image=${1:?Supply the local image tag}
stage=${PRAXIANO_TEST_STAGE:?Use scripts/with-test-stage.sh}
test "$(docker image inspect "$image" --format '{{.Os}}/{{.Architecture}}')" = linux/amd64
docker run --rm --network none --entrypoint node \
  -v "$PWD/server/tests:/app/tests:ro" "$image" \
  --experimental-strip-types --test tests/server.mjs

cp server/compose.yaml "$stage/"
cd "$stage"
export COMPOSE_PROJECT_NAME="praxiano_test_$$"
export PRAXIANO_IMAGE="$image"
unset PRAXIANO_API_TOKEN
if docker compose config --quiet 2>/dev/null; then
  echo "Expected Compose to reject a missing token" >&2
  exit 1
fi
token=$(openssl rand -hex 16)
test "${#token}" = 32
(umask 077; printf 'PRAXIANO_API_TOKEN=%s\n' "$token" > .env)
sed -i 's/127.0.0.1:8725:8725/127.0.0.1::8725/' compose.yaml
trap 'docker compose down -v' EXIT
docker compose config --quiet
docker compose up -d --pull never
url="http://$(docker compose port praxiano-server 8725)/api/v1"
curl -fsS --retry 6 --retry-all-errors --retry-delay 1 "$url/health"
test "$(curl -s -o /dev/null -w '%{http_code}' "$url/info")" = 401
curl -fsS -H "Authorization: Bearer $token" "$url/info" | grep -q '"protocol":1'
