#!/bin/sh
# Reproducible end-to-end check that runs WITHOUT any Whisper model or Python.
# Needs only Blood 0.0.28, curl, and standard POSIX tools (dd, printf, grep).
# Verifies Blood unit tests, missing-model UX/refusal, valid clip decoding in memory,
# zero disk writes, wrong-format/oversized rejections, and 127.0.0.1 Host/Origin/CSRF guards.
set -eu
CDPATH=
DIR="$(cd "$(dirname "$0")" && pwd)"

if [ -n "${BLOOD:-}" ]; then
  BLOOD_BIN="$BLOOD"
elif command -v blood >/dev/null 2>&1; then
  BLOOD_BIN="blood"
elif [ -x "$HOME/.blood/toolchains/v0.0.28/blood" ]; then
  BLOOD_BIN="$HOME/.blood/toolchains/v0.0.28/blood"
else
  BLOOD_BIN="blood"
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "FAIL: curl is required for experiments/phonema/check.sh" >&2
  exit 1
fi

NEED_BUILD=0
if [ ! -x "$DIR/dist/phonema-demo" ] || [ ! -f "$DIR/dist/web/index.html" ]; then
  NEED_BUILD=1
else
  for src in "$DIR"/*.blood "$DIR"/package.lock "$DIR"/web/*; do
    if [ "$src" -nt "$DIR/dist/phonema-demo" ]; then
      NEED_BUILD=1
      break
    fi
  done
fi

if [ "$NEED_BUILD" -eq 1 ]; then
  "$DIR/build.sh"
fi

echo "==> Running Blood unit tests (no model required)"
(cd "$DIR" && BLOOD_TOOLCHAIN=local "$BLOOD_BIN" test)

echo "==> Checking explicit missing --model error"
if "$DIR/dist/phonema-demo" --model "/nonexistent/phonema-missing.bin" >/dev/null 2>&1; then
  echo "FAIL: expected non-zero exit for nonexistent --model path" >&2
  exit 1
fi

PORT="${PHONEMA_CHECK_PORT:-14619}"
TMP="$(mktemp -d)"
RUN_DIR="$TMP/run"
mkdir -p "$RUN_DIR"
SERVER_PID=""
cleanup() {
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  rm -rf "$TMP"
}
trap cleanup EXIT

echo "==> Starting local server without a model on 127.0.0.1:$PORT"
(cd "$RUN_DIR" && exec "$DIR/dist/phonema-demo" --port "$PORT") >"$TMP/server.log" 2>&1 &
SERVER_PID=$!

READY=0
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://127.0.0.1:$PORT/api/status" >"$TMP/status.json" 2>/dev/null; then
    READY=1
    break
  fi
  sleep 1
done
if [ "$READY" -ne 1 ]; then
  echo "FAIL: server did not start on 127.0.0.1:$PORT" >&2
  cat "$TMP/server.log" >&2
  exit 1
fi

# Generate fixtures in $TMP with POSIX printf + dd (zero Python dependency, never in repo).
# 1. Valid 1-second 16 kHz mono PCM16 WAV (44-byte header + 32,000 zero bytes; 36+32000=0x7d24, 32000=0x7d00).
{
  printf 'RIFF\044\175\000\000WAVEfmt \020\000\000\000\001\000\001\000\200\076\000\000\000\175\000\000\002\000\020\000data\000\175\000\000'
  dd if=/dev/zero bs=32000 count=1 2>/dev/null
} >"$TMP/valid_1s.wav"

# 2. Invalid non-audio payload (PNG signature)
printf '\211PNG\015\012\032\012not-audio-bytes' >"$TMP/not_audio.png"

# 3. Oversized 31-second raw 16 kHz mono f32 PCM clip (1,984,000 bytes > 30s limit)
dd if=/dev/zero bs=64000 count=31 of="$TMP/too_long.f32" 2>/dev/null

# 4. Oversized 13 MB payload (> 12 MB HTTP max_body limit)
dd if=/dev/zero bs=1048576 count=13 of="$TMP/too_big.bin" 2>/dev/null

echo "==> Checking GET / (editable dir=auto textarea + strict CSP + no Send button)"
curl -fsS -D "$TMP/index.headers" "http://127.0.0.1:$PORT/" >"$TMP/index.html"
grep -q '<textarea' "$TMP/index.html"
grep -q 'id="prompt-box"' "$TMP/index.html"
grep -q 'dir="auto"' "$TMP/index.html"
if grep -qiE 'readonly|disabled.*prompt-box|prompt-box.*disabled' "$TMP/index.html"; then
  echo "FAIL: prompt-box must be editable" >&2; exit 1
fi
if grep -qiE '>send<|<form[^>]*action=' "$TMP/index.html"; then
  echo "FAIL: demo page must not have a Send button or form action" >&2; exit 1
fi
grep -qi "content-security-policy:.*default-src 'self'" "$TMP/index.headers"
grep -qi "content-security-policy:.*frame-ancestors 'none'" "$TMP/index.headers"

echo "==> Checking GET /api/status without a model (and localhost Host acceptance)"
grep -q '"ready":false' "$TMP/status.json"
grep -q 'download-model.sh' "$TMP/status.json"
grep -q '"code":"en"' "$TMP/status.json"
grep -q '"code":"he"' "$TMP/status.json"
curl -fsS -D "$TMP/status.headers" -o /dev/null "http://127.0.0.1:$PORT/api/status"
grep -qi "content-type:.*application/json; charset=utf-8" "$TMP/status.headers"
CODE=$(curl -sS -o /dev/null -w '%{http_code}' -H "Host: localhost:$PORT" "http://127.0.0.1:$PORT/api/status")
[ "$CODE" = "200" ] || { echo "FAIL: expected 200 for Host: localhost:$PORT, got $CODE"; exit 1; }

echo "==> Checking POST /api/check-clip with valid 1s WAV"
CODE=$(curl -sS -o "$TMP/check.json" -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/check-clip" \
  -H "Content-Type: audio/wav" \
  -H "x-phonema-demo: 1" \
  --data-binary "@$TMP/valid_1s.wav")
[ "$CODE" = "200" ] || { echo "FAIL: expected 200 on valid WAV, got $CODE"; cat "$TMP/check.json"; exit 1; }
grep -q '"samples":16000' "$TMP/check.json"
grep -q '"duration_ms":1000' "$TMP/check.json"

echo "==> Checking POST /api/transcribe without a model returns 503 missing_model"
CODE=$(curl -sS -D "$TMP/missing.headers" -o "$TMP/missing.json" -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/transcribe?lang=en&timestamps=0" \
  -H "Content-Type: audio/wav" \
  -H "x-phonema-demo: 1" \
  --data-binary "@$TMP/valid_1s.wav")
[ "$CODE" = "503" ] || { echo "FAIL: expected 503 when no model loaded, got $CODE"; cat "$TMP/missing.json"; exit 1; }
grep -q '"code":"missing_model"' "$TMP/missing.json"
grep -qi "content-type:.*application/json; charset=utf-8" "$TMP/missing.headers"

echo "==> Checking POST /api/transcribe rejects wrong format (400), >30s clip (400), and >12 MB body (413)"
CODE=$(curl -sS -o "$TMP/badfmt.json" -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/transcribe?lang=en" \
  -H "Content-Type: image/png" \
  -H "x-phonema-demo: 1" \
  --data-binary "@$TMP/not_audio.png")
[ "$CODE" = "400" ] || { echo "FAIL: expected 400 on PNG input, got $CODE"; cat "$TMP/badfmt.json"; exit 1; }
grep -q '"code":"invalid_audio"' "$TMP/badfmt.json"

CODE=$(curl -sS -o "$TMP/long.json" -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/transcribe?lang=en" \
  -H "Content-Type: application/x-phonema-pcm-f32" \
  -H "x-phonema-demo: 1" \
  --data-binary "@$TMP/too_long.f32")
[ "$CODE" = "400" ] || { echo "FAIL: expected 400 on 31s clip, got $CODE"; cat "$TMP/long.json"; exit 1; }
grep -q 'limit is 30s' "$TMP/long.json"

CODE=$(curl -sS -o /dev/null -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/transcribe?lang=en" \
  -H "Content-Type: application/x-phonema-pcm-f32" \
  -H "x-phonema-demo: 1" \
  --data-binary "@$TMP/too_big.bin")
[ "$CODE" = "413" ] || { echo "FAIL: expected 413 on 13 MB payload, got $CODE"; exit 1; }

echo "==> Checking CSRF header, Origin, Sec-Fetch-Site, and Host guards return 403"
for route in /api/check-clip /api/transcribe; do
  CODE=$(curl -sS -o /dev/null -w '%{http_code}' \
    -X POST "http://127.0.0.1:$PORT$route" \
    -H "Content-Type: audio/wav" \
    --data-binary "@$TMP/valid_1s.wav")
  [ "$CODE" = "403" ] || { echo "FAIL: expected 403 without x-phonema-demo on $route, got $CODE"; exit 1; }
done

CODE=$(curl -sS -o /dev/null -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/transcribe" \
  -H "Content-Type: audio/wav" \
  -H "x-phonema-demo;" \
  --data-binary "@$TMP/valid_1s.wav")
[ "$CODE" = "403" ] || { echo "FAIL: expected 403 with empty x-phonema-demo header, got $CODE"; exit 1; }

CODE=$(curl -sS -o /dev/null -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/transcribe" \
  -H "Content-Type: audio/wav" \
  -H "x-phonema-demo: 1" \
  -H "Origin: https://evil.example" \
  --data-binary "@$TMP/valid_1s.wav")
[ "$CODE" = "403" ] || { echo "FAIL: expected 403 on cross-origin Origin header, got $CODE"; exit 1; }

CODE=$(curl -sS -o /dev/null -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/transcribe" \
  -H "Content-Type: audio/wav" \
  -H "x-phonema-demo: 1" \
  -H "Sec-Fetch-Site: same-site" \
  --data-binary "@$TMP/valid_1s.wav")
[ "$CODE" = "403" ] || { echo "FAIL: expected 403 on Sec-Fetch-Site: same-site, got $CODE"; exit 1; }

for bad_host in "evil.example:$PORT" "127.0.0.1.evil.com:$PORT"; do
  CODE=$(curl -sS -o /dev/null -w '%{http_code}' \
    -H "Host: $bad_host" \
    "http://127.0.0.1:$PORT/api/status")
  [ "$CODE" = "403" ] || { echo "FAIL: expected 403 on Host: $bad_host, got $CODE"; exit 1; }
done

echo "==> Checking zero files were written to disk in server working dir"
WRITTEN="$(ls -A "$RUN_DIR")"
if [ -n "$WRITTEN" ]; then
  echo "FAIL: server wrote files to disk: $WRITTEN" >&2
  exit 1
fi

echo "PASS: all no-model checks passed on 127.0.0.1:$PORT"
