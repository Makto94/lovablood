# Contributing

Found something broken, or have an idea? [Open an issue](https://github.com/adirbenyossef/lovablood/issues/new/choose): there is [a form for each](.github/ISSUE_TEMPLATE). A security problem goes [through a private report](SECURITY.md) instead.

To change something yourself:

1. Set up as in the [README](README.md), and run `scripts/check.sh`.
2. Change one thing. The table shows where.
3. Run `scripts/check.sh` again and open a pull request. [Its template](.github/pull_request_template.md) asks what a person will notice, and which checks ran.

| You want to | Start at |
|---|---|
| Change the interface | `studio/screens.blood`, `studio/web/style.css` |
| Add an AI provider with an OpenAI-compatible API | One line in `providers()` in `cli/provider.blood` |
| Teach models to write better apps | `prompts/guide.md` |
| Give models a new tool | `tools()` and `use_tool()` in `cli/agent.blood` |
| Show how something is done in an app | A folder in `examples/`, a line in its `README.md` and in `studio/examples.blood`, a step in `tests/examples.mjs`, and its picture, made by `tests/example_pictures.mjs` |
| Let outside agents do something new | `offers()` and `use_offer()` in `cli/mcp.blood`, and the table in `docs/agents.md` |
| Add an element every app can use | `vein/view.blood` |
| Add what every new project starts with | `starter/` |

The browser and harness tests need Node 22 and Playwright. They use a scripted stand-in for a model, so they cost nothing and need no key.

`scripts/measure.mjs` is different: it builds ten apps with a real model and [measures how often that works](docs/measure.md). It uses your tokens, so no check runs it.
