#!/usr/bin/env bash
# Renders the film to dist/lovablood-launch-4k.mp4 and -1080p.mp4. Run setup.sh first.
# Stops and resumes: finished frames are kept in the Bloodshot checkout, under target/final.
#
# OIDN_LIB   path of libOpenImageDenoise.so.2 (https://github.com/RenderKit/oidn/releases)
# SPP        paths per pixel in the 3D shots (12)
# PYTHON     a Python with numpy and Pillow (python3)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
dir="${BLOODSHOT_DIR:-$here/../dist/bloodshot}"
out="$(mkdir -p "$here/../dist" && cd "$here/../dist" && pwd)"
export BLOODSHOT_TRACE="${BLOODSHOT_TRACE:-cpu}"
: "${OIDN_LIB:?set it to the path of libOpenImageDenoise.so.2}"
export OIDN_LIB
cd "$dir"
mkdir -p target/final

# shot FROM TO SPP SIZE [FLAGS]: frames [FROM, TO). SPP 0 marks flat type, which needs no denoiser.
shot() {
    local from=$1 to=$2 spp=$3 size=$4; shift 4
    local a b i list melt_from melt_to tmp
    for ((a = from; a < to; a += 30)); do
        b=$((a + 30 < to ? a + 30 : to)); list=()
        for ((i = a; i < b; i++)); do [ -s "target/final/d$i.png" ] || list+=("$i"); done
        [ ${#list[@]} -gt 0 ] || continue
        # Only frames 300 to 353 need the melting word modelled.
        melt_from=0; melt_to=0
        if ((b > 300 && a < 354)); then melt_from=$((a > 300 ? a - 300 : 0)); melt_to=$((b < 354 ? b - 300 : 54)); fi
        tmp="target/final/t$a"; mkdir -p "$tmp"
        BLOODSHOT_SPP=$((spp > 0 ? spp : 1)) ./target/launch --no-verify --match-render "$@" \
            --set smooth=0 --set melt_from=$melt_from --set melt_to=$melt_to \
            --size "$size" --scale 2 --stills "$tmp" --at "$(printf 'f%d,' "${list[@]}" | sed 's/,$//')" >"$tmp/log" 2>&1
        local pairs=()
        for i in "${list[@]}"; do pairs+=("$tmp/f$i.png" "target/final/d$i.png"); done
        if ((spp > 0)); then "${PYTHON:-python3}" "$here/denoise.py" "${pairs[@]}"
        else for i in "${list[@]}"; do mv "$tmp/f$i.png" "target/final/d$i.png"; done; fi
        rm -rf "$tmp"
        echo "frames $a to $((b - 1))"
    done
}

# The 3D shots are traced at 1080p and enlarged. Flat type and the end card are true 4K.
hd=1920x1080; uhd=3840x2160; spp="${SPP:-12}"
shot 0 150 "$spp" $hd
shot 150 180 0 $uhd
shot 180 390 "$spp" $hd
shot 390 420 0 $uhd
shot 420 960 "$spp" $hd
shot 960 1078 0 $uhd
# No motion blur while the prompt types: the caret steps, and blur would draw it twice.
shot 1078 1176 0 $uhd --shutter-samples 1
shot 1176 1230 0 $uhd
shot 1230 1440 8 $uhd

./target/launch --no-verify --audio-out target/final/score.wav
"$here/encode.sh" "$dir/target/final" "$out"
