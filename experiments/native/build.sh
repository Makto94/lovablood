#!/bin/sh
# Stages untouched examples/tip-splitter/app.blood + vein/ + experiments/native/native/,
# runs blood check & test, and builds experiments/native/dist/tip-splitter.
# Needs Blood 0.0.28 plus the platform's native UI toolchain (see Blood's pkg/ui README).
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/../.." && pwd)"
BLOOD=${BLOOD:-blood}
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$STAGE/app" "$DIR/dist"
cp -R "$ROOT/vein" "$STAGE/vein"
cp "$ROOT/starter/app/package.blood" "$STAGE/app/package.blood"
cp "$ROOT/examples/tip-splitter/app.blood" "$STAGE/app/app.blood"
cp "$ROOT/examples/tip-splitter/app_tests.blood" "$STAGE/app/app_tests.blood"
cp -R "$DIR/native" "$STAGE/native"
if [ -f "$DIR/package.lock" ]; then
    cp "$DIR/package.lock" "$STAGE/package.lock"
fi

cat > "$STAGE/workspace.blood" <<'EOF'
Workspace {
    members: ["vein", "app", "native"]
    toolchain: "0.0.28"
}
EOF

cd "$STAGE"
"$BLOOD" --version
if [ -f package.lock ]; then
    "$BLOOD" pkg fetch
else
    "$BLOOD" pkg lock
fi
"$BLOOD" check
"$BLOOD" test --engine native
"$BLOOD" build --release native -o "$DIR/dist/tip-splitter"

echo "PASS: built $DIR/dist/tip-splitter"
echo "Run it with: $DIR/dist/tip-splitter"
