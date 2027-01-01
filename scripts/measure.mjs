// Measures how often a request ends in an app that does what was asked: builds each request below from nothing, through
// a Lovablood that is already running, with the model you choose, and then uses each app as a person would
// (scripts/acceptance.mjs). It uses your tokens, so it asks first, and no other script runs it. docs/measure.md says
// how to use it and what the report means.
//   node scripts/measure.mjs PROVIDER [MODEL] [--only NAME,NAME | --first-steps] [--budget TOKENS] [--budget-dollars N]
//   node scripts/measure.mjs --list                    the requests
//   node scripts/measure.mjs --check REQUEST PROJECT   only the check of an app that is there. It costs nothing
//   node scripts/measure.mjs --count FILE              count again, after you wrote verdicts into a report
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { arch, cpus, homedir, release, totalmem, type } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { CHECKS, judge } from './acceptance.mjs'
import { KIND, clock, costOf, dollars, grouped, known, load, nothing, plus, pricesFrom, save, summary, taken, whereFrom } from './report.mjs'

// From easy to hard. A table can be compared with an older one only while these words stay the same.
const REQUESTS = [
  ['tip-calculator', 'Make a tip calculator. I enter the bill, choose a tip of 10, 15 or 20 percent, and say how many people share it. It shows the tip, the total and what each person pays, to the cent.'],
  ['unit-converter', 'Make a unit converter for the kitchen. It converts between grams and ounces, millilitres and cups, and Celsius and Fahrenheit, in both directions, while I type.'],
  ['quiz', 'Make a quiz with ten questions about capital cities, four answers each. After each answer it says whether I was right and what the right one is. At the end it shows my score and lets me start again.'],
  ['focus-timer', 'Make a focus timer. It counts down 25 minutes of work and then 5 minutes of break. I can start, pause and reset it, and it shows how many work rounds I finished.'],
  ['packing-list', 'Make a packing list. I add things in the groups clothes, papers and other, tick them off, and see how many are left. The list is still there when I open the page again in the same browser.'],
  ['bakery-site', 'Make a website for a small bakery called Morning Crumb, with three pages: home, our breads with prices, and where to find us with opening hours. Each page has its own address, and it looks good on a phone.'],
  ['guest-book', 'Make a guest book for our holiday cabin. Anyone can leave a name and a message without an account, and everyone sees all messages, the newest first. Nobody can change what others wrote.'],
  ['party-answers', 'Make a page for my birthday party where guests answer without an account: their name, whether they come, and how many people they bring. Only I, as the admin, can sign in and see the answers and how many people come in total.'],
  ['reading-diary', 'Make a reading diary. People sign up with email and password and keep the books they read, each with a title, a rating from 1 to 5 and a note. They can change and delete their books. Nobody sees the books of someone else.'],
  ['recipe-club', 'Make a recipe club. People sign up with email and password. Everyone can read all recipes, each with a title, ingredients and steps, and members can add recipes and change or delete their own. Members can also leave comments under a recipe, which are kept in a table of their own.'],
]

// The three steps of issue 43: something small, one change to it, and one thing with a picture. The words of the notice
// are only in the picture, so a model that didn't see it can't have them.
const FIRST_STEPS = [
  ['first-app', REQUESTS[0][1]],
  ['one-change', 'Add a tip of 25 percent to the choices. Keep everything else as it is.'],
  ['with-picture', 'The attached picture is a notice. Write what it says at the bottom of the page, word for word and as text.', 'notice.png'],
]

const stop = (why, code = 2) => { console.error(why); process.exit(code) }
const usage = `node scripts/measure.mjs PROVIDER [MODEL] [options]
It needs a running Lovablood. PROVIDER is claude-code, anthropic, openai, gemini, openrouter or local.
  --only NAME,NAME        only these requests
  --first-steps           a small app, one change to it, and one request with a picture
  --budget TOKENS         stop when this many tokens were used, in and out together
  --budget-dollars N      stop when this much was spent. It needs prices
  --prices FILE           prices with a date and a source, such as docs/measurements/prices.json
  --price-in N --price-out N --price-cached N --price-written N   dollars for a million tokens
  --minutes N             for each app, 60 unless you say otherwise
  --effort LEVEL          how hard the model thinks, where it can be set
  --note TEXT             something to remember about this run
  --out FILE              another place for the report
  --no-checks             without the independent checks
  --yes                   don't ask
node scripts/measure.mjs --list | --check REQUEST PROJECT | --count FILE`
const text = { type: 'string' }, flag = { type: 'boolean' }
let options, words
try {
  ({ values: options, positionals: words } = parseArgs({ allowPositionals: true, options: {
    only: text, 'first-steps': flag, minutes: { type: 'string', default: '60' }, out: text, yes: flag, list: flag, check: flag, count: text, budget: text, 'budget-dollars': text,
    prices: text, 'price-in': text, 'price-out': text, 'price-cached': text, 'price-written': text, effort: text, note: text, 'no-checks': flag,
  } }))
} catch (e) { stop(`${e.message}\n${usage}`) }
if (options.list) { for (const [name, text] of REQUESTS) console.log(`${name}\n  ${text}${CHECKS[name] ? '' : '\n  There is no independent check for this one: a person has to look.'}\n`); process.exit() }
if (options.count) {
  if (!existsSync(options.count)) stop(`There is no report ${options.count}.`)
  const run = load(options.count)
  save(options.count, run)
  console.log(summary(run).join('\n'))
  process.exit()
}
const above = name => { const n = Number(options[name]); if (!(n > 0)) stop(`--${name} needs a number above 0.`); return n }

