# Lovablood for AI agents

Your agent can do almost everything a person does in Lovablood: make an app, change it, see it proven, work with its data, export it and ask to publish it. It talks to Lovablood over [MCP](https://modelcontextprotocol.io), on your computer. No account, no key.

## Connect

[Install Lovablood](../README.md#try-it). Then, for Claude Code:

    claude mcp add lovablood -- ~/.local/bin/lovablood mcp

For Cursor, Claude Desktop, and other clients that take JSON, use the full path, because these apps often don't know your shell's `PATH`:

```json
{ "mcpServers": { "lovablood": { "command": "/Users/you/.local/bin/lovablood", "args": ["mcp"] } } }
```

For Codex, in `~/.codex/config.toml`:

```toml
[mcp_servers.lovablood]
command = "/Users/you/.local/bin/lovablood"
args = ["mcp"]
```

Built from source instead? The command is `dist/lovablood mcp`, or `scripts/docker.sh mcp` for Docker.

Now ask your agent: *"Make me a tip splitter with Lovablood."*

## An app in three calls

1. `blood_guide` teaches the agent how an app is written. Blood is a new language, so it should not guess.
2. `create_app` with `{"name": "Tip splitter"}` answers with the app's id and its files.
3. `change_app` writes files and proves them in one go:

```json
{
  "app": "tip-splitter",
  "summary": "Split a bill with a tip",
  "files": [
    { "path": "app/app.blood", "content": "namespace app\n..." },
    { "path": "app/style.css", "old": "color: gray", "new": "color: #222" }
  ]
}
```

It checks types and ownership, runs the tests, presses every control on the first screen, and builds. If all of that passes, the change is a new version, and the answer has the preview link. If not, the answer has the errors. The app stays at its last working version, and the files that didn't pass are kept aside, so the next `change_app` sends only the fix.

A site can have several pages with their own addresses, and descriptions for search engines and shared links. `blood_guide` shows how, under "Pages" and "Being found, and counting visits". The sitemap, `robots.txt` and the app's own `llms.txt` come by themselves.

## Tools

| Tool | What it does |
|---|---|
| `blood_guide` | How to write an app. With a topic: a page of the compiler's guide |
| `blood_lookup` | Real signatures and docs from the installed compiler |
| `list_apps` | All apps, the AI providers that are ready, and what this computer still needs |
| `create_app` | A new blank app that already builds |
| `read_app` | All files in `app/`, one file, or what a version changed |
| `change_app` | Write, check, test, build and record, in one call |
| `app_status` | Waits for work to end, then: preview link, versions, latest events, what waits for you |
| `ask_lovablood` | Hands the work to Lovablood's own AI, on your provider and at your cost |
| `stop_work` | Stops it and returns to the latest version |
| `restore_version` | Makes an old version the latest one |
| `export_app` | A `tar.gz` that builds without Lovablood |
| `app_data` | Tables, people and files of the preview or the published app, its daily visits, and names of secrets |
| `publish_app` | Asks you to put the app online in your own Google Cloud |
| `unpublish_app` | Asks you to take it offline |
| `automations` | Requests that go to Lovablood's AI on a schedule: every hour, day or week, and also at a time such as every Monday at 9:00 in your time zone |

A call answers within about 45 seconds. When work takes longer, it says so, and `app_status` waits for the rest.

## What waits for you

These steps cost money, reach other people or can't be undone, so an agent can only ask for them:

- publishing, and taking an app offline
- changing a published app's data
- adding an automation

The request appears as a question in that app in the studio, at <http://localhost:4600>. "Don't allow it" is already picked. One yes starts that one step once, exactly as it was asked, and an unanswered request expires after a day.

An agent never sees or sets the value of a secret or a provider's key. You type those in the studio, where you also add connectors.

This holds for an agent that has only these tools. An agent that can also run commands on your computer can do whatever you can, with or without Lovablood.

Reading a published app's data doesn't wait for you, and what is read goes to your agent's AI provider. Keep that in mind when the data is about other people.

## Good to know

- The studio opens with the agent if it isn't running, and closes with it. Set `LOVABLOOD_PORT` if port 4600 is taken.
- The agent's work shows up in the studio like any other request, with its name.
- Only one piece of work runs on an app at a time.
- Agents that work on an exported app without Lovablood find what they need in its `AGENTS.md`.
- The server speaks MCP `2026-07-28` and the older handshake from `2025-11-25` back to `2024-11-05`, on standard input and output only. Web clients that need a public address can't reach it.
