#!/bin/sh
# Builds everything into dist/: the program, and the files it uses in dist/share.
set -eu
# Blood refuses a cache that others can write to.
umask 022
cd "$(dirname "$0")/.."
sh scripts/compile.sh
sh scripts/pack.sh

# Compiles the blank app once, so that a new project's first build is quick.
if [ ! -d dist/share/seed-db/db ]; then
  rm -rf dist/share/seed-db && mkdir dist/share/seed-db
  HOLD=$(mktemp -d)
  LOVABLOOD_HOME="$HOLD" ./dist/lovablood warm && mv "$HOLD/seed/.lovablood/db" dist/share/seed-db/db && sh scripts/seed.sh dist/share/seed-db || echo "No warm cache: first builds will be slower." >&2
  rm -rf "$HOLD"
fi
echo "Built dist/lovablood"
