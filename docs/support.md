# What works

Checked on 2026-12-28 with Blood 0.0.25 on Ubuntu x86-64.

## Verified by running it

| | How |
|---|---|
| Build, repair, plan, stop, restore, edit a file, edit a text | `tests/harness.mjs`, with a scripted model |
| Anthropic and OpenAI-compatible request formats | The same, against a stand-in server |
| Claude Code through `claude -p` | `tests/claude_code.mjs`: the real program 2.1.358, against a stand-in API |
| Signing in to Claude Code from the window, and sending the request again | `tests/signin.mjs`, with a stand-in for `claude`. The real program, in the container, gave its link and refused a wrong code. Whether someone has finished a real sign-in this way isn't recorded |
| The interface, the preview, selecting, phone width | `tests/browser.mjs`, in Chromium |
| Questions that don't stop the work, and the timeline | `tests/question.mjs`, with a scripted model |
| Sending a failed or stopped request again, with its files and the model chosen now | `tests/files.mjs`, with a scripted model |
| Attached pictures, PDFs and text files | `tests/files.mjs`, and through the real Claude Code in `tests/claude_code.mjs`. A PDF needs Claude Code or Anthropic. |
| An attached picture inside the app: in the preview, its versions, the exported server at every address, and a shared project | `tests/pictures.mjs`, in Chromium with a scripted model, and through the real Claude Code in `tests/claude_code.mjs`. The published server is the same program, run here with `--public`; its container has not been built with a picture yet |
| A picture in the Code view, with its size, and a word when it is gone or a file has no text | `tests/pictures.mjs` and `tests/lab.mjs`, in Chromium |
| Searching inside files in the Code view: text that looks like an option, a pattern or a command, what is left out, the limit, a late answer, opening a result at its line with the keyboard alone, and unsaved text that stays | `tests/search.mjs`, in Chromium, and `tests/lab.mjs` for Lovablood's own source. Tab from the opened line into the text puts the cursor at the start of the file, not on that line |
| The Files screen, speech, Share, and opening someone's project file | `tests/share.mjs`. Speech uses the browser's own recognition, played by a stand-in there; Firefox has none, so the button is hidden |
| Opening a project from a git address, and refusing one that moved, asks for a sign-in, is over 50 MB or isn't a Lovablood project | `tests/git.mjs`, in Chromium, against a git server on the same computer without HTTPS. By hand over HTTPS with GitHub: a public repository was fetched and refused, because it holds no app |
| Database, Users, Storage and Secrets screens | `tests/panels.mjs` on a preview; the server behind them in `tests/data.mjs`, with stand-ins for `gcloud` and the bucket |
| A table out as CSV and a CSV in: more rows than one page, quotes, line breaks, other alphabets and formulas on the way out and back, wrong files and wrong rows, and, in a published app, the yes, a bucket that can't be reached, a server that is stopped right after it saved, and an older server | `tests/panels.mjs` and `tests/data.mjs`, in Chromium, with stand-ins for `gcloud`, the bucket and the older server. Two servers that write at once are in `starter/heart/heart_tests.blood`. Excel, Numbers and Google Sheets have not opened a download yet |
| Connectors and Automations, also at a chosen weekday and time | `tests/pages.mjs`, with stand-ins for the model and for MCP servers in both forms of the protocol. `cli/automations_tests.blood` covers the end of a week and both daylight saving changes, on Linux. The list of tools was also read from three real servers: DeepWiki, Microsoft Learn and Cloudflare docs |
| Signing in to a connector through the browser: a wrong and a used `state`, an answer from another server, a token renewed while two workers need it, and a sign-in that ended for good. Being known there by an app that the person registered, by the client ID metadata document, or by registering, in this order | `tests/oauth.mjs`, in Chromium, with stand-ins on this computer for the MCP server and its authorization server. The stand-in reads the document from this repository, not from lovablood.dev. `tests/site.mjs` compares its address with the one in the code |
| Agents over MCP: building, a failed change and its fix, pictures up to 3.6 MB in one message, data, and steps that wait for the person | `tests/mcp.mjs`, with stand-ins for `gcloud` and the published app. By hand, with the official MCP SDK 1.32.3, also through `scripts/docker.sh mcp` on Linux, and with Claude Code against a scripted model |
| The npm package in `npm/`, not published yet | `tests/npm.mjs`, packed and installed in an empty folder on Linux |
| The server in `landing/server`, which lovablood.dev doesn't run yet | `tests/site_server.mjs`, and once by hand in Cloudflare's local runtime |
| `lob` and `lob stop` where Lovablood runs without Docker | By hand on Linux |
| "Set up lovablood.dev for me" | By hand on Linux, once: an agent that knew nothing about Lovablood got only that sentence and a copy of the site. It installed Lovablood and built a working app with accounts, in 5 minutes. Not tried on a Mac |
| The example apps: each opened from the studio's first page without a model, then used in the browser, and one of them changed by a model. The pages that `blood_guide` serves | `tests/examples.mjs`, in Chromium with a scripted model, and `tests/mcp.mjs`. Resend, Stripe and the AI service are not called |
| Apps with several pages: the page menu, links, Back, reload, and each address drawn by the exported server | `tests/routes.mjs` |
| Analytics: visits counted by the published app, without bots, cookies or addresses | `tests/data.mjs`, with a stand-in for the bucket |
| SEO: descriptions, shared-link previews, `sitemap.xml`, `robots.txt`, `llms.txt`, and the screen that reads every page | `tests/routes.mjs`. No search engine has been asked |
| The website: every link, the Markdown copies, the catalogs for agents, and the docs API and the WebMCP tools | `tests/site.mjs`, in Chromium, with a stand-in for WebMCP. No browser that has WebMCP has been tried |
| Lovablood in Docker, without extra privileges | By hand on Linux: started, and built the Duel example |
| Emails, password codes, codes that confirm a new person's address, Stripe checkout for one payment or a subscription, refunds in full and in part, a table that opens only to people who paid, connecting a domain, and the Security screen | `tests/shop.mjs`, in Chromium, with stand-ins for Resend, Stripe, `gcloud` and the bucket |
| Jobs of an app: a daily summary, a reminder and a cleanup, tried in the preview, on an exported server without any visitor, and in a published app that slept through them. A run that was missed, came twice or stopped halfway, an email that failed, and a browser that tries to start or change a job | `tests/jobs.mjs`, in Chromium, with stand-ins for Resend, `gcloud` and the bucket. `starter/heart/jobs_tests.blood` has the times, the limits of an hour and a change to daylight saving time, on a clock that the test sets |
| An exported project builds and runs without Lovablood | `tests/harness.mjs` |
| Sending a project to a private GitHub repository, newer versions later, and refusing when the repository has commits of its own, isn't private any more or belongs to another account | `tests/github.mjs`, in Chromium, with a stand-in for `gh` and a git server on this computer that asks for a sign-in |
| Publish, a refusal, and taking offline | `tests/publish.mjs`, with a stand-in for `gcloud` |
| The timer that wakes a published app for its jobs: made once, updated, deleted with the jobs or the app, refused by Google, and left behind | `tests/publish.mjs`, with a stand-in for `gcloud`. By hand, the real `gcloud` sent the right requests to a stand-in for Google's server on the same computer, and its errors read as expected. No timer has been made in the real Google Cloud yet |
| Deleting what publishing left: the list by name, the data only after the app's name, a refusal, another project with the same bucket, a project published before there was a list, and the same before a project is deleted | `tests/publish.mjs`, with a stand-in for `gcloud`. The commands follow `gcloud`'s own help, and the answers for something that is missing follow its source, version 594.0.0. Nothing was deleted on the real Google Cloud yet |
| Duplicating a project, and deleting one: what a copy has, what goes, what stays, and when it is refused | `tests/remove.mjs`, in Chromium. The published app is only its record there |
| Bringing an older project up to date: what the window says, the checks, the version, restoring it away and back, files changed by hand, an app that doesn't fit, and a model that adapts it | `tests/renew.mjs`, in Chromium, with a scripted model and an earlier starter that the test makes from the present one. The published app is only its record there. By hand on Linux, the Duel example made with real starters from this repository's history: with four, the first of them the first that kept data, it went through, and one of those exports then built with its server. With the very first starter it stopped at an app without `data()`, and nothing changed |
| Changing Lovablood itself: a change that passes, its patch applied to a clean checkout with new and deleted files, a change that fails, paths that may not be written, and a second copy without keys or network that ends with Lovablood | `tests/lab.mjs`, in Chromium, with a scripted model. No real model has changed Lovablood this way yet |
| The same in a container, as an ordinary user, where the second copy also built the Duel example, and `scripts/docker.sh` when port 4601 is taken | By hand on Linux, in a container with this computer's own tools. The image from the `Dockerfile` has not been built since |
| Tables, accounts, files, services and secrets in the preview and in a published app, and data that survives a restart | `tests/data.mjs`, in Chromium. The published app runs on this computer, against a stand-in for the bucket |
| The published container | Built from its `Dockerfile` and run by hand with a read-only disk, 512 MB of memory and 40 sign-ups at once. With the time zones that jobs need, built again and run on Linux x86-64 with a read-only disk, a writable `/tmp` and 256 MB of memory: the page opened, and `/_jobs` answered |
| Who may see and change what, and two servers on one set of data | `starter/heart/heart_tests.blood` |
| Lovablood builds on a clean Ubuntu 24.04 | By hand, in a container |
| `lob` and `lob doctor` | `tests/lob.sh`, with stand-ins for Docker and the network, and by hand on Linux |
| `install.sh`: install, update, uninstall, and what it says when something is missing | By hand: on a clean Ubuntu 24.04 container, and through Docker on Linux with stand-ins for a Mac's `uname` and `open` |

