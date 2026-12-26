#!/usr/bin/env bash
# Phase 0 boot check (needs `npm run build` first). Without Postgres or Redis the app must still start,
# report 503 SERVICE_UNAVAILABLE on /health, answer unknown routes with the 404 envelope, and refuse to
# start with an unsafe environment.
set -uo pipefail

cd "$(dirname "$0")/.."
port="${BOOT_CHECK_PORT:-3999}"
fail=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fail=1; fi; }
# A clean environment, plus SYSTEMROOT on Windows (Node networking needs it there).
base=(PATH="$PATH")
[ -n "${SYSTEMROOT:-}" ] && base+=(SYSTEMROOT="$SYSTEMROOT")

out=$(env -i "${base[@]}" NODE_ENV=production APP_ENV=production OTP_DEV_FIXED=true node dist/main.js 2>&1)
code=$?
check "invalid env stops the process" '[ "$code" = 1 ] && echo "$out" | grep -q "cannot start"'

env -i "${base[@]}" NODE_ENV=production APP_ENV=local PORT="$port" LOG_LEVEL=warn \
  DATABASE_URL=postgresql://khamar_app:x@127.0.0.1:1/khamarpro REDIS_URL=redis://127.0.0.1:1/0 \
  node --max-old-space-size=400 dist/main.js > /dev/null 2>&1 &
pid=$!
trap 'kill $pid 2>/dev/null' EXIT

for _ in $(seq 1 40); do curl -s -o /dev/null "http://127.0.0.1:$port/docs" && break; sleep 0.5; done

health=$(curl -s -w '\n%{http_code}' "http://127.0.0.1:$port/api/v1/health")
check "/health is 503 without database and Redis" '[ "$(echo "$health" | tail -n1)" = 503 ]'
check "/health names the failed checks" 'echo "$health" | grep -q "\"field\":\"database\"" && echo "$health" | grep -q "\"field\":\"redis\""'

nf=$(curl -s -w '\n%{http_code}' "http://127.0.0.1:$port/api/v1/nope")
check "unknown route is 404 NOT_FOUND envelope" '[ "$(echo "$nf" | tail -n1)" = 404 ] && echo "$nf" | grep -q "\"code\":\"NOT_FOUND\""'
check "OpenAPI JSON is served" '[ "$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$port/api/v1/openapi.json")" = 200 ]'

exit $fail
