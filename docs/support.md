# What works

Checked on 2026-12-27 with Blood 0.0.25 on Ubuntu x86-64.

## Verified by running it

| | How |
|---|---|
| Build, repair, plan, stop, restore, edit a file, edit a text | `tests/harness.mjs`, with a scripted model |
| Anthropic and OpenAI-compatible request formats | The same, against a stand-in server |
| Claude Code through `claude -p` | `tests/claude_code.mjs`: the real program 2.1.358, against a stand-in API |
| The interface, the preview, selecting, phone width | `tests/browser.mjs`, in Chromium |
| Questions that don't stop the work, and the timeline | `tests/question.mjs`, with a scripted model |
| Attached pictures, PDFs and text files | `tests/files.mjs`, and through the real Claude Code in `tests/claude_code.mjs`. A PDF needs Claude Code or Anthropic. An attached picture shows the model what you want; it can't be placed inside the app yet |
| The Files screen, speech, Share, and opening someone's project file | `tests/share.mjs`. Speech uses the browser's own recognition, played by a stand-in there; Firefox has none, so the button is hidden |
| Lovablood in Docker, without extra privileges | By hand on Linux: started, and built the Duel example |
| An exported project builds and runs without Lovablood, and keeps data in SQLite | `tests/harness.mjs` |
| Publish, a refusal, and taking offline | `tests/publish.mjs`, with a stand-in for `gcloud` |
| The published container | Built from its `Dockerfile` and run by hand with a read-only disk and 256 MB of memory |
| Lovablood builds on a clean Ubuntu 24.04 | By hand, in a container |
| `install.sh`: install, update, uninstall, and what it says when something is missing | By hand: on a clean Ubuntu 24.04 container, and through Docker on Linux with stand-ins for a Mac's `uname` and `open` |

The Duel example takes 6 to 8 seconds from the click to a running app. The program is 1.3 MB.

## Not verified

- **No real model has built an app with it yet.** The loop is proven; how good the apps are is not.
- **Publishing has not reached the real Google Cloud yet.**
- **Intel Macs.** Blood has no compiler for them. `scripts/docker.sh` runs Lovablood in Linux instead. The image was built and used on Linux x86-64, the same processor type, but not yet inside Docker Desktop on a Mac.
- **`install.sh` on a real Mac.** Only the stand-ins above, and its syntax in the Mac's old Bash 3.2.
- **macOS without Docker.** The code is there, including a `sandbox-exec` sandbox, but nobody has run it on a Mac.
- OpenAI, Gemini, OpenRouter and Ollama have not been called for real.

## Known limits

- Web apps only. No accounts, server-side functions or shared databases in generated apps yet.
- Saved data in the preview lasts until a reload. An app you run yourself has one set of data and no sign-in. A published app keeps what a visitor saves in that visitor's browser.
- Only projects made with Lovablood can be opened from a file. Other code can't be imported yet.
- Each project uses about 200 MB for the compiler's cache.

## What Blood gives us

| Capability | State in Blood 0.0.25 | In Lovablood |
|---|---|---|
| WebAssembly, HTTP server, SQLite, JSON | Native | Used |
| MCP | Native package | A small server of our own for now |
| PostgreSQL, WebSockets, SSE, JWT | Native packages | Not used yet |
| Native desktop UI | Native; Linux needs Vulkan and Clang 19 | Planned |
| Browser UI on a canvas | Preview | Not used, see [decisions](architecture.md#decisions) |
| iOS, Android | Cross-compiled libraries only | Not planned yet |
| Windows | Experimental | Not supported |
| TLS and cryptography | Unaudited | Left to curl |
| Package registry | Missing; packages come from git tags | |