The Duel example takes 6 to 8 seconds from the click to a running app. The program is 2.2 MB.

## Not verified

- **One real build inside the studio so far.** On 2026-12-27 Claude Code (opus) built a working app, a wheel that picks who buys coffee, from one request on an Intel Mac through Docker. It used 411,035 tokens in and 34,602 out. How good apps are in general is not known yet.
- **Publishing has not reached the real Google Cloud yet**, and neither have the bucket, the secrets and the service account that an app with data gets, or the Cloud Scheduler timer that an app with jobs gets.
- **Sending to the real GitHub.** The commands follow `gh`'s own help, but no project has been sent there yet.
- **Resend, Stripe and a real domain.** The requests follow their documentation, but none of the three has answered one yet.
- **Intel Macs.** Blood has no compiler for them. `scripts/docker.sh` runs Lovablood in Linux instead. On 2026-12-27 it started and built one app inside Docker Desktop on an Intel Mac; the other tests of the image ran on Linux x86-64. Apple silicon hasn't been tried.
- **Signing in to a real connector.** It follows the MCP authorization specification of 2026-07-28, but no real server has been signed in to yet, and it has not been tried in Docker. No real server has read the client ID metadata document either.
- **`install.sh` from start to end on a real Mac.** On an Intel Mac with Docker Desktop it built Lovablood, then failed to start it because an old container still had the name. That is fixed, and tested on Linux only.
- **macOS without Docker.** The code is there, including a `sandbox-exec` sandbox, but nobody has run it on a Mac.
- Cursor, Codex and Claude Desktop have not been connected yet. They use the same protocol as the clients above.
- OpenAI, Gemini, OpenRouter and Ollama have not been called for real.

