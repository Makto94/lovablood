# For coding agents

This file is for working on Lovablood itself. To build apps with it, read `docs/agents.md`.

Read `docs/architecture.md` first. It says where everything is and why.

- Build: `scripts/build.sh`. Check: `scripts/check.sh`, which runs every suite in `tests/`, also a new one. Both need Blood 0.0.30 exactly; `scripts/install-blood.sh` installs it.
- The compiler is the authority on Blood. Use `blood show NAME`, `blood map --sig 'std.text.*'` and `blood guide TOPIC` instead of guessing.
- Lovablood and the apps it makes are Blood. The only JavaScript that ships is `vein/host.js`, and no app logic goes there. The website adds `landing/public/tools.js`, because Blood can't reach the browser's API for agents. The studio's preview adds Veintap's picker from `veintap/`, which never goes into an app. `tests/*.mjs` is for development only.
- `studio/web/web.blood` is generated from `starter/web` by the build. Change it there.
- State has one home: a project's git history and its `.lovablood/` folder. Don't add a second one.
- Whatever a model or an app wrote is untrusted. It is compiled only through `blood_in` in `cli/machine.blood`.
- What differs between an app and Lovablood's own source as a project is decided in `cli/kinds.blood`, not in the loop.
- Keys never go into arguments, logs, prompts or project files.
- What an outside agent can do is `offers()` in `cli/mcp.blood`, and `docs/agents.md` lists the same tools; `tests/mcp.mjs` compares them. A step that costs money, reaches other people or can't be undone goes through `cli/approvals.blood`.
- `docs/reference.md` is written by `node scripts/reference.mjs` from the comments in `vein/`. Run it after a change there. A change to the app API also belongs in `prompts/guide.md` and, if agents will trip over it, in `docs/mistakes.md`.
- What the finished code and look of an app are judged by is in `cli/polish.blood`. A rule there has to be right nearly every time, because each finding costs the person tokens.
- Every file in `tests/*.mjs` has a line `// In the Lab: ` that says after which changes the Lab runs it (`cli/suites.blood`). A new file of the source belongs in the line of the suite that uses it. `tests/cleanup.mjs` checks the form and the names.
- A new rule comes with a test that fails without it. Don't claim support that nobody has run: update `docs/support.md`.
- The version number is in `cli/version.blood`, and only `scripts/version.sh` changes it. What people will notice goes into `CHANGELOG.md`.
- lovablood.dev is built by `scripts/landing.sh`: the first page from `landing/app.blood`, the others from the Markdown files listed in `landing/pages.txt`. A new page goes in that list and in `landing/public/tools.js`; `tests/site.mjs` compares them. `landing/pages/index.md` and `skills/` repeat facts from the first page and from `llms.txt`, so change them together. `landing/public/oauth/client.json` tells other servers who Lovablood is. Its address is a client ID, `DOCUMENT` in `cli/oauth.blood`, and never changes.
