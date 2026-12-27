# Contributing

1. Set up as in the [README](README.md), and run `scripts/check.sh`.
2. Change one thing. The table shows where.
3. Run `scripts/check.sh` again and open a pull request that says what a person will notice.

| You want to | Start at |
|---|---|
| Change the interface | `studio/screens.blood`, `studio/web/style.css` |
| Add an AI provider with an OpenAI-compatible API | One line in `providers()` in `cli/provider.blood` |
| Teach models to write better apps | `prompts/guide.md` |
| Give models a new tool | `tools()` and `use_tool()` in `cli/agent.blood` |
| Show how something is done in an app | A folder in `examples/`, a line in its `README.md`, and a step in `tests/examples.mjs` |
| Let outside agents do something new | `offers()` and `use_offer()` in `cli/mcp.blood`, and the table in `docs/agents.md` |
| Add an element every app can use | `vein/view.blood` |
| Add what every new project starts with | `starter/` |

The browser and harness tests need Node 22 and Playwright. They use a scripted stand-in for a model, so they cost nothing and need no key.