## Known limits

- Web apps only. Apps have no server code of their own. On a schedule they can email a summary, remind people and delete old rows, and nothing else. They can't read the clock or make random numbers of their own.
- Only projects made with Lovablood can be opened, from a file or a git address. Other code can't be imported yet.
- A git address must be public, start with `https://` and lead to the open internet: not to a private network, and not through a proxy. Redirects aren't followed, so a renamed repository needs its new address. `app/` has to be at the top of it, and you get the newest version without its history. It needs git 2.37 or newer.
- An app holds up to 30 pictures, 8 MB together: PNG, JPEG, GIF or WebP. SVG files stay out, because they can hold scripts.
- For a connector's sign-in, the server has to read Lovablood's client ID metadata document, let Lovablood register itself, or know an app that you registered there and whose client ID you enter. The document is at `https://lovablood.dev/oauth/client.json`, and works only while the website that is published has that file: publishing the site is a step of its own, done by hand after a change here. When a server can't read it, the server's own page shows an error and Lovablood isn't told. The Connectors screen then says what to do, and the next try registers where the server allows that.
- The document's sign-ins come back to 127.0.0.1. The standard makes servers allow any port there. A server that insists on the exact address works only with Lovablood on port 4600. An app that you registered comes back to the address that the form shows, so sign in from the same address and port.
- When a tool needs more rights than the sign-in gave, it fails: remove the connector and add it again.
- A project keeps the server and the view layer it began with until you press "See what changes" and bring it up to date. Until then an older one gets no new features, such as pictures. When the app's code doesn't fit the current ones, nothing changes, and a model can adapt the code if you ask for that.
- The checks of an update are those of every change: they build the app, not its server or its container. Files that you changed by hand and keep may not fit beside new ones, and the window says so. When git no longer has a project's first version, Lovablood can't tell which files you changed, and asks about each.
- A published app stays on its old server until you publish it again. Going back to an older version and publishing that has not been tried with data that a newer server wrote.
- Stopping a request in the moment that a connector's token is renewed can end its sign-in. The Connectors screen then offers to sign in again.
- Connector tools that need their input copied into headers are left out.
- Outside agents reach Lovablood on the same computer only. They can send pictures for an app, but no PDFs or text files to read, and they can't open a project file or a git address, copy or delete an app, send one to GitHub, or manage connectors, keys and secrets.
- Changing Lovablood itself needs Linux or Docker. On a Mac without Docker it isn't offered, because `sandbox-exec` can't give a second copy a network of its own.
- For a change to Lovablood only the types, the Blood tests and the build are checked. The suites in `tests/*.mjs`, `tests/lob.sh`, the website and the reference are not, because the sandbox has no Node, browser or network. New packages can't be added. A new file isn't executable.
- The copy stays at the source it began with. After an update of Lovablood, download the patch, delete the project and open the source again. The copy uses about 500 MB, and its first build takes a minute or two.
- A second copy has no internet, so no AI answers in it, only the Duel example and what needs no network. If Lovablood runs as root, the second copy can't build apps, and says so. In Docker it needs port 4601.
- Outside agents can't work on Lovablood's own source.
- Automations run only while Lovablood is open. A time belongs to the time zone of the browser that chose it, and stays there when you travel. A time that the clock skips when daylight saving starts, such as 2:30, runs an hour later that day. One that comes twice when it ends runs the first time. Automations from before there were times keep counting from when you made them.
- **A published app's jobs run within the hour after their time, not to the minute.** The app sleeps when nobody uses it, and a timer in your Google Cloud wakes it once an hour: two minutes after the jobs' own minute when they all share one, and otherwise two minutes after the full hour. A job at 08:30 then runs at about 08:32, or, beside one at 09:15, at about 09:02. When nothing answers, the timer tries three times more. A time that was missed often still brings one run. Google may call twice, which does no harm. An app that is awake looks at the clock every 20 seconds, but Cloud Run may pause it between requests. An exported app on a server that stays on keeps its times. None of this has run on the real Google Cloud.
- [Three timers are free for each billing account, and each further one costs $0.10 a month](https://cloud.google.com/scheduler/pricing). Every wake is also a request to Cloud Run. An app that was published before there were timers gets one when you publish it again. Without one, its jobs run when someone opens the app.
- A timer that Google doesn't delete stays on record, and the publish window offers to delete it again. Until then the project can't be deleted or published elsewhere.
- A job's time belongs to the time zone in the app's code. When daylight saving starts, a time that the clock skips, such as 2:30, runs an hour later that day. One that comes twice when it ends runs the first time. Without the package `tzdata`, a server of your own uses UTC, and the Jobs screen says so.
- A summary lists the rows added up to a minute before it, 100 at most, and says how many more there are. The rest of that minute is in the next one. If one can't be sent after five tries, the next has its rows too.
- A reminder goes once to the signed-in person who added the row. It reads a time only as `2026-12-27` or `2026-12-27T14:30`, and ignores one that had passed when the row was added or when the app first had the job. A time that changes before the email moves it. After the email, no change brings a second one. When the app asks people to confirm their address, a reminder waits for that. One that would come more than a week late isn't sent, and the Jobs screen says so.
- Jobs send at most 200 of the 300 emails that an app may send in an hour. Reminders over that limit go out later. A server that starts again begins to count anew.
- When a server stops in the middle of a run, another try follows ten minutes later, or when the timer or a visitor next wakes the app. Resend remembers an email for 24 hours. If the server stopped just as an email went out and slept for longer than that, the person can get it twice.
- A cleanup counts from when a row was added, also when it was edited since, and leaves uploaded files alone. In a published app it begins a day after the app first has it, or after its table or days change. In the preview "Try it" really deletes the preview's old rows.
- An app's data is for small apps. All rows are held in memory, 64 MB at most, and a published app runs as one copy of its server. Each change is one new object in the bucket.
- A CSV can be 5 MB and 10,000 rows at most, with 200 columns, and has to be in UTF-8. The Database screen says so when a file is larger. All of its rows go in as one change, or none. If the app stops before it can answer, press the button again: the same file doesn't go in twice.
- A CSV only adds rows. It doesn't change or replace ones that are there, and the new rows get an id and a time of their own and belong to nobody. So in a table of the kind `Private` nobody sees them in the app, and no reminder goes out for them. Adding them sends no email, but the app's next summary lists them. The screen says these things before anything is saved.
- The kinds of the fields, such as a number, are taken from the newest 100 rows. A table without rows has nothing to compare with, so there the names and kinds in the file have to be the ones that the app uses.
- In a download, a text that a spreadsheet could take for a formula gets an apostrophe in front, also one like `+47 900` or `- milk`. "Add from CSV" takes it off again. A field that a row doesn't have and an empty text look the same in a CSV. Uploaded files aren't in it, only their addresses.
- A published app with an older server can't do either, and the screen says what to do.
- What someone deletes disappears from the app, but stays in the history in its bucket or folder. Delete the bucket to erase it. An uploaded file is really deleted.
- Emails go to you or to the signed-in person who caused them, and a person's address is only checked when the app asks for that with `confirms`. Until someone who signs up enters the code from the email, they can read what signed-in people may read, but not add, change, upload, buy or use a service. Without Resend a published app can send no code, so nobody new gets further there. Whoever signs up first holds an address, also unconfirmed: its real owner gets it with a password code, if the app has `resets`, or after you delete the account under Users. The app sends at most 300 an hour, and 20 to one address.
- Payments use Stripe's own page. There is no webhook: Lovablood asks Stripe when the buyer comes back, and when you or the buyer look at the orders. So a refund or a cancelled subscription shows late: an order is asked about at most once an hour, or once a day when a single payment is older than 30 days, and one look asks about five orders at most. A full refund makes a single payment `refunded`. A refund of a part shows only to you, and the purchase stays `paid`. Refunding a subscription's payment doesn't show: the order stays `paid` until the subscription ends. A subscription that Stripe calls `unpaid` shows as `ended`, but Lovablood keeps asking about it, at most once an hour, and it is `paid` again after a late payment. One that was cancelled, or whose first payment never came, is final. An order that an older version saved as `ended` is asked about once more to find out which it is. A restricted Stripe key needs to read PaymentIntents and Charges for this.
- A table can be only for people who paid. Whether they still have it is asked at the same pace, an hour or a day, and only when they use the table. So after a late payment it can take an hour until the table opens again, and one request asks about five orders at most. While Stripe doesn't answer, or its key is missing or wrong, whoever was known to have paid stays in. The payment has to be made while signed in: one made without an account opens nothing. Test payments open nothing in a published app. Files aren't locked: whoever has the address can open them.
- Connecting a domain uses Cloud Run's domain mapping, which Google calls a preview, offers in ten regions, and doesn't advise for busy sites.
- The Security screen runs fixed checks. It can't prove that an app is safe.
- Whoever has the address of an uploaded file can open it. The address can't be guessed.
- Passwords are hashed with Blood's own Argon2id, which nobody has audited. Don't use this for data whose loss or leak would do serious harm.
- Analytics covers 30 days, in UTC. Visitors are an estimate within a few percent, and a server that stops can lose up to a minute of visits. Someone determined can send false visits.
- Pages below an address such as `/recipes/*` are not in the sitemap. Search engines find them through links.
- Taking an app offline deletes its timer, and leaves its bucket, secret and service account in your Google Cloud, where storage costs a little. The publish window lists them by name and offers to delete them, the data only after you type the app's name. What Google refuses to delete stays on the list.
- Lovablood deletes only what it wrote down when Google said that it made it. An app that an earlier Lovablood published has no such list. Then the window shows the names it knows, and you delete them in Google's console yourself. The same goes for something whose making got no clear answer from Google. When another project on this computer has the same app or bucket on record, it stays.
- After the data is deleted, Google usually keeps deleted files for seven more days and may charge for them. Lovablood can't bring them back.
- Google also keeps what it built an app from, in the Artifact Registry repository `cloud-run-source-deploy` and in a bucket whose name begins with `run-sources-`. Other apps in the same Google Cloud project may share both, so Lovablood names them and leaves them alone.
- Each project uses about 200 MB for the compiler's cache, a copy too. Deleting the project frees it.
- Sending to GitHub needs its program `gh`, signed in to github.com, and makes the repository in your own account. In Docker it doesn't work yet: `gh` isn't in the image, and the window says so. All versions go, with what you removed later. The window names files that were added by hand, and finds keys of the companies that the Security checks know, not every key. Nothing comes back from GitHub: when the repository has commits of its own, Lovablood stops, and you bring the two together with git.
- Deleting a project can't be undone, and leaves in your Google Cloud what you didn't delete there first, which the window offers, and on GitHub what you sent. Lovablood keeps no record of it afterwards.

## What Blood gives us

| Capability | State in Blood 0.0.25 | In Lovablood |
|---|---|---|
| WebAssembly, HTTP server, JSON | Native | Used |
| SQLite | Native | Not used: see [decisions](architecture.md#decisions) |
| MCP | Native package | A small server and client of our own for now |
| PostgreSQL, WebSockets, SSE, JWT | Native packages | Not used yet |
| Native desktop UI | Native; Linux needs Vulkan and Clang 19 | Planned |
| Browser UI on a canvas | Preview | Not used, see [decisions](architecture.md#decisions) |
| iOS, Android | Cross-compiled libraries only | Not planned yet |
| Windows | Experimental | Not supported |
| TLS and cryptography | Unaudited | TLS is left to curl. Password hashes are Blood's |
| Package registry | Missing; packages come from git tags | |
