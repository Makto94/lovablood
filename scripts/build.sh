#!/bin/sh
# Builds everything into dist/: the program, and the files it uses in dist/share.
set -eu
# Blood refuses a cache that others can write to.
umask 022
cd "$(dirname "$0")/.."
VERSION=0.0.25
BLOOD=${BLOOD:-"$HOME/.blood/toolchains/v$VERSION/blood"}
[ -x "$BLOOD" ] || { echo "Blood $VERSION is missing. Run scripts/install-blood.sh first." >&2; exit 1; }
export BLOOD_TOOLCHAIN=local
"$BLOOD" pkg fetch

# The interface uses the same browser glue as every app, with its own package name.
for f in web smoke_tests; do sed 's/app\./studio./g' "starter/web/$f.blood" > "studio/web/$f.blood"; done

mkdir -p dist/share/studio dist/share/vein dist/share/demo
"$BLOOD" build web --cdylib --target wasm32-unknown-unknown -o dist/share/studio/app.wasm
"$BLOOD" build cli -o dist/lovablood
cp studio/web/style.css studio/web/hanken-grotesk* studio/web/duel.png dist/share/studio/
cp vein/*.blood vein/host.js dist/share/vein/
cp demo/* dist/share/demo/
cp prompts/guide.md dist/share/
rm -rf dist/share/starter && cp -r starter dist/share/starter && rm -rf dist/share/starter/vein dist/share/starter/.db

# Compiles the blank app once, so that a new project's first build is quick.
if [ ! -d dist/share/seed-db ]; then
  HOLD=$(mktemp -d)
  LOVABLOOD_HOME="$HOLD" ./dist/lovablood warm && mv "$HOLD/seed/.lovablood/db" dist/share/seed-db || echo "No warm cache: first builds will be slower." >&2
  rm -rf "$HOLD"
fi
echo "Built dist/lovablood"
