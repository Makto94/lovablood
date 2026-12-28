# The launch film

24 seconds, 60 frames a second, 120 BPM. The picture, the liquid, the type and the score are Blood code, rendered with [Bloodshot](https://github.com/anomalyco/bloodshot). Nothing in it is stock.

The Lovablood mark is a drop with two tips. The film takes that literally: two drops meet, merge, ring, and settle as the mark.

| Time | What happens |
| --- | --- |
| 0.0 | A drop falls. **What.** **IF.** Then silence |
| 3.0 | **Lovable**, then **Blood**. They collide and melt into **Lovablood** |
| 7.0 | Two drops approach, touch at 9.5, and become the mark at 12.0 |
| 12.5 | The camera dives into it. **OPEN** and **SOURCE!** break the surface |
| 16.5 | **Ask your agent**, and the prompt types itself |
| 20.0 | The send button becomes the mark |

## Change it

| File | What it holds |
| --- | --- |
| `launch/clock.blood` | Every cue. Picture and sound both read it, so moving a cue moves both |
| `launch/titles.blood` | The flat type, and the prompt (`WORDS` in `clock.blood` holds its typing rhythm) |
| `launch/score.blood` | The score |
| `launch/drops.blood` | How the drops merge: a growing neck, then a drop's own oscillation, at constant volume |
| `launch/pool.blood` | The ripples around OPEN SOURCE! |
| `launch/melt.blood`, `launch/puff.blood` | The melting word, and flat shapes inflated into 3D |
| `launch/main.blood` | Shots, cameras, lights, materials |

The motion of the liquid is written from physics, not run as a general fluid solver.

## Render it

You need the [Bloodshot prerequisites](https://github.com/anomalyco/bloodshot/blob/dev/docs/setup.md), a full FFmpeg, Python with numpy and Pillow, and [Open Image Denoise 2.5](https://github.com/RenderKit/oidn/releases).

```sh
film/setup.sh                                                  # pinned Bloodshot, plus the film
cd dist/bloodshot
./target/launch --lint --shutter-samples 8                     # Bloodshot's checks: must print CLEAN
./target/launch --stills target/look --at f600 --size 1920x1080 --scale 2 --no-verify
cd ../..
OIDN_LIB=/path/to/libOpenImageDenoise.so.2 film/render.sh      # dist/lovablood-launch-4k.mp4 and -1080p.mp4
```

The full render takes a few hours on four CPU cores. It can be stopped and started again.

- After a change to motion, check the finished file for flashing with `./scripts/bloodshot qa --video FILE` in the Bloodshot checkout. Pale letters swept across black, and fast ripples, fail it. That is why the words arrive from the lens and the pool swells slowly.
- Rendered on Linux x86-64, on the CPU. Not tried on a Mac or a GPU.
- The 3D shots are traced at 1080p and enlarged for the 4K file. The flat type and the end card are true 4K.
- `bloodshot-linux-tracer.patch` changes one line of Bloodshot. Its Linux tracer accepts only 512 triangles in a mesh that changes shape; its documentation allows 4,194,304.

## Licences

The film is under the repository's MIT licence. The type is Hanken Grotesk, two fixed weights cut from the variable font, under the SIL Open Font License in `launch/fonts/OFL.txt`.
