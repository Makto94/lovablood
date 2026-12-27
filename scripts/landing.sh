#!/bin/sh
# Tests and builds the page at lovablood.dev into dist/landing: static files that any web host can serve.
# The page is an app like any other, so it is put together from the starter's parts.
set -eu
cd "$(dirname "$0")/.."
VERSION=0.0.25
BLOOD=${BLOOD:-"$HOME/.blood/toolchains/v$VERSION/blood"}
[ -x "$BLOOD" ] || { echo "Blood $VERSION is missing. Run scripts/install-blood.sh first." >&2; exit 1; }
export BLOOD_TOOLCHAIN=local

SRC=dist/landing-src
OUT=$PWD/dist/landing
mkdir -p "$SRC/app"
rm -rf "$SRC/vein" "$SRC/web" "$SRC/page" "$OUT"
cp -r vein starter/web landing/page "$SRC/"
cp landing/workspace.blood "$SRC/"
cp starter/app/package.blood landing/*.blood "$SRC/app/"
rm "$SRC/app/workspace.blood"
cp -r landing/public "$OUT"
cp landing/style.css vein/host.js "$OUT/"

cd "$SRC"
"$BLOOD" test
"$BLOOD" build web --cdylib --target wasm32-unknown-unknown -o "$OUT/app.wasm"
"$BLOOD" build page -o page.bin
./page.bin > "$OUT/index.html"
echo "Built dist/landing. Look at it with: python3 -m http.server -d dist/landing"
