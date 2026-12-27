# For coding agents

Read `docs/architecture.md` first. It says where everything is and why.

- Build: `scripts/build.sh`. Check: `scripts/check.sh`. Both need Blood 0.0.25 exactly; `scripts/install-blood.sh` installs it.
- The compiler is the authority on Blood. Use `blood show NAME`, `blood map --sig 'std.text.*'` and `blood guide TOPIC` instead of guessing.
- Lovablood and the apps it makes are Blood. The only JavaScript that ships is `vein/host.js`, and no app logic goes there. `tests/*.mjs` is for development only.
- `studio/web/web.blood` is generated from `starter/web` by the build. Change it there.
- State has one home: a project's git history and its `.lovablood/` folder. Don't add a second one.
- Whatever a model or an app wrote is untrusted. It is compiled only through `blood_in` in `cli/machine.blood`.
- Keys never go into arguments, logs, prompts or project files.
- A new rule comes with a test that fails without it. Don't claim support that nobody has run: update `docs/support.md`.