const at = `http://localhost:${process.env.LOVABLOOD_PORT || 4600}`
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: body ? JSON.stringify(body) : '' })
const getHome = () => fetch(at + '/api/home').then(r => r.json())

/// Playwright as `NODE_PATH` names it, or where scripts/prepare.sh puts it. docs/measure.md says how to get it.
async function openBrowser() {
  const load = createRequire(import.meta.url), own = join(homedir(), '.cache/lovablood-check/node_modules/playwright')
  let found
  for (const name of ['playwright', own]) try { found ??= load(name) } catch {}
  const how = 'The independent checks use Playwright and its Chromium. Nothing was started. Get both with:\n  npm install --prefix ~/.cache/lovablood-check --no-save playwright@1.63.0\n  ~/.cache/lovablood-check/node_modules/.bin/playwright install chromium\nOr leave the checks out with --no-checks.'
  if (!found) stop(how)
  // Ctrl-C is for this script, which first stops the work in Lovablood. An installed Chrome does too.
  const ours = { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false }
  return found.chromium.launch(ours).catch(e => found.chromium.launch({ ...ours, channel: 'chrome' }).catch(() => { throw e })).catch(e => stop(`Chromium didn't start: ${e.message.split('\n')[0]}\n${how}`))
}

if (options.check) {
  if (words.length !== 2) stop(usage)
  if (!CHECKS[words[0]]) stop(`There is no check for ${words[0]}. Choose one of ${Object.keys(CHECKS).join(', ')}.`)
  const browser = await openBrowser(), r = await judge(words[0], browser, at, words[1])
  await browser.close()
  console.log([r.result, r.why, ...r.did.map(d => `  right: ${d}`)].filter(Boolean).join('\n'))
  process.exit(r.result === 'works' ? 0 : 1)
}

if (words.length < 1 || words.length > 2) stop(usage)
const minutes = above('minutes')
const budget = options.budget === undefined ? 0 : above('budget'), most = options['budget-dollars'] === undefined ? 0 : above('budget-dollars')
if (options['first-steps'] && options.only) stop('Choose --only or --first-steps.')
const wanted = options.only?.split(',') ?? REQUESTS.map(r => r[0])
for (const name of wanted) if (!REQUESTS.some(r => r[0] === name)) stop(`There is no request called ${name}. See --list.`)
const requests = options['first-steps'] ? FIRST_STEPS : REQUESTS.filter(r => wanted.includes(r[0]))

const home = await getHome().catch(() => stop(`Lovablood isn't running at ${at}. Start it first, or set LOVABLOOD_PORT.`))
if (home.problem) stop(home.problem)
const source = home.sources.find(s => s.id === words[0]) ?? stop(`There is no provider ${words[0]}. Choose one of ${home.sources.map(s => s.id).join(', ')}.`)
if (source.address === undefined || home.version === undefined) stop('This Lovablood is older than this script, and doesn\'t say where its requests go or what they use. Update it first.')
if (!source.ready) stop(source.needs_key ? `${source.label} needs a key. Add it in Lovablood's model menu.` : `${source.label} isn't installed where Lovablood runs.`)
const provider = source.id, model = words[1] || source.model || stop(`Name the ${source.label} model to use.`)
const where = whereFrom(provider, source.address)
let prices
try { prices = pricesFrom(options, model) } catch (e) { stop(e.message) }
if (most && !prices) stop('--budget-dollars needs prices: --prices FILE, or --price-in and --price-out.')
if (!where.free && !budget && !most) stop('This can cost money, so it needs a limit: --budget TOKENS, or --budget-dollars N with prices.')

