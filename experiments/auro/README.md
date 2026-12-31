# Auro-Blood packaging experiment

[Lovablood #112](https://github.com/adirbenyossef/lovablood/issues/112) packages the existing [native tip splitter](../native/README.md) for Linux x86_64. It uses the same `native_app.main` and the same [`app.blood`](../../examples/tip-splitter/app.blood). Auro-Blood is fetched at `1cdce0e0244063a8adedf5cbf32ce2acc37ec6de`; it is not vendored.

## Build from a fresh clone

On the **build** machine, install Blood **0.0.28** and make sure `clang` on `PATH` is **19 or newer**. On Ubuntu 24.04, the build used Git, Clang 19, GCC, pkg-config, and these development packages:

```sh
sudo apt-get install git clang-19 gcc pkg-config curl unzip ca-certificates \
  libwayland-dev libxcb1-dev libxkbcommon-dev libfreetype-dev \
  libharfbuzz-dev libfontconfig1-dev
```

If `clang-19` was installed under its versioned name only, put a `clang` link to it on `PATH` (for example, in your build container's `/usr/local/bin`).

Prepare the [wgpu-native v29.0.1.1 SDK](https://github.com/gfx-rs/wgpu-native/releases/tag/v29.0.1.1) once on that machine. This pins the exact x86_64 SDK used in the test:

```sh
(
  set -eu
  sdk=$(mktemp -d)
  trap 'rm -rf "$sdk"' EXIT
  cd "$sdk"
  curl -fLSs https://github.com/gfx-rs/wgpu-native/releases/download/v29.0.1.1/wgpu-linux-x86_64-release.zip -o wgpu.zip
  printf '%s  wgpu.zip\n' 95a4d90c071005a98d03eab348beaa6b07e16eb00d1dcdb9f8348f75eb97ec5a | sha256sum -c -
  unzip -q wgpu.zip 'include/webgpu/*.h' lib/libwgpu_native.so
  sudo install -Dm644 include/webgpu/webgpu.h /usr/local/include/webgpu/webgpu.h
  sudo install -Dm644 include/webgpu/wgpu.h /usr/local/include/webgpu/wgpu.h
  install -Dm644 lib/libwgpu_native.so "$HOME/.cache/auro/wgpu-native/lib/libwgpu_native.so"
)
```

Keep the SDK headers in the system include directory, **not** as regular files under `~/.cache/auro/wgpu-native/include/`. If `auro doctor --setup-gpu` already put a copy there, move that `include/` directory out of the cache or use a fresh build environment. Otherwise Clang finds the cache copy first and Blood's external-package header checks refuse it; Auro prints only `release build failed`. Auro still needs the library in its cache so `--wgpu` can bundle it.

From the clone, one command builds the archive and its BLAKE3 sidecar:

```sh
./experiments/auro/bundle.sh
```

The default output is `experiments/native/dist/`; pass a directory as the first argument to write elsewhere. The archive uses Auro's version (`tip-splitter-0.1.0-alpha.0-linux-x86_64.tar.gz`), not a version of the app. The command stages the native workspace in a temporary directory and fetches its locked dependencies.

## Run on another Linux computer

Transfer the `.tar.gz`, extract it, and run:

```sh
tar -xzf tip-splitter-0.1.0-alpha.0-linux-x86_64.tar.gz
./tip-splitter.AppDir/AppRun
```

The destination **does not need Blood, Clang, or a system-installed `wgpu-native`**. It does need a graphical session, a Vulkan loader and working Vulkan driver, and the distro's usual runtime libraries. On the Ubuntu guest, the binary used glibc, `libwayland-client0`, `libxcb1`, `libxkbcommon0`, `libfreetype6`, `libharfbuzz0b`, `libfontconfig1`, and their dependencies. The test setup used `mesa-vulkan-drivers` and DejaVu fonts. Xvfb and Openbox supplied the test display; they are not app dependencies on a regular desktop.

## What we tested

- **Build:** Ubuntu 24.04 x86_64, Clang 19.1.1, Blood 0.0.28 (`de7e0ab5`), wgpu-native 29.0.1.1. The archive was about 4.03 MB. `readelf` showed `$ORIGIN/../lib` in the executable's `RUNPATH`.
- **Run:** Fresh Ubuntu 24.04.5 LTS x86_64 QEMU/KVM guest, kernel `6.8.0-155-generic`, X11 via Xvfb, and Mesa lavapipe (software Vulkan, device `llvmpipe`, Mesa `25.2.8-0ubuntu0.24.04.5`, LLVM `20.1.2`). Only the archive was transferred. With Blood and system wgpu-native absent and no `LD_LIBRARY_PATH`, the process loaded `libwgpu_native.so` from the extracted AppDir. It also ran from an extraction path containing a space.
- **Interaction:** Typed `84.50`, clicked `25%`, and clicked `+` for three people. The native window showed **$35.21 each**, and the app saved the selected tip.

![Extracted tip splitter running in the clean Ubuntu guest, showing $35.21 each](tip-splitter-ubuntu.png)

## What this means for a desktop export

- **Works:** A one-command archive for an existing native Lovablood app, with its renderer library included and its app logic unchanged.
- **Not verified:** Hardware Vulkan, Wayland sessions, or other Linux distributions. This is a tarball, not an installer. It packages the existing native view; it does not translate a web view or implement unsupported browser operations.
- **Before a Studio export:** Lovablood needs a native view and host for the apps it offers to export, plus a repeatable build environment. Start with a supported Linux runtime baseline and a clean-machine smoke test. App versions and compiler diagnostics should come from the packaging workflow before offering it to non-developers.
