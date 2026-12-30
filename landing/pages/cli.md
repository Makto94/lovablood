# Lovablood CLI

The [installer](/developers) puts one command on your computer, `lob`. `lovablood` does the same, and is the only name if your computer already had another `lob`.

| Command | What it does |
|---|---|
| `lob` | Starts Lovablood on <http://localhost:4600> |
| `lob stop` | Stops it |
| `lob claude` | Signs in to Claude Code |
| `lob gcloud` | Signs in to Google Cloud, only for publishing |
| `lob mcp` | Lets an AI agent use it, as an [MCP server](/mcp) |
| `lob use` | The same tools as commands, one at a time |
| `lob doctor` | Finds what is wrong, and says how to fix it |
| `lob version` | Says which version this is |
| `lob update` | Gets the newest release, or the newest code while there is none |
| `lob uninstall` | Removes it and keeps your projects |

## Tools from a shell

Everything an agent can do over MCP is also a command. Lovablood has to be running.

    lovablood use                                         # all tools
    lovablood use create_app '{"name": "Tip splitter"}'
    lovablood use change_app - < change.json              # long input from a file

The exit code is 0 when it worked. [What each tool does](/docs/agents#tools).

## Install

    curl -fsSL https://lovablood.dev/install.sh | bash

For a branch, a tag or a commit instead of the newest release, name it in `LOVABLOOD_REF`:

    LOVABLOOD_REF=main lob update

A copy that is newer than the newest release isn't moved back to it. `lob update` says so, builds the same copy again, and shows how to take the release.

With Node 18 or newer, [the npm package](https://www.npmjs.com/package/lovablood) runs the same installer, and then every command above:

    npx lovablood install
    npx lovablood

It isn't on PyPI or Homebrew yet.
