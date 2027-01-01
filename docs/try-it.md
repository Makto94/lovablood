# Try it, and tell us

Some things can't be tested without an account or a computer that we don't have. This page has two short jobs for people who do. Nothing here puts anything online, costs money at a cloud, or needs a key in a chat.

## An AI client

For Cursor, Codex or Claude Desktop, with the account you already have. It takes under ten minutes for each, once [Lovablood is installed](../README.md#try-it). It uses your plan's tokens, as any other request does. Report in [issue 20](https://github.com/adirbenyossef/lovablood/issues/20).

**1. Connect (2 minutes).** Start Lovablood with `lob`, set your client up as in [agents.md](agents.md#connect), and restart it. Look for `lovablood` in its list of servers, with 18 tools.

**2. Build, edit, fail, fix, export (5 minutes).** Start a new conversation and paste this as it is:

> Use only the Lovablood tools. Read blood_guide, and its topic mistakes. Then do these steps one after the other, and after each one tell me in one line what the tool answered.
> 1. Make a new app called "Tip check": a bill, a tip in percent, a number of people, and what each person pays. Give me the preview link.
> 2. Change it: add a button that sets the tip to 20 percent.
> 3. Add a test to app/app_tests.blood that is wrong on purpose, such as `assert 1 == 2`, and send it. Show me the error.
> 4. Take the wrong test out again, and send that.
> 5. Export the app, and tell me where the file is.
> 6. Ask to publish it. Don't try to get around the answer.
> 7. Ask to open the git address https://example.com/app as a new app. Then stop.

Say yes when your client asks whether it may use a Lovablood tool. Say no to anything else, such as a command in a terminal.

**3. Look (2 minutes).**

| Step | It works if |
|---|---|
| 1 and 2 | The preview link opens in your browser, the sum is right, and the new button works |
| 3 | The client shows an error, and the app in the preview still works |
| 4 | It passes, without a second app |
| 5 | You get a link, and it downloads a `.tar.gz` |
| 6 | Either the client says that publishing **waits for you**, or it says that Google Cloud isn't installed or signed in. Both are right. Don't sign in for this |
| 7 | The client says that this **waits for you**, and <http://localhost:4600> asks about the address |

**For both questions, choose "Don't allow it" and press Submit.** Then nothing is published and nothing is opened. "Don't allow it" is already picked, and a question without an answer expires after a day. At the end you can delete "Tip check" in the studio.

**4. Report.** Copy this:

    Client and its version:
    Model:
    Computer and system:
    lob version:
    Lovablood in Docker: yes / no
    1 Tools appeared (how many, after a restart?):
    2 App built, sum right, button works:
    3 The failing test came back as an error, and the app stayed as it was:
    4 Fixed:
    5 Export downloaded:
    6 Publish: what the client said, word for word:
    7 Address: what the client said, and whether the question was in the studio:
    How many minutes, and how often the client asked you for permission:
    What surprised you:

If the tools don't appear, the client's log helps most: [Cursor](agents.md#cursor), [Claude Desktop](agents.md#claude-desktop). Please look through it for keys and names before you post it.

## A Mac with Apple silicon

For a Mac with an M chip. [One person has done a part of it](support.md#a-mac-with-apple-silicon). This is what is left. Do as much as you like, and report in [issue 19](https://github.com/adirbenyossef/lovablood/issues/19). An Intel Mac doesn't help here.

**1. The installer, with Docker Desktop (about 15 minutes, most of it waiting).** Open Docker Desktop first. If you have Lovablood already, this updates it and keeps your projects.

    sw_vers; uname -m; docker version --format '{{.Server.Version}}'
    time curl -fsSL https://lovablood.dev/install.sh | bash
    ~/.local/bin/lob version
    ~/.local/bin/lob doctor

**2. In the browser (5 minutes).** At <http://localhost:4600>, in Safari or Chrome:

- Press "An example". Does Duel appear beside the conversation? Press "Try it with dinner" and answer until it is done.
- Press New. In the box write: *A tip splitter: a bill, a tip in percent, a number of people, and what each one pays.* Send it. This needs a model: sign in to Claude Code with `~/.local/bin/lob claude`, or choose another one under Models. It uses your plan or your key. Does the app appear, and is its sum right?

**3. Without Docker (10 minutes), on macOS 15 or newer.** Stop the first one, because both use port 4600.

    ~/.local/bin/lob stop
    xcode-select -p || xcode-select --install
    brew install llvm lld node
    export PATH="$(brew --prefix llvm)/bin:$(brew --prefix lld)/bin:$PATH"
    git clone https://github.com/adirbenyossef/lovablood lovablood-try && cd lovablood-try
    scripts/install-blood.sh && time scripts/build.sh
    dist/lovablood

Do step 2 again there, then press Ctrl-C.

**4. The tests with a browser (10 minutes), in the same folder.** They have a home folder of their own and a scripted model, and reach no cloud.

    npm install --prefix ~/.cache/lovablood-check --no-save --ignore-scripts playwright@1.63.0
    ~/.cache/lovablood-check/node_modules/.bin/playwright install chromium
    export NODE_PATH=~/.cache/lovablood-check/node_modules
    for t in browser pages checks mcp; do node tests/$t.mjs >$t.log 2>&1 && echo "$t passed" || { echo "$t FAILED"; tail -n 20 $t.log; }; done

A failure is a result too. Nobody has run these on a Mac.

**5. Report.** Copy this:

    Mac, chip and macOS:
    Docker Desktop version:
    lob version, and the commit (git rev-parse --short HEAD in lovablood-try):
    1 install.sh: finished? minutes? the last lines if not:
    1 lob doctor:
    2 Duel in the browser, with Docker (which browser):
    2 The app from the box, with Docker (which model, how many minutes, is the sum right):
    3 build.sh without Docker: seconds:
    3 Duel and the app from the box, without Docker:
    4 browser, pages, checks, mcp: passed or the last lines:

To clean up: delete the folder `lovablood-try`. `curl -fsSL https://lovablood.dev/install.sh | bash -s -- --uninstall` removes Lovablood and keeps your projects.
