#!/bin/sh
# Checks that Veintap finds the true file, line and function of every element of "Where's the Sun?".
# VEINTAP is a checkout of https://github.com/Traves-Theberge/veintap. Needs Blood 0.0.25, clang, wasm-ld,
# Node.js and unzip. No AI key and no network are needed.
set -eu
DIR=$(cd "$(dirname "$0")" && pwd)
BLOOD=${BLOOD:-blood}
: "${VEINTAP:?Set VEINTAP to a checkout of Veintap}"
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

unzip -q "$DIR/../fleam/wheres-the-sun.zip" -d "$STAGE"
APP=$STAGE/where-s-the-sun
(cd "$APP" && find . -type f -exec sha256sum {} + | sort) > "$STAGE/before"

# The tool and the marked copy each get a workspace of their own, so the app itself is only read.
mkdir "$STAGE/tool" "$STAGE/marked"
cp -R "$DIR/place" "$VEINTAP/packages/index" "$VEINTAP/packages/embed" "$STAGE/tool/"
echo 'Workspace { members: ["place", "index", "embed"], toolchain: "0.0.25" }' > "$STAGE/tool/workspace.blood"
cp -R "$DIR/truth" "$APP/app" "$APP/vein" "$STAGE/marked/"
echo 'Workspace { members: ["truth", "app", "vein"], toolchain: "0.0.25" }' > "$STAGE/marked/workspace.blood"
node "$DIR/check.mjs" mark "$STAGE/marked/app/app.blood"

(cd "$STAGE/tool" && "$BLOOD" build place -o "$STAGE/place.bin")
(cd "$STAGE/marked" && "$BLOOD" build truth -o "$STAGE/truth.bin")
"$STAGE/truth.bin" > "$STAGE/pages.html"
node "$DIR/check.mjs" compare "$STAGE/pages.html" "$STAGE/place.bin" "$APP"

echo; "$STAGE/place.bin" "$APP" page top title
"$STAGE/place.bin" "$APP" page search find
"$STAGE/place.bin" "$APP" page board left detail why parts sun label

(cd "$APP" && find . -type f -exec sha256sum {} + | sort) > "$STAGE/after"
cmp "$STAGE/before" "$STAGE/after"
echo; echo "PASS: every element was found, and the app's files didn't change"
