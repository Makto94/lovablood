#!/usr/bin/env sh
# Reproducible local end-to-end verification (zero Python, zero GCP account needed).
set -eu

DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$DIR"

BLOOD_BIN="${BLOOD:-}"
if [ -z "$BLOOD_BIN" ]; then
    if [ -x "$HOME/.blood/toolchains/v0.0.30/blood" ]; then
        BLOOD_BIN="$HOME/.blood/toolchains/v0.0.30/blood"
    else
        BLOOD_BIN="blood"
    fi
fi

echo "==> 1. Blood check, lint, unit tests, and build"
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" check --all-errors
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" lint
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" test --release
mkdir -p dist
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" build quota_proxy.main --release -o dist/quota-proxy

BIN="$DIR/dist/quota-proxy"
MOCK_PORT=19091
PROXY_PORT_1=19092
PROXY_PORT_2=19093
PROXY_PORT_3=19094
SECRET="test-iam-proxy-secret-32chars-ok"
ADMIN="test-admin-token-32chars-ok-1234"
MOCK_PID=""
PROXY_PID=""

cleanup() {
    if [ -n "$PROXY_PID" ]; then kill "$PROXY_PID" 2>/dev/null || true; fi
    if [ -n "$MOCK_PID" ]; then kill "$MOCK_PID" 2>/dev/null || true; fi
}
trap cleanup EXIT

wait_http() {
    url="$1"
    i=0
    while [ "$i" -lt 40 ]; do
        if curl -fsS -o /dev/null "$url" 2>/dev/null; then
            return 0
        fi
        i=$((i + 1))
        sleep 0.1
    done
    echo "FAIL: timed out waiting for $url" >&2
    return 1
}

assert_status() {
    desc="$1"
    want="$2"
    got="$3"
    if [ "$got" != "$want" ]; then
        echo "FAIL: $desc (expected HTTP $want, got $got)" >&2
        exit 1
    fi
    echo "  ok: $desc (HTTP $got)"
}

echo "==> 2. Starting mock private upstream (requires proxy auth, mirrors Cloud Run IAM)"
MOCK_REQUIRED_TOKEN="$SECRET" "$BIN" --mock-upstream "$MOCK_PORT" >/dev/null 2>&1 &
MOCK_PID=$!
wait_http "http://127.0.0.1:$MOCK_PORT/_hits"

# Direct bypass attempt MUST fail with 403 and 0 upstream hits.
DIRECT_CODE=$(curl -sS -o /dev/null -w "%{http_code}" "http://127.0.0.1:$MOCK_PORT/")
assert_status "direct upstream hit without proxy auth is refused" "403" "$DIRECT_CODE"
HITS=$(curl -fsS "http://127.0.0.1:$MOCK_PORT/_hits")
[ "$HITS" = "0" ] || { echo "FAIL: upstream hits should be 0, got $HITS" >&2; exit 1; }
echo "  ok: upstream hits remained 0 after direct bypass attempt"

echo "==> 3. Testing daily request cap (max 3/day), 413 body cap, /_quota auth, and Authorization stripping"
PORT="$PROXY_PORT_1" \
UPSTREAM_URL="http://127.0.0.1:$MOCK_PORT" \
PROXY_AUTH_MODE="header" \
PROXY_AUTH_HEADER="X-Proxy-Test-Token" \
PROXY_AUTH_TOKEN="$SECRET" \
MAX_REQUESTS_PER_DAY=3 \
MAX_EGRESS_BYTES_PER_DAY=100000 \
MAX_REQ_BODY_BYTES=64 \
RATE_LIMIT_PER_IP_PER_MIN=100 \
ADMIN_TOKEN="$ADMIN" \
"$BIN" >/dev/null 2>&1 &
PROXY_PID=$!
wait_http "http://127.0.0.1:$PROXY_PORT_1/healthz"

# /_quota auth & non-GET blocking
assert_status "/_quota without admin token refused" "403" "$(curl -sS -o /dev/null -w "%{http_code}" "http://127.0.0.1:$PROXY_PORT_1/_quota")"
assert_status "/_quota with admin token allowed" "200" "$(curl -sS -o /dev/null -w "%{http_code}" -H "X-Quota-Admin: $ADMIN" "http://127.0.0.1:$PROXY_PORT_1/_quota")"
assert_status "POST /_quota blocked locally (never reaches upstream)" "405" "$(curl -sS -o /dev/null -w "%{http_code}" -X POST "http://127.0.0.1:$PROXY_PORT_1/_quota")"

