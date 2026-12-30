#!/bin/sh
# Checks, tests, and builds the standalone Phonema voice-to-prompt demo.
# Needs Blood 0.0.28 (https://blood-lang.org) and clang 16+. No model or AI key is needed.
set -eu
CDPATH=
DIR="$(cd "$(dirname "$0")" && pwd)"

if [ -n "${BLOOD:-}" ]; then
  BLOOD_BIN="$BLOOD"
elif [ -x "$HOME/.blood/toolchains/v0.0.28/blood" ]; then
  BLOOD_BIN="$HOME/.blood/toolchains/v0.0.28/blood"
elif command -v blood >/dev/null 2>&1; then
  BLOOD_BIN="blood"
else
  BLOOD_BIN="blood"
fi

cd "$DIR"
if [ "${BLOOD_OFFLINE:-0}" = "1" ]; then
  BLOOD_TOOLCHAIN=local "$BLOOD_BIN" pkg fetch --offline
else
  BLOOD_TOOLCHAIN=local "$BLOOD_BIN" pkg fetch
fi
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" check --all-errors
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" test

STAGE="$DIR/dist.tmp"
rm -rf "$STAGE"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE"
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" build --release -o "$STAGE/phonema-demo"
cp -R "$DIR/web" "$STAGE/web"
rm -rf "$DIR/dist"
mv "$STAGE" "$DIR/dist"
trap - EXIT

echo "PASS: experiments/phonema checked, tested, and built into experiments/phonema/dist/phonema-demo"
echo "Start without a model: ./experiments/phonema/dist/phonema-demo"
echo "Start with a model:    ./experiments/phonema/dist/phonema-demo --model PATH"
