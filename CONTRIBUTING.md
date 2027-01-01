# Contributing

Found something broken, or have an idea? [Open an issue](https://github.com/adirbenyossef/lovablood/issues/new/choose): there is [a form for each](.github/ISSUE_TEMPLATE). A security problem goes [through a private report](SECURITY.md) instead.

To change something yourself:

1. Set up as in the [README](README.md), and run `scripts/check.sh`.
2. Change one thing. The table shows where.
3. Run `scripts/check.sh` again and open a pull request. [Its template](.github/pull_request_template.md) asks what a person will notice, and which checks ran. If people who use Lovablood will notice it, say so in [CHANGELOG.md](CHANGELOG.md) under the version that comes next.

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

The browser and harness tests need Node 22 and Playwright. On Ubuntu 24.04, `scripts/prepare.sh` installs Playwright in the tested version, and the rest of what the checks need. It asks for sudo. The tests use a scripted stand-in for a model, so they cost nothing and need no key. A line `// In the Lab: ` near the top of each says after which changes the Lab offers to run it.

GitHub runs the same `scripts/check.sh` for each pull request, in parts beside each other, and "All checks" is green only when every part is. To run one of those parts yourself: `scripts/check.sh code`, or `scripts/check.sh suites 2 5` for the second of five parts of the suites. A new file in `tests/` joins one of them by itself. `tests/claude_code.mjs` and `tests/codex.mjs` are skipped on GitHub, because Claude Code and Codex aren't installed there, so run them yourself after a change to how Lovablood works with either.

`scripts/measure.mjs` is different: it builds ten apps with a real model, uses each like a person would, and [measures how often that works](docs/measure.md). It uses your tokens, so no check runs it.

## A new release of Blood

[The workflow "Blood upgrade"](https://github.com/adirbenyossef/lovablood/actions/workflows/blood-upgrade.yml) looks for one each day. It uses [blood-transfuse](https://github.com/jramirez-codes/blood-transfuse), which tries the release on a copy, applies Blood's own migrations and opens a pull request from the branch `blood-transfuse/upgrade`. It never merges. What it can't do is left to a person:

1. On that branch, run `scripts/blood.sh 0.0.30` with the new number. The workflow only moves `workspace.blood` and the root lock, and this moves the rest: the starter, the site, the scripts and the Dockerfiles. Until then the checks fail.
2. Read the difference, and the advice in the pull request. A sentence about another program, such as Fleam in `docs/project.md`, may have to keep the old number.
3. Run `scripts/check.sh`, build the Docker image, and add a line to the changelog.

GitHub holds back the checks of a pull request that a workflow opened: a maintainer presses "Approve workflows to run". After someone else has pushed to the branch, the workflow leaves it alone until the pull request is merged or the branch deleted.

## Making a release

For maintainers. The installer and `lob update` take the newest release from the moment it is on GitHub.

1. On a branch, run `scripts/version.sh 0.2.0` with the new number. It changes `cli/version.blood`, where the number lives, and the copies that npm and the agent plugin need.
2. In [CHANGELOG.md](CHANGELOG.md), put the version and the date above what it brings, such as `## 0.2.0, 2027-01-31`. For the first release, also delete the sentence there that says the installer takes the newest code.
3. Run `scripts/check.sh`, and merge.
4. On GitHub, [draft a release](https://github.com/adirbenyossef/lovablood/releases/new) from that commit of `main`. The tag is `v` and the number, `v0.2.0`: the installer ignores any other form. Paste the version's part of the changelog, and publish it as the latest release, not as a pre-release.
5. Wait until [the workflow "Image"](https://github.com/adirbenyossef/lovablood/actions/workflows/image.yml) is done. It builds the release for both kinds of computer and publishes that as `ghcr.io/adirbenyossef/lovablood:0.2.0`. Until then, and if it fails, everyone with Docker builds the release on their own computer, as before.
   - The first time only: a new package can start out private, and then nobody else can download it. Open it from [your packages](https://github.com/adirbenyossef?tab=packages), and under Package settings, Change visibility, make it public. [GitHub doesn't let you take that back.](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)
   - Look at it as a stranger: `docker logout ghcr.io`, then `docker pull ghcr.io/adirbenyossef/lovablood:0.2.0`.
   - Never give an image to a release by hand, and don't add Claude Code to one: [it isn't ours to pass on](docs/architecture.md#decisions).
6. If `install.sh` changed since the site was last published, run `scripts/landing.sh` and publish `dist/landing` to `gh-pages`. Everyone installs with the copy there.
7. Install it with the line from the README, and see that `lob version` names the release. On a Mac, or with `--docker`, it says "Downloading the ready image".
8. The npm package is separate: `npm publish` in `npm/`.

To take a release back, delete it or make an older one the latest. The next `lob update` then goes back to that one, and says so.