# Oversized body (>64 B) -> 413 without hitting upstream
BIG_BODY=$(printf 'a%.0s' $(seq 1 100))
assert_status "oversized request body rejected before upstream" "413" "$(curl -sS -o /dev/null -w "%{http_code}" -X POST -d "$BIG_BODY" "http://127.0.0.1:$PROXY_PORT_1/")"
HITS=$(curl -fsS "http://127.0.0.1:$MOCK_PORT/_hits")
[ "$HITS" = "0" ] || { echo "FAIL: upstream hit on 413/405 ($HITS)" >&2; exit 1; }

# Requests 1..3 succeed (including spoofed Authorization header stripped + empty POST); request 4 -> 429!
assert_status "GET with spoofed Authorization stripped" "200" "$(curl -sS -o /dev/null -w "%{http_code}" -H "Authorization: Bearer evil" "http://127.0.0.1:$PROXY_PORT_1/")"
assert_status "empty POST succeeds with Content-Length: 0" "200" "$(curl -sS -o /dev/null -w "%{http_code}" -X POST "http://127.0.0.1:$PROXY_PORT_1/")"
assert_status "HEAD request succeeds without hanging" "200" "$(curl -sS --max-time 3 -I -o /dev/null -w "%{http_code}" "http://127.0.0.1:$PROXY_PORT_1/")"
assert_status "request #4 blocked by daily request cap" "429" "$(curl -sS -o /dev/null -w "%{http_code}" "http://127.0.0.1:$PROXY_PORT_1/")"
HITS=$(curl -fsS "http://127.0.0.1:$MOCK_PORT/_hits")
[ "$HITS" = "3" ] || { echo "FAIL: upstream should have exactly 3 hits, got $HITS" >&2; exit 1; }
echo "  ok: upstream stayed at 3 hits (request #4 never woke upstream)"

kill "$PROXY_PID" 2>/dev/null || true
wait "$PROXY_PID" 2>/dev/null || true
PROXY_PID=""

echo "==> 4. Testing per-run egress byte limit & 20-way concurrent burst (no overshoot)"
PORT="$PROXY_PORT_2" \
UPSTREAM_URL="http://127.0.0.1:$MOCK_PORT" \
PROXY_AUTH_MODE="header" \
PROXY_AUTH_HEADER="X-Proxy-Test-Token" \
PROXY_AUTH_TOKEN="$SECRET" \
MAX_REQUESTS_PER_DAY=100 \
MAX_EGRESS_BYTES_PER_DAY=1200 \
MAX_RESPONSE_BYTES=600 \
RATE_LIMIT_PER_IP_PER_MIN=100 \
"$BIN" >/dev/null 2>&1 &
PROXY_PID=$!
wait_http "http://127.0.0.1:$PROXY_PORT_2/healthz"

# Fire 20 concurrent requests to /big (256 B body + header overhead ~530 B each).
# Worst-case reservation caps concurrent admissions so total upstream hits cannot overshoot the 1200 B cap!
HITS_BEFORE=$(curl -fsS "http://127.0.0.1:$MOCK_PORT/_hits")
BURST_TMP=$(mktemp)
BURST_PIDS=""
i=0
while [ "$i" -lt 20 ]; do
    (curl -sS --max-time 5 -o /dev/null -w "%{http_code}\n" "http://127.0.0.1:$PROXY_PORT_2/big" >> "$BURST_TMP") &
    BURST_PIDS="$BURST_PIDS $!"
    i=$((i + 1))
done
for p in $BURST_PIDS; do
    wait "$p" || true
done
OK_BURST=$(grep -c '^200$' "$BURST_TMP" || true)
CAP_BURST=$(grep -c '^429$' "$BURST_TMP" || true)
rm -f "$BURST_TMP"
HITS_AFTER=$(curl -fsS "http://127.0.0.1:$MOCK_PORT/_hits")
DELTA_HITS=$((HITS_AFTER - HITS_BEFORE))
if [ "$OK_BURST" -lt 1 ] || [ "$DELTA_HITS" -gt 2 ] || [ "$CAP_BURST" -lt 18 ]; then
    echo "FAIL: concurrent egress burst overshot cap (ok=$OK_BURST, 429=$CAP_BURST, upstream_delta=$DELTA_HITS)" >&2
    exit 1
