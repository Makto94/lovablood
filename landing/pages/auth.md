# Signing in to Lovablood, for agents

There is nothing to sign in to. Lovablood has no accounts, no API keys and no server that holds anyone's data, so an agent never has to register or get a token from us.

## What you can use right away

- **This site:** every page, its Markdown copy and the [docs API](/api/) are public.
- **Lovablood on the person's computer:** the [MCP server](/mcp) and the `lovablood use` commands work without a key once Lovablood is [installed](/developers). They answer only on that computer.

## What only the person can give

- **A yes.** Publishing, taking an app offline, changing a published app's data and adding an automation wait until the person allows them in the studio, at <http://localhost:4600>. Ask with the tool, tell the person where to answer, and go on with other work. An unanswered request expires after a day.
- **Keys of other companies.** An AI provider's key, Resend, Stripe and an app's own secrets are typed by the person in the studio. Never ask for one in your conversation. You can see the names of secrets, not their values.
- **Sign-ins.** `lob claude` signs in to Claude Code and `lob gcloud` to Google Cloud, in the person's own terminal and browser.

## If something is refused

| What you see | What it means |
|---|---|
| Nothing answers at `http://localhost:4600` | Lovablood isn't running. Start it with `lob` |
| A tool says it waits for the person | Ask them to open the app in the studio and answer there |
| "No model is connected yet." | Only Lovablood's own AI needs a model. Write the app yourself with `change_app` |

Apps that people make with Lovablood can have accounts of their own. Those belong to the app and its owner, not to us.
