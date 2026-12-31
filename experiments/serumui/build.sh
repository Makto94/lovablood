#!/bin/sh
# Checks, tests, and builds the SerumUI Vein experiment using this repo's `vein/` and `starter/`.
# Needs Blood 0.0.28 (https://blood-lang.org), clang 16+, and wasm-ld. No AI key is needed.
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/../.." && pwd)"
BLOOD=${BLOOD:-blood}
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

cp -R "$ROOT/starter/." "$STAGE/"
rm -rf "$STAGE/app"
cp -R "$DIR/app" "$STAGE/app"
cp -R "$ROOT/vein" "$STAGE/vein"

cd "$STAGE"
"$BLOOD" pkg fetch
"$BLOOD" check
"$BLOOD" test

rm -rf "$DIR/dist"
mkdir -p "$DIR/dist/public"
"$BLOOD" build web --cdylib --target wasm32-unknown-unknown -o "$DIR/dist/public/app.wasm"
"$BLOOD" build server -o "$DIR/dist/server"
cp "$STAGE/vein/host.js" "$STAGE/app/style.css" "$DIR/dist/public/"

echo "PASS: experiments/serumui checked, tested, and built into experiments/serumui/dist/"
echo "Start it with: cd experiments/serumui/dist && ./server 8080"
