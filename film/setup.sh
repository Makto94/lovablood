#!/usr/bin/env bash
# Fetches the pinned Bloodshot, adds the film to it and builds target/launch.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
sha=ad6a0db4df4c384f79a16b1271953ff688680204
dir="${BLOODSHOT_DIR:-$here/../dist/bloodshot}"

if [ ! -d "$dir/.git" ]; then
    mkdir -p "$dir"
    git -C "$dir" init -q
    git -C "$dir" remote add origin https://github.com/anomalyco/bloodshot
    git -C "$dir" fetch -q --depth 1 origin "$sha"
    git -C "$dir" checkout -q FETCH_HEAD
fi
cd "$dir"
if [ "$(git rev-parse HEAD)" != "$sha" ]; then echo "$dir is not at Bloodshot $sha" >&2; exit 1; fi
if git apply --check "$here/bloodshot-linux-tracer.patch" 2>/dev/null; then git apply "$here/bloodshot-linux-tracer.patch"; fi

film=src/examples/studies/launch
mkdir -p "$film/fonts"
cp "$here"/launch/*.blood "$film/"
cp "$here"/launch/fonts/* "$film/fonts/"

if [ "$(uname)" = Linux ]; then export BLOOD_CC="${BLOOD_CC:-$here/cc.sh}"; fi
[ -d .toolchain ] || ./scripts/bloodshot setup
./scripts/bloodshot build launch
echo "Built $dir/target/launch"
