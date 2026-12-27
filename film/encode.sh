#!/usr/bin/env bash
# encode.sh FRAMES OUT: frames d0.png to d1439.png plus score.wav become a 4K and a 1080p MP4.
set -euo pipefail
frames=$1 out=$2
for ((i = 0; i < 1440; i++)); do [ -s "$frames/d$i.png" ] || { echo "frame $i is missing" >&2; exit 1; }; done

# A trace of grain keeps the dark gradients from banding in 8 bits.
encode() {
    ffmpeg -v error -y -framerate 60 -start_number 0 -i "$frames/d%d.png" -i "$frames/score.wav" \
        -vf "scale=$1:flags=lanczos:out_color_matrix=bt709:out_range=tv,noise=alls=2:allf=t,format=yuv420p,setsar=1" \
        -c:v libx264 -preset "$2" -crf "$3" -profile:v high -g 60 \
        -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv \
        -c:a aac -b:a 320k -ar 48000 -t 24 -movflags +faststart "$4"
}
encode 3840:2160 medium 16 "$out/lovablood-launch-4k.mp4"
encode 1920:1080 slow 15 "$out/lovablood-launch-1080p.mp4"
ls -l "$out"/lovablood-launch-*.mp4
