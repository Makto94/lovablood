#!/bin/sh
# Checks, tests, and builds the standalone Phonema voice-to-prompt demo.
# Needs Blood 0.0.25 (https://blood-lang.org) and clang 16+. No model or AI key is needed.
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"

if [ -n "${BLOOD:-}" ]; then
  BLOOD_BIN="$BLOOD"
elif [ -x "$HOME/.blood/toolchains/v0.0.25/blood" ]; then
  BLOOD_BIN="$HOME/.blood/toolchains/v0.0.25/blood"
else
  BLOOD_BIN="blood"
fi

cd "$DIR"
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" pkg fetch
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" check --all-errors
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" test

rm -rf "$DIR/dist"
mkdir -p "$DIR/dist"
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" build --release -o "$DIR/dist/phonema-demo"
cp -R "$DIR/web" "$DIR/dist/web"

echo "PASS: experiments/phonema checked, tested, and built into experiments/phonema/dist/phonema-demo"
echo "Start without a model: ./experiments/phonema/dist/phonema-demo"
echo "Start with a model:    ./experiments/phonema/dist/phonema-demo --model PATH"