fi
echo "  ok: 20-way concurrent burst held egress cap (ok=$OK_BURST, 429=$CAP_BURST, upstream_hits_delta=$DELTA_HITS)"

kill "$PROXY_PID" 2>/dev/null || true
wait "$PROXY_PID" 2>/dev/null || true
PROXY_PID=""

echo "==> 5. Testing Lovablood HTTP compat (304, 303 Location rewrite, multi Set-Cookie, duplicate XFF rate-limit)"
PORT="$PROXY_PORT_3" \
UPSTREAM_URL="http://127.0.0.1:$MOCK_PORT" \
PROXY_AUTH_MODE="header" \
PROXY_AUTH_HEADER="X-Proxy-Test-Token" \
PROXY_AUTH_TOKEN="$SECRET" \
MAX_REQUESTS_PER_DAY=100 \
MAX_EGRESS_BYTES_PER_DAY=100000 \
RATE_LIMIT_PER_IP_PER_MIN=2 \
"$BIN" --public >/dev/null 2>&1 &
PROXY_PID=$!
wait_http "http://127.0.0.1:$PROXY_PORT_3/healthz"

# 304 must NOT emit bogus Content-Type: application/octet-stream
HDR_304=$(curl -sS -D - -o /dev/null -H "X-Forwarded-For: 198.51.100.1" "http://127.0.0.1:$PROXY_PORT_3/not-modified")
echo "$HDR_304" | grep -qi "304" || { echo "FAIL: expected 304" >&2; exit 1; }
if echo "$HDR_304" | grep -qi "application/octet-stream"; then
    echo "FAIL: 304 leaked bogus application/octet-stream" >&2; exit 1
fi
echo "  ok: 304 Not Modified emits no bogus Content-Type"

# 303 redirect is NOT followed and Location is rewritten to relative /after-login
HDR_303=$(curl -sS -D - -o /dev/null -H "X-Forwarded-For: 198.51.100.2" "http://127.0.0.1:$PROXY_PORT_3/redir")
echo "$HDR_303" | grep -qi "^location: /after-login" || { echo "FAIL: 303 Location not rewritten: $HDR_303" >&2; exit 1; }
echo "  ok: 303 redirect not followed and upstream Location rewritten to /after-login"

# Multiple Set-Cookie preserved and Domain= stripped
HDR_CK=$(curl -sS -D - -o /dev/null -H "X-Forwarded-For: 198.51.100.3" "http://127.0.0.1:$PROXY_PORT_3/cookies")
CK_COUNT=$(echo "$HDR_CK" | grep -ci "^set-cookie:" || true)
[ "$CK_COUNT" = "2" ] || { echo "FAIL: expected 2 Set-Cookie headers, got $CK_COUNT" >&2; exit 1; }
if echo "$HDR_CK" | grep -qi "evil.example"; then
    echo "FAIL: Set-Cookie Domain= was not stripped" >&2; exit 1
fi
echo "  ok: both Set-Cookie headers preserved with Domain= stripped"

# Duplicate X-Forwarded-For spoofing MUST NOT bypass per-IP rate limit (limit=2)
assert_status "dup XFF req #1 allowed" "200" "$(curl -sS -o /dev/null -w "%{http_code}" -H "X-Forwarded-For: 192.0.2.1" -H "X-Forwarded-For: 203.0.113.55" "http://127.0.0.1:$PROXY_PORT_3/")"
assert_status "dup XFF req #2 allowed" "200" "$(curl -sS -o /dev/null -w "%{http_code}" -H "X-Forwarded-For: 192.0.2.2" -H "X-Forwarded-For: 203.0.113.55" "http://127.0.0.1:$PROXY_PORT_3/")"
assert_status "dup XFF req #3 blocked by per-IP rate limit" "429" "$(curl -sS -o /dev/null -w "%{http_code}" -H "X-Forwarded-For: 192.0.2.3" -H "X-Forwarded-For: 203.0.113.55" "http://127.0.0.1:$PROXY_PORT_3/")"

echo "ALL CHECKS PASSED."
