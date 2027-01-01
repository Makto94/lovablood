# How often does it work?

`scripts/measure.mjs` builds ten apps from nothing with a model you choose. Then it uses each finished app as a person would, and writes down what happened. The requests are always the same, from a tip calculator to an app with accounts and two tables. `node scripts/measure.mjs --list` shows them.

## Results

**No run with a real model has been recorded yet.** The script has been tested with a scripted model only, which says nothing about how good apps are. Real reports go into [docs/measurements](measurements), one for each run.

## What counts as working

An app that compiles isn't yet an app that works. So a report keeps three answers apart:

| Column | Who says it | What it means |
|---|---|---|
| Lovablood's own checks | The compiler, the tests that the model wrote, and the build | There is a version of the app. The model can pass these with an app that does the wrong thing |
| Independent check | `scripts/acceptance.mjs`, in a browser | It uses the app and compares what comes out with what the request says: the cents of a split bill, one person's books not shown to another, a list that is still there when the page is opened again |
| A person's verdict | You | Whether it does what was asked. It counts more than the independent check |

The independent check has three results:

- **works**: every step that it takes came out right. It doesn't look at everything. The JSON file lists what it did.
- **doesn't work**: it found the controls, used them, and what came out is wrong. The report says what.
- **couldn't be judged**: it didn't find a control, or something else kept it from knowing. This is not a failure of the app. Look yourself.

The checks were written from the words of the requests. The model never gets them, and they know nothing about its code. They find a button or a field by what it is and how it is named. Each was tried on an app that is right, and on the same app broken on purpose.

| Request | Independent check |
|---|---|
| tip-calculator, focus-timer, packing-list, bakery-site, guest-book, party-answers, reading-diary, recipe-club | Yes |
| unit-converter, quiz | No. There are too many good ways to build them, so only a person can judge |

No check looks at how nice an app is, or reads its text. The check uses a copy of the project and deletes the copy again, so your project has none of its rows. Nothing but the app can be reached from that browser.

## Get ready

You need Node 22, this repository and a running Lovablood from the same source, also the one in Docker. Connect a model in Lovablood first: sign in to Claude Code, or add a key in the model menu. The script never sees a key.

The checks need Playwright and its Chromium on the computer where you start the script, not in Docker:

    npm install --prefix ~/.cache/lovablood-check --no-save playwright@1.63.0
    ~/.cache/lovablood-check/node_modules/.bin/playwright install chromium

The script looks there by itself, and in `NODE_PATH`. Without Playwright's Chromium it tries an installed Chrome. With `--no-checks` it needs neither, and you can check an app later without paying again: `node scripts/measure.mjs --check tip-calculator PROJECT`.

## Run it

**It uses your own tokens,** and says so before it starts. The first real build on record took 411,035 tokens in and 34,602 out, for one small app. Ten apps, some of them larger, can take millions. No other script and no check runs it.

    # try one first
    node scripts/measure.mjs claude-code claude-opus-5-6 --only tip-calculator --budget 1500000
    # all ten, with a key and a limit in dollars
    node scripts/measure.mjs anthropic claude-opus-5-6 --prices docs/measurements/prices.json --budget-dollars 25
    # a provider that nobody has tried yet: a small app, one change to it, one request with a picture
    node scripts/measure.mjs openai gpt-6.2-sol --first-steps --prices docs/measurements/prices.json --budget-dollars 4

It asks you to type `yes`. Other providers are `gemini`, `openrouter` and `local`, each with a model's name.

- A full model name, such as `claude-opus-5-6`, says more in a report than `opus`, which means another model later. The report also has the name that the provider answered with.
- Connectors that you added are offered to the model here too. Remove them for a run that others can compare with.
- Leave the model's questions unanswered. It goes on with its own pick.
- A request is stopped after 60 minutes. `--minutes` changes that. Ctrl-C stops the work and ends the run.
- `LOVABLOOD_PORT` names another port than 4600. To keep the projects apart from yours, start a second Lovablood for them: `LOVABLOOD_HOME=~/measured dist/lovablood 4700`.

## The budget

`--budget` is a number of tokens, in and out together. `--budget-dollars` needs prices. Whatever isn't on your own computer needs one of the two. Repairs, retries and every earlier app of the run count.

When the budget is used up, the next app isn't started, and the one that runs is stopped. That app counts neither as working nor as failed.

**It can go over by one answer.** A provider says what an answer used only when that answer is complete. So the answer that crosses the line is paid in full, and one more may have begun before the script looks again, half a second later. What a stopped answer cost isn't known, so the report then says "at least". Answers that took too long or broke off, and were asked for again, aren't in the numbers either. Claude Code also asks small things of its own, which aren't counted. For a limit that nothing can cross, set one in your provider's own console too.

If the provider doesn't say how many tokens it used, a run with a budget stops.

## Cost

Prices change, so the script has none built in. Without prices the cost is "unknown", and never 0. Give dollars for a million tokens with `--price-in` and `--price-out`, and if you know them `--price-cached` for what comes from the provider's cache and `--price-written` for what goes into it. Or name a file with `--prices`. [docs/measurements/prices.json](measurements/prices.json) has some, each with its source and the day. Look there again before you use one.

Without `--price-cached` everything counts in full, so the real cost is lower. Where a provider doesn't say what went into its cache, all that is new counts at the higher price. The report says which prices it used. Claude Code with a subscription doesn't bill like this: the tokens count towards your plan, and the cost only says what they would be with a key.

## Real or not

Every report says at the top, and in every row, who answered. Only the address that Lovablood sends its requests to decides that:

- **real provider**: the own address of Anthropic, OpenAI, Google or OpenRouter.
- **model on this computer**: the usual port of Ollama, LM Studio, llama.cpp or vLLM.
- **stand-in**: everything else, such as the scripted model in the tests. A real server that the script doesn't know lands here too. A program that only calls itself `claude` can't be noticed this way.

A report of a stand-in can't be written into `docs/measurements`.

## Give your verdict

Open each app in Lovablood, do everything that the request asks for, and replace "not judged yet" in the Markdown file with `yes` or `no` and a few words. Then count again:

    node scripts/measure.mjs --count docs/measurements/THE-REPORT.md

Your verdicts go into the JSON file too, and the numbers below the table change. Everything else in the Markdown is made from the JSON, so change other words there. You can write verdicts while the run goes on.

| Column | What it says |
|---|---|
| Repairs | How often a failed proof went back to the model, six times at most |
| Retries | How often a request was sent again, because the provider didn't answer or was busy |
| Time | Minutes and seconds, from the request to the end, without the independent check |
| Tokens in, From the cache, Tokens out | What the provider counted. The cached ones are a part of those in |
| What went wrong | What Lovablood said, and the last check that failed |
| Project | The project's name in its address, such as `http://localhost:4600/app/tip-calculator` |

A project that didn't pass is kept too. Its last attempt is in `.lovablood/last-attempt.patch`, and what the checks said in `.lovablood/last-failure.txt`.

If the model never takes a request up, because a sign-in is missing or a limit is reached, the run ends there. That request isn't counted, and the last line says how many weren't measured. A provider that fails halfway through an app does count, and the row says so.

## Add a run

Commit both files of the report as they are, also when the failures are embarrassing, and link the report under Results. Read "What went wrong" first: it repeats what your provider said, and this page is public. For a provider's first steps, update the line about it in [What works](support.md) too.
