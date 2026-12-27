---
name: set-up-lovablood
description: Installs Lovablood, the open-source AI app builder that runs on the person's own computer, connects this agent to its MCP server, and fixes an installation that doesn't start. Use when someone asks to set up, install, connect, update or repair Lovablood or lovablood.dev.
license: MIT
---

# Set up Lovablood

You need to run commands on the person's computer. If you can't, give them the line in step 2 and stop there. No key and no account is needed.

1. **Look first.** If `~/.local/bin/lovablood version` answers, it is installed: go to step 3.
   A Mac needs Docker Desktop, installed and opened once by the person. Linux needs `git perl pgrep clang wasm-ld bwrap`; on Ubuntu and Debian the installer gets them with `sudo apt-get`, so if `sudo -n true` fails, ask the person to run step 2 in their own terminal. Windows works only inside WSL.
2. **Install.** Say what you are about to run and that it writes to `~/.local`, to one PATH line in the shell's startup file, and on Linux to `~/.blood`. Wait for a yes.

       curl -fsSL https://lovablood.dev/install.sh | bash

   It can take more than ten minutes the first time. Run it in the background with its output in a file. It ends with "Lovablood is ready"; if it fails, its last lines say what to do.
3. **Start.** On a Mac the installer did that. On Linux:

       nohup ~/.local/bin/lovablood >/tmp/lovablood.log 2>&1 &

   Then http://localhost:4600 answers.
4. **Connect yourself.** For Claude Code:

       claude mcp add --scope user lovablood -- ~/.local/bin/lovablood mcp

   Other clients run `/full/path/to/.local/bin/lovablood mcp` as a stdio MCP server. The tools may appear only after the client restarts. Until then, `~/.local/bin/lovablood use` lists the same tools as commands.
5. **Check.** `~/.local/bin/lovablood use list_apps '{}'` answers with the apps and what is still missing.

When anything fails, run `~/.local/bin/lovablood doctor`. It says what is wrong and how to fix it. `lovablood update` gets the newest version.

Never ask for a key or a password in the conversation: the person types those in the studio.

The longer version is at https://lovablood.dev/llms.txt.
