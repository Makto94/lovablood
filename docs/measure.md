# How often does it work?

`scripts/measure.mjs` builds ten apps from nothing with a model you choose, and writes down what happened. The requests are always the same, from a tip calculator to an app with accounts and two tables. `node scripts/measure.mjs --list` shows them.

## Results

**No run with a real model has been recorded yet.** The script has been tested with a scripted model only, which says nothing about how good apps are.

## Run it

**It uses your own tokens,** and says so before it starts. The first real build on record took 411,035 tokens in and 34,602 out, for one small app. Ten apps, some of them larger, can take millions. No other script and no check runs it.

You need Node 22, this repository and a running Lovablood, also the one in Docker. Connect a model in Lovablood first: sign in to Claude Code, or add a key in the model menu. The script never sees a key. Then, in this repository:

    node scripts/measure.mjs claude-code opus --only tip-calculator    # try one first
    node scripts/measure.mjs claude-code opus                          # all ten
    node scripts/measure.mjs anthropic claude-opus-5-6                 # the same with a key

It asks you to type `yes`. Other providers are `openai`, `gemini`, `openrouter` and `local`, each with a model's name.

- A full model name, such as `claude-opus-5-6`, says more in a table than `opus`, which means another model later.
- Update Lovablood first. The table names the commit of your checkout, and the script can't see which one the running Lovablood was built from.
- Connectors that you added are offered to the model here too. Remove them for a run that others can compare with.
- Leave the model's questions unanswered. It goes on with its own pick.
- A request is stopped after 60 minutes. `--minutes` changes that. Ctrl-C stops the work and ends the run.
- `LOVABLOOD_PORT` names another port than 4600. To keep the ten projects apart from yours, start a second Lovablood for them: `LOVABLOOD_HOME=~/measured dist/lovablood 4700`.

## Give your verdict

The table is a Markdown file in the folder where you started, or where `--out` says. Each row is added when its app is done.

Open each app in Lovablood, do everything that the request asks for, and replace "not judged yet" with `yes` or `no` and a few words. Passing the checks means that the app compiles, passes the tests that the model wrote, survives a press on every control of its first screen, and builds. Only a person can say whether it is what was asked for.

| Column | What it says |
|---|---|
| Passed the checks | Whether there is a version of the app |
| Repairs | How often a failed proof went back to the model, six times at most |
| Time | Minutes and seconds, from the request to the end |
| Tokens in, Tokens out | What Lovablood counted. For Claude Code it also says how many came from the cache. They are unknown when a request was stopped |
| What went wrong | What Lovablood said, and the last check that failed |
| Project | The project's name in its address, such as `http://localhost:4600/app/tip-calculator` |

A project that didn't pass is kept too. Its last attempt is in `.lovablood/last-attempt.patch`, and what the checks said in `.lovablood/last-failure.txt`.

If the model never takes a request up, because a sign-in is missing or a limit is reached, the run ends there. That request isn't counted, and the last line says how many weren't measured. A provider that fails halfway through an app does count, and the row says so.

## Add it to this page

Put the whole table under Results, with its date, model and failures, also when they are embarrassing. Read "What went wrong" first: it repeats what your provider said, and this page is public.
