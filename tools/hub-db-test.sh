#!/usr/bin/env bash
# SaaS hub DB testlari (test/hub, M-1b): vaqtinchalik postgres:16-alpine konteyneri, test tugagach o'chiriladi.
# Image oldindan bo'lishi shart (pull qilinmaydi). Port 7840+ (7788/7799 va 7811–7830 band).
# pg (hub workspace) M-1b dan keyin kerak: yangi checkout yoki main merge'dan keyin ildizda `npm ci` yurgizing.
#   CO_PG_PORT (sukut 7845), CO_PG_NAME (sukut co-hub-db-test), CO_PG_IMAGE (sukut postgres:16-alpine)
set -eu
port="${CO_PG_PORT:-7845}"
name="${CO_PG_NAME:-co-hub-db-test}"
image="${CO_PG_IMAGE:-postgres:16-alpine}"
case "$port" in 7788|7799|781[1-9]|782[0-9]|7830) echo "port $port band (CLAUDE.local.md §6)" >&2; exit 2;; esac
docker image inspect "$image" >/dev/null 2>&1 || { echo "image yo'q: $image (pull qilinmaydi)" >&2; exit 2; }
pw="$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')"
docker run -d --rm --name "$name" -e POSTGRES_PASSWORD="$pw" -p "127.0.0.1:$port:5432" --pull never "$image" >/dev/null
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
for _ in $(seq 1 60); do
  # initdb tugab, server TCP'da qayta ishga tushgandan keyingina tayyor
  docker exec "$name" pg_isready -h 127.0.0.1 -U postgres -q 2>/dev/null && break
  sleep 0.5
done
docker exec "$name" pg_isready -h 127.0.0.1 -U postgres -q || { echo "postgres ishga tushmadi" >&2; exit 1; }
cd "$(dirname "$0")/.."
CO_TEST_PG_ADMIN_URL="postgres://postgres:$pw@127.0.0.1:$port/postgres" \
  timeout 300 node --require ./test/setup.js --test --test-concurrency=1 "test/hub/*.test.js"
