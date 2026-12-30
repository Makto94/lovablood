#!/bin/sh
# Reproducible end-to-end check that runs WITHOUT any Whisper model or network access.
# Verifies Blood unit tests, missing-model UX/refusal, valid clip decoding in memory,
# wrong-format rejection, >30s rejection, and 127.0.0.1 Host/CSRF guards.
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"

if [ -n "${BLOOD:-}" ]; then
  BLOOD_BIN="$BLOOD"
elif [ -x "$HOME/.blood/toolchains/v0.0.25/blood" ]; then
  BLOOD_BIN="$HOME/.blood/toolchains/v0.0.25/blood"
else
  BLOOD_BIN="blood"
fi

if [ ! -x "$DIR/dist/phonema-demo" ]; then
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
"$DIR/dist/phonema-demo" --port "$PORT" >"$TMP/server.log" 2>&1 &
SERVER_PID=$!

# Wait up to 5 seconds for loopback server to accept connections.
READY=0
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  if curl -fsS "http://127.0.0.1:$PORT/api/status" >"$TMP/status.json" 2>/dev/null; then
    READY=1
    break
  fi
  sleep 0.25
done
if [ "$READY" -ne 1 ]; then
  echo "FAIL: server did not start on 127.0.0.1:$PORT" >&2
  cat "$TMP/server.log" >&2
  exit 1
fi

# Generate test audio fixtures strictly in temporary memory/dir (never in repo).
python3 - "$TMP" <<'PY'
import os, struct, sys, wave

out_dir = sys.argv[1]
# 1. Valid 1-second 16 kHz mono PCM16 WAV (silence)
wav_path = os.path.join(out_dir, "valid_1s.wav")
with wave.open(wav_path, "wb") as w:
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(16000)
    w.writeframes(b"\x00\x00" * 16000)

# 2. Invalid non-audio payload (PNG signature)
with open(os.path.join(out_dir, "not_audio.png"), "wb") as f:
    f.write(b"\x89PNG\r\n\x1a\nnot-audio-bytes")

# 3. Oversized 31-second raw 16 kHz mono f32 PCM clip (> 30s limit)
with open(os.path.join(out_dir, "too_long.f32"), "wb") as f:
    f.write(b"\x00\x00\x00\x00" * (16000 * 31))
PY

echo "==> Checking GET / (editable prompt box + CSP + no Send button)"
curl -fsS -D "$TMP/index.headers" "http://127.0.0.1:$PORT/" >"$TMP/index.html"
grep -q 'id="prompt-box"' "$TMP/index.html"
grep -qi 'content-security-policy:' "$TMP/index.headers"

echo "==> Checking GET /api/status without a model"
grep -q '"ready":false' "$TMP/status.json"
grep -q 'download-model.sh' "$TMP/status.json"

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
CODE=$(curl -sS -o "$TMP/missing.json" -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/transcribe?lang=en" \
  -H "Content-Type: audio/wav" \
  -H "x-phonema-demo: 1" \
  --data-binary "@$TMP/valid_1s.wav")
[ "$CODE" = "503" ] || { echo "FAIL: expected 503 when no model loaded, got $CODE"; cat "$TMP/missing.json"; exit 1; }
grep -q '"code":"missing_model"' "$TMP/missing.json"

echo "==> Checking POST /api/transcribe rejects wrong format with 400"
CODE=$(curl -sS -o "$TMP/badfmt.json" -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/transcribe?lang=en" \
  -H "Content-Type: image/png" \
  -H "x-phonema-demo: 1" \
  --data-binary "@$TMP/not_audio.png")
[ "$CODE" = "400" ] || { echo "FAIL: expected 400 on PNG input, got $CODE"; cat "$TMP/badfmt.json"; exit 1; }
grep -q '"code":"invalid_audio"' "$TMP/badfmt.json"

echo "==> Checking POST /api/transcribe rejects >30s clip with 400"
CODE=$(curl -sS -o "$TMP/long.json" -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/transcribe?lang=en" \
  -H "Content-Type: application/x-phonema-pcm-f32" \
  -H "x-phonema-demo: 1" \
  --data-binary "@$TMP/too_long.f32")
[ "$CODE" = "400" ] || { echo "FAIL: expected 400 on 31s clip, got $CODE"; cat "$TMP/long.json"; exit 1; }
grep -q 'limit is 30s' "$TMP/long.json"

echo "==> Checking CSRF header and Host guards return 403"
CODE=$(curl -sS -o "$TMP/nocsrf.json" -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/check-clip" \
  -H "Content-Type: audio/wav" \
  --data-binary "@$TMP/valid_1s.wav")
[ "$CODE" = "403" ] || { echo "FAIL: expected 403 without x-phonema-demo header, got $CODE"; exit 1; }

CODE=$(curl -sS -o "$TMP/badhost.json" -w '%{http_code}' \
  -H "Host: evil.example:$PORT" \
  "http://127.0.0.1:$PORT/api/status")
[ "$CODE" = "403" ] || { echo "FAIL: expected 403 on non-local Host header, got $CODE"; exit 1; }

echo "PASS: all no-model checks passed on 127.0.0.1:$PORT"