// A report of a made-up run must never stand beside real ones.
const reports = new URL('../docs/measurements/', import.meta.url).pathname
const date = new Date().toLocaleDateString('sv'), name = `${date}-${provider}-${model.replace(/[^\w.-]+/g, '-')}${options['first-steps'] ? '-first-steps' : ''}`
let out = options.out
if (out && !out.endsWith('.md')) out += '.md'
if (!out) for (let n = 1; !out || taken(out); n++) out = join(where.kind === 'stand-in' ? '.' : reports, `${where.kind === 'stand-in' ? 'stand-in-' : ''}${name}${n > 1 ? `-${n}` : ''}.md`)
if (where.kind === 'stand-in' && resolve(out).startsWith(resolve(reports))) stop('A stand-in answers there, and docs/measurements is only for real runs. Choose another place with --out.')
if (taken(out)) stop(`${out} is there already. Move it, or name another file with --out.`)

const browser = options['no-checks'] ? null : await openBrowser()
console.log(`This ${options['first-steps'] ? 'builds an app, changes it once and adds something from a picture,' : `builds ${requests.length} ${requests.length === 1 ? 'app' : 'apps'}`} with ${model} through ${source.label}, one after the other.
Who answers: ${where.words}.
It uses your own tokens: your key pays for them, or they count towards your plan. The first real build on
record took 411,035 tokens in and 34,602 out, for one small app. The projects stay in Lovablood. Ctrl-C stops it.
Budget: ${[budget && `${grouped(budget)} tokens`, most && `$${most}`].filter(Boolean).join(' and ') || 'none'}. What was used is known after each answer of the model, so the one that goes over is still paid.
Cost: ${prices ? `counted with $${prices.in} in and $${prices.out} out for a million tokens (${prices.date}, ${prices.source})` : 'unknown, because no prices were given'}.`)
if (!options.yes) {
  process.stdout.write('Type yes to start: ')
  const lines = createInterface({ input: process.stdin })
  const { value } = await lines[Symbol.asyncIterator]().next()
  lines.close()
  if (value?.trim().toLowerCase() !== 'yes') { await browser?.close(); stop('\nNothing was started.', 1) }
}

