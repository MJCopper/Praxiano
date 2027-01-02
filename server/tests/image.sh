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
url="http://$(docker compose port praxiano-server 8725)/api/v2"
curl -fsS --retry 6 --retry-all-errors --retry-delay 1 "$url/health"
test "$(curl -s -o /dev/null -w '%{http_code}' "$url/info")" = 401
curl -fsS -H "Authorization: Bearer $token" "$url/info" | grep -q '"protocol":2'
curl -fsS -H "Authorization: Bearer $token" "$url/info" | grep -q '"schema":5'
curl -fsS -H "Authorization: Bearer $token" "$url/diagnostics" | grep -q '"devices":\[\]'
curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d '{"hashes":[]}' "$url/blobs/verify" | grep -q '"invalid":\[\]'
version=$(curl -fsS -H "Authorization: Bearer $token" "$url/info" | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')
test -n "$version"
curl -fsS -H "Authorization: Bearer $token" "$url/changes?private=$token" >/dev/null
docker compose stop
docker logs "$(docker compose ps -aq praxiano-server)" >stdout.log 2>stderr.log
grep -F '"event":"starting"' stdout.log | grep -Fq "\"version\":\"$version\""
grep -Fq '"event":"ready"' stdout.log
grep -Fq '"route":"/info","status":401' stdout.log
grep -Fq '"route":"/changes","status":200' stdout.log
grep -Fq '"event":"stopped"' stdout.log
if grep -Fq -e "$token" -e '"route":"/health"' stdout.log; then exit 1; fi
