# Lovablood

**Vibe coding. With a little blood. 🩸**

Describe an app. Lovablood writes it in [Blood](https://blood-lang.org), type-checks it, tests it, builds it and runs it next to the conversation. It all happens on your machine, with the AI you already have. Lovablood itself is written in Blood too, interface included.

![The first screen](docs/images/home.png)
![An app being built](docs/images/workspace.png)

## Try it

    curl -fsSL https://lovablood.dev/install.sh | bash

On a Mac, Intel included, install [Docker Desktop](https://www.docker.com/products/docker-desktop/) first: Lovablood runs inside it. On Ubuntu and Debian the line builds it on your computer. [The script](install.sh) says what it changes.

    lob              # start it on http://localhost:4600
    lob stop         # stop it
    lob claude       # sign in to Claude Code in a terminal; the app can do it too
    lob gcloud       # sign in to Google Cloud, only if you want Publish
    lob doctor       # find what is wrong, and how to fix it
    lob version
    lob update       # get the newest version
    lob uninstall    # remove it and keep your projects

`lob` is short for `lovablood`, which works too.

The rest of this section is the same thing by hand.

### With Docker: any Mac, Intel included

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/), then:

    git clone https://github.com/adirbenyossef/lovablood && cd lovablood
    scripts/docker.sh            # the first time takes several minutes, then http://localhost:4600
    scripts/docker.sh claude     # sign in to Claude Code in a terminal; the app can do it too
    scripts/docker.sh gcloud     # sign in to Google Cloud, once, only if you want Publish

Your projects and sign-ins stay in a Docker volume on your computer. `scripts/docker.sh stop` stops it, and `scripts/docker.sh update` rebuilds it after a `git pull`.

### Without Docker

You need Linux, or macOS 15+ on Apple Silicon ([not tested there yet](docs/support.md)). Blood has no compiler for Intel Macs.

    # Ubuntu / Debian
    sudo apt install git curl perl procps clang lld bubblewrap tzdata
    # macOS
    xcode-select --install && brew install llvm lld

    git clone https://github.com/adirbenyossef/lovablood && cd lovablood
    scripts/install-blood.sh     # Blood 0.0.25, from Blood's own release
    scripts/build.sh
    dist/lovablood               # http://localhost:4600

No AI set up yet? Press **Duel example**. Its code is bundled, and everything after that is real: the checks, the tests, the build and the running app.

## Bring your own AI

| | What it uses |
|---|---|
| **Claude Code** | The `claude` on your computer and its sign-in. No key. In Docker it needs a sign-in of its own, which the app helps with |
| **Anthropic, OpenAI, Gemini, OpenRouter** | Your API key, from the environment or a private file |
| **Local model** | Ollama or any OpenAI-compatible server. The model must support tools |

## Use it from your own agent

Claude Code, Cursor, Codex and any other MCP client can do almost everything you can do here:

    claude mcp add --scope user lovablood -- ~/.local/bin/lovablood mcp

Nothing installed yet? Tell your agent: *"Set up lovablood.dev for me."*

Then ask: *"Make me a tip splitter with Lovablood."* The agent writes the app, Lovablood proves it, and you get a preview link. Publishing waits for your yes. [Setup for other clients, all tools and the limits](docs/agents.md) · [llms.txt](llms.txt)

## What makes it different

- **A change counts only when it is proven.** Every change must pass Blood's type and ownership checker, the app's tests, a test that presses every control on the first screen, and a build. If it doesn't, the model gets the errors. If it never does, you are back at the last working version.
- **It asks without stopping.** When an answer would change the app, you get a question with options. Work goes on with the best guess until you pick.
- **See everything it did.** Each request has a timeline of steps and checks, and the exact changes.
- **Point at it.** Select anything in the preview and say what should change, or edit its text directly without a model.
- **Show it what you mean.** Pick, paste or drop screenshots, sketches, PDFs and text files into the box.
- **One app, written once.** The same Blood code draws the page on the server and runs in the browser as WebAssembly. The only JavaScript is one [small file](vein/host.js) that never changes.
- **Tools from elsewhere.** Connect any MCP server, and the AI can use it while it builds. Only tools that say they just read are in use until you allow the rest.
- **Work on a schedule.** Plan a request for every hour, day or week, and it goes out by itself while Lovablood is open.
- **Apps that remember.** Accounts, tables with rules about who sees what, file uploads, and calls to other services with your secrets. It works the same in the preview, on your computer and in your cloud. See and change it all in the Database, Users, Storage and Secrets screens.
- **Publish to your own cloud.** One button puts the app on Google Cloud Run in your account, through your `gcloud` sign-in. Another takes it offline.
- **You own it.** Every project is an ordinary git repository. Export it and build it with `./build.sh`. It doesn't need Lovablood.
- **Untrusted by default.** App code is compiled and tested in a sandbox without network, your home folder or your keys.

Blood is pre-alpha and so is Lovablood. [What works and what doesn't](docs/support.md) is the honest list.

## Join in

[For AI agents](docs/agents.md) · [Example apps](examples/README.md) · [Every function](docs/reference.md) · [The studio](docs/studio.md) · [How it works](docs/architecture.md) · [What a project contains](docs/project.md) · [What's next](docs/plan.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

Lovablood is an independent project. It is not affiliated with Lovable, Blood or Anthropic.