let commit = ''
try { commit = execFileSync('git', ['describe', '--always', '--dirty', '--match='], { cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch {}
const time = () => new Date().toTimeString().slice(0, 5)
const run = {
  format: 1, date, started: time(), finished: '', kind: where.kind, where: where.words, provider, label: source.label, address: source.address, model, models: [],
  lovablood: { version: home.version, commit: home.commit, blood: home.blood }, script: commit,
  machine: `${type()} ${release()} ${arch()}, ${cpus().length} × ${cpus()[0]?.model.trim() ?? 'unknown processor'}, ${Math.round(totalmem() / 2 ** 30)} GB, Node ${process.version}`,
  settings: { minutes, budget, dollars: most, effort: options.effort ?? '', requests: requests.map(r => r[0]), checks: !!browser }, prices, note: options.note ?? '', rows: [], ended: '',
}
mkdirSync(dirname(resolve(out)), { recursive: true })
save(out, run)

// Ctrl-C takes effect at the next look, so that the work inside Lovablood is stopped too.
let ending = false
for (const name of ['SIGINT', 'SIGTERM']) process.on(name, () => { ending = true })

let used = nothing()
/// Why the budget doesn't allow more, with `now` on top of what earlier apps used. Nothing while there is some left.
function over(now = nothing()) {
  if (!budget && !most) return ''
  const all = plus(used, now)
  // A limit that can't be measured is none.
  if (all.uncounted > 0) return 'The provider doesn\'t say how many tokens it used, so the budget can\'t be kept.'
  if (budget && all.tokens_in + all.tokens_out >= budget) return `The budget of ${grouped(budget)} tokens is used up.`
  if (most && (costOf(all, prices) ?? 0) >= most) return `The budget of $${most} is used up.`
  return ''
}

/// Waits for the work to end. It is stopped when its time or the budget is up, or the person has had enough.
async function finished(id, began) {
  const look = async () => { const r = await fetch(`${at}/api/p/${id}`); if (!r.ok) throw new Error(`Lovablood answered ${r.status} about ${id}.`); return r.json() }
  try {
    for (;;) {
      const p = await look()
      if (!p.running) return [p, '']
      const why = ending ? 'Stopped by hand.' : over(p.spent) || (Date.now() - began > minutes * 60_000 ? `Stopped after ${minutes} minutes.` : '')
      if (why) { await post(`/api/p/${id}/stop`); return [await look(), why] }
      await new Promise(r => setTimeout(r, 500))
    }
  } catch (e) { await post(`/api/p/${id}/stop`).catch(() => {}); throw e }
}

/// What the project's record says about its last request, or nothing when no model ever took it up.
function measured(p, stopped) {
  const events = p.events.slice(p.events.findLastIndex(e => e.kind === 'user')), of = kind => events.filter(e => e.kind === kind)
  if (!p.spent.answers && events.every(e => e.kind === 'user' || e.kind === 'fail')) return
  // It can have worked before it was stopped while tidying up.
  const passed = of('version').length > 0, cut = of('stop').length > 0
  const wrong = of('fail').map(e => e.text)
  if (cut) wrong.push(stopped)
  const checks = of('check').map(({ text, ok }) => ({ text, ok })), failed = checks.at(-1)
  if (!passed && failed && !failed.ok) wrong.push(`Last check: ${failed.text}.`)
  if (!passed && !wrong.length) wrong.push('The work ended without a change to the app.')
  return {
    passed, cut, budget: cut && !passed && /budget/.test(stopped), wrong: wrong.join(' '), checks,
    repairs: Math.max(0, ...of('step').map(e => Number(e.text.match(/^(?:Fixing what the checks found|Asking .* came out broken) \((\d+) of/)?.[1] ?? 0))),
    tidied: of('step').filter(e => e.text.startsWith('Tidying up')).length, spent: p.spent,
  }
}

const ask = (body, id) => post(id ? `/api/p/${id}/ask` : '/api/projects', { mode: 'build', provider, model, ...options.effort && { effort: options.effort }, ...body })
let before = ''
for (const [request, text, picture] of requests) {
  const no = ending ? 'Stopped by hand.' : over()
  if (no) { run.ended = no; break }
  console.log(`\n${request}: building`)
  const began = Date.now()
  let id, r
  try {
    // Someone can start Lovablood again with another address while this runs.
    const now = (await getHome()).sources.find(s => s.id === provider)
    if (now?.address !== source.address) throw new Error('Lovablood sends its requests somewhere else now.')
    const files = []
    if (picture) files.push(await (await fetch(`${at}/api/files?name=${picture}`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: readFileSync(new URL(`measured/${picture}`, import.meta.url)) })).text())
    const made = await ask({ text, files }, before)
    if (!made.ok) throw new Error(await made.text())
    id = before || await made.text()
    const [p, stopped] = await finished(id, began)
    r = measured(p, stopped)
    if (r) used = plus(used, r.spent)
    if (ending && r?.cut) throw new Error('Stopped by hand.')
    // A missing sign-in or a spent limit says nothing about the model, and would fail every other request too. But a
    // later step that isn't taken up, such as a picture for a model that sees none, is a result.
    const why = p.events.findLast(e => e.kind === 'fail')?.text ?? 'The work ended without a word.'
    if (!r && !before) throw new Error(why)
    r ??= { passed: false, cut: false, budget: false, wrong: why, checks: [], repairs: 0, tidied: 0, spent: p.spent }
  } catch (e) {
    console.error(e.message)
    run.ended = `Ended early, because ${request}${id ? ` (${id})` : ''} could not be measured. ${e.message}`
    break
  }
  const ms = Date.now() - began
  if (r.passed && browser) console.log(`${request}: passed Lovablood's own checks in ${clock(ms)}. Now it is used like a person would`)
  const check = !r.passed ? { result: 'no app', why: '', did: [] } : browser ? await judge(request, browser, at, id) : { result: 'unjudged', why: 'The independent checks were left out.', did: [] }
  run.rows.push({ request, text, project: id, kind: where.kind, ms, ...r, check, cost: costOf(r.spent, prices), verdict: null })
  run.models = used.models
  save(out, run)
  console.log(`${request}: ${check.result === 'no app' ? 'no app' : { works: 'works', "doesn't": 'doesn\'t do what was asked', unjudged: 'couldn\'t be judged' }[check.result]}, repairs: ${r.repairs}, ${clock(ms)}, ${known(r.spent) ? `${grouped(r.spent.tokens_in)} tokens in, ${grouped(r.spent.tokens_out)} out` : 'unknown tokens'}, cost: ${dollars(costOf(r.spent, prices))}${[check.why, r.wrong].filter(Boolean).map(w => `\n  ${w}`).join('')}`)
  if (!options['first-steps']) continue
  before = id
  if (!r.passed && request === 'first-app') { run.ended = 'The other two steps need an app to change, and there is none.'; break }
}
const left = requests.length - run.rows.length
if (left) run.ended = `${left} of the ${requests.length} requests ${left === 1 ? 'was' : 'were'} not measured. ${run.ended}`
run.finished = time()
save(out, run)
await browser?.close()
console.log(`\n${summary(run).join('\n')}\nThe report is ${out}, from ${KIND[where.kind] === 'stand-in' ? 'a stand-in, not a real run' : `a ${KIND[where.kind]}`}. Try each app at ${at}, write yes or no into the column "A person's verdict", and then:\n  node scripts/measure.mjs --count ${out}`)
process.exit(left ? 1 : 0)
