#!/bin/sh
set -eu

ROOT=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
NATIVE="$ROOT/experiments/native"
AURO_REV=6e3735774d34da41fa81566a0acfdad44a1c8b69
# Match experiments/native/native/package.blood.
APP_VERSION=0.1.0

if [ "$#" -gt 1 ]; then
    printf 'Usage: %s [output-directory]\n' "$0" >&2
    exit 2
fi
if [ "$(uname -sm)" != 'Linux x86_64' ]; then
    printf 'This experiment builds Linux x86_64 archives only.\n' >&2
    exit 2
fi
if ! command -v blood >/dev/null || ! blood --version | grep -Eq '^blood 0\.0\.28([[:space:]]|$)'; then
    printf 'Install Blood 0.0.28 and put blood on PATH.\n' >&2
    exit 2
fi

if [ ! -s "$HOME/.cache/auro/wgpu-native/lib/libwgpu_native.so" ]; then
    printf 'Install the wgpu-native v29 SDK as described in experiments/auro/README.md.\n' >&2
    exit 2
fi

DEST=${1:-"$NATIVE/dist"}
mkdir -p -- "$DEST"
DEST=$(CDPATH='' cd -- "$DEST" && pwd)
WORK=$(mktemp -d)
trap 'rm -rf -- "$WORK"' EXIT
AURO="$WORK/auro"
APP="$WORK/app"

# Keep Auro separate from the Lovablood workspace and pin what we run.
git init -q "$AURO"
git -C "$AURO" fetch -q --depth=1 https://github.com/pdl-clay/auro-blood.git "$AURO_REV"
git -C "$AURO" checkout -q --detach "$AURO_REV"

# Match the workspace assembled by experiments/native/build.sh.
mkdir -p "$APP/app"
cp -R "$ROOT/vein" "$NATIVE/native" "$APP/"
cp "$ROOT/starter/app/package.blood" "$ROOT/examples/tip-splitter/app.blood" "$APP/app/"
cp "$NATIVE/package.lock" "$APP/"
cat > "$APP/workspace.blood" <<'EOF'
Workspace {
    members: ["vein", "app", "native"]
    toolchain: "0.0.28"
}
EOF
(cd "$APP" && blood pkg fetch)
(cd "$AURO" && BLOOD_CPU=generic blood run auro_cli.main -- bundle "$APP" \
    --entry native_app.main --name tip-splitter --app-version "$APP_VERSION" --out "$WORK/out" --wgpu)

# Publish only finished archives; the temporary AppDir also holds build intermediates.
cp "$WORK/out/"*.tar.gz "$WORK/out/"*.tar.gz.blake3 "$DEST/"
printf 'Archives written to %s\n' "$DEST"
