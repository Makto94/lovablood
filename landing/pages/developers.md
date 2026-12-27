# Lovablood for developers

From nothing to a running app in the terminal. There is no account to open and no key to ask for: Lovablood runs on your computer, and so do its tools.

## 1. Install

    curl -fsSL https://lovablood.dev/install.sh | bash

On a Mac, install [Docker Desktop](https://www.docker.com/products/docker-desktop/) first. On Ubuntu and Debian it builds on your computer. The first time takes several minutes. [Read the script](https://github.com/adirbenyossef/lovablood/blob/main/install.sh) before you run it.

Then start it, if it isn't running yet, and leave it running:

    lob

The studio is at <http://localhost:4600>.

## 2. Make an app

    lovablood use create_app '{"name": "Tip splitter"}'

The answer has the app's id, `tip-splitter`, and its files. It already builds. To change it, put the new files in `change.json`:

```json
{
  "app": "tip-splitter",
  "summary": "Split a bill with a tip",
  "files": [{ "path": "app/app.blood", "content": "namespace app\n..." }]
}
```

    lovablood use change_app - < change.json

One call checks types and ownership, runs the tests, presses every control on the first screen and builds. You get a preview link, or the errors. A change that doesn't pass never replaces the version that works.

You don't have to write Blood yourself. Type what you want in the studio, or [connect your own agent](/mcp).

## 3. Try it safely

The preview is your sandbox. It runs only on your computer, with its own data and its own accounts, apart from a published app. Emails are not sent from it, and it uses Stripe's test key. Go back to any earlier version whenever you like.

## Where things are

- [API reference](/docs/reference): every function an app can call
- [Write an app](/docs/guide) and [example apps](/docs/examples)
- [MCP server](/mcp) and [CLI](/cli)
- [What a project contains](/docs/project): every app is a git repository that builds without Lovablood

## Work on Lovablood itself

The code is [on GitHub](https://github.com/adirbenyossef/lovablood), under the MIT license. [Contributing](https://github.com/adirbenyossef/lovablood/blob/main/CONTRIBUTING.md) says how to build and test it. Found a bug? [Open an issue](https://github.com/adirbenyossef/lovablood/issues).
