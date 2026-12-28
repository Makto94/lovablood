// Measures how often a request ends in a working app: builds each request below from nothing, through a
// Lovablood that is already running, with the model you choose. It uses your tokens, so it asks first,
// and no other script runs it. docs/measure.md says how to use it and what the table means.
//   node scripts/measure.mjs PROVIDER [MODEL] [--only NAME,NAME] [--minutes 60] [--out FILE] [--yes]
//   node scripts/measure.mjs --list
import { execFileSync } from 'node:child_process'
import { appendFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'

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

const stop = (why, code = 2) => { console.error(why); process.exit(code) }
const usage = 'node scripts/measure.mjs PROVIDER [MODEL] [--only NAME,NAME] [--minutes 60] [--out FILE] [--yes]\nnode scripts/measure.mjs --list\nIt needs a running Lovablood. PROVIDER is claude-code, anthropic, openai, gemini, openrouter or local.'
let options, words
try {
  ({ values: options, positionals: words } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, minutes: { type: 'string', default: '60' }, out: { type: 'string' }, yes: { type: 'boolean' }, list: { type: 'boolean' } } }))
} catch (e) { stop(`${e.message}\n${usage}`) }
if (options.list) { for (const [name, text] of REQUESTS) console.log(`${name}\n  ${text}\n`); process.exit() }
if (words.length < 1 || words.length > 2) stop(usage)
const minutes = Number(options.minutes)
if (!(minutes > 0)) stop('--minutes needs a number above 0.')
const wanted = options.only?.split(',') ?? REQUESTS.map(r => r[0])
for (const name of wanted) if (!REQUESTS.some(r => r[0] === name)) stop(`There is no request called ${name}. See --list.`)
const requests = REQUESTS.filter(r => wanted.includes(r[0]))

const at = `http://localhost:${process.env.LOVABLOOD_PORT || 4600}`
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: body ? JSON.stringify(body) : '' })
const home = await fetch(at + '/api/home').then(r => r.json()).catch(() => stop(`Lovablood isn't running at ${at}. Start it first, or set LOVABLOOD_PORT.`))
if (home.problem) stop(home.problem)
const source = home.sources.find(s => s.id === words[0]) ?? stop(`There is no provider ${words[0]}. Choose one of ${home.sources.map(s => s.id).join(', ')}.`)
if (!source.ready) stop(source.needs_key ? `${source.label} needs a key. Add it in Lovablood's model menu.` : `${source.label} isn't installed where Lovablood runs.`)
const provider = source.id, model = words[1] || source.model || stop(`Name the ${source.label} model to use.`)

console.log(`This builds ${requests.length} ${requests.length === 1 ? 'app' : 'apps'} with ${model} through ${source.label}, one after the other.
It uses your own tokens: your key pays for them, or they count towards your plan. The first real build on
record took 411,035 tokens in and 34,602 out, for one small app. The projects stay in Lovablood. Ctrl-C stops it.`)
if (!options.yes) {
  process.stdout.write('Type yes to start: ')
  const lines = createInterface({ input: process.stdin })
  const { value } = await lines[Symbol.asyncIterator]().next()
  lines.close()
  if (value?.trim().toLowerCase() !== 'yes') stop('\nNothing was started.', 1)
}

const date = new Date().toLocaleDateString('sv')
const out = options.out ?? `measure-${date}-${model.replace(/[^\w.-]+/g, '-')}.md`
const cell = s => String(s).replace(/\s+/g, ' ').replaceAll('|', '\\|').trim()
let commit = ''
try { commit = execFileSync('git', ['describe', '--always', '--dirty', '--match='], { cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch {}
// Rows are only added, so what you write into the file meanwhile stays. An older table is never replaced.
try {
  writeFileSync(out, `### ${date}, ${cell(model)} through ${source.label}

Requests from \`scripts/measure.mjs\`${commit && ` at ${commit}`}. "Does what was asked" is a person's verdict.

| Request | Passed the checks | Repairs | Time | Tokens in | Tokens out | Does what was asked | What went wrong | Project |
|---|---|---|---|---|---|---|---|---|
`, { flag: 'wx' })
} catch (e) { stop(e.code === 'EEXIST' ? `${out} is there already. Move it, or name another file with --out.` : e.message) }

// Ctrl-C takes effect at the next look, so that the work inside Lovablood is stopped too.
let ending = false
for (const name of ['SIGINT', 'SIGTERM']) process.on(name, () => { ending = true })

/// Waits for the work to end, and stops it when its time is up or the person has had enough.
async function finished(id, began) {
  const look = async () => { const r = await fetch(`${at}/api/p/${id}`); if (!r.ok) throw new Error(`Lovablood answered ${r.status} about ${id}.`); return r.json() }
  try {
    for (;;) {
      const p = await look()
      if (!p.running) return p
      if (ending || Date.now() - began > minutes * 60_000) { await post(`/api/p/${id}/stop`); return look() }
      await new Promise(r => setTimeout(r, 500))
    }
  } catch (e) { await post(`/api/p/${id}/stop`).catch(() => {}); throw e }
}

/// What the project's record says about its only request, or nothing when no model ever took it up.
function measured(p) {
  const of = kind => p.events.filter(e => e.kind === kind)
  if (p.events.every(e => e.kind === 'user' || e.kind === 'fail')) return
  const passed = of('version').length > 0, stopped = of('stop').length > 0
  const spent = of('usage').at(-1)?.text.match(/^([\d,]+) tokens in(?: \((.*?)\))?, ([\d,]+) out/)
  const wrong = of('fail').map(e => e.text)
  if (stopped) wrong.push(`Stopped after ${minutes} minutes.`)
  const failed = of('check').at(-1)
  if (!passed && failed && !failed.ok) wrong.push(`Last check: ${failed.text}.`)
  if (!passed && !wrong.length) wrong.push('The work ended without a change to the app.')
  return {
    passed, wrong: wrong.join(' '),
    repairs: Math.max(0, ...of('step').map(e => Number(e.text.match(/^Fixing what the checks found \((\d+) of/)?.[1] ?? 0))),
    // Lovablood writes the tokens down when a request ends by itself.
    tokensIn: spent ? spent[1] + (spent[2] ? ` (${spent[2]})` : '') : 'unknown', tokensOut: spent?.[3] ?? 'unknown',
  }
}

const clock = ms => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
let done = 0, passed = 0, early = ''
for (const [name, text] of requests) {
  if (ending) { early = 'Stopped by hand.'; break }
  console.log(`\n${name}: building`)
  const began = Date.now()
  let id, r
  try {
    const made = await post('/api/projects', { mode: 'build', text, provider, model })
    if (!made.ok) throw new Error(await made.text())
    id = await made.text()
    const p = await finished(id, began)
    r = measured(p)
    if (ending && p.events.some(e => e.kind === 'stop')) throw new Error('Stopped by hand.')
    // A missing sign-in or a spent limit says nothing about the model, and would fail every other request too.
    if (!r) throw new Error(p.events.find(e => e.kind === 'fail')?.text ?? 'The work ended without a word.')
  } catch (e) {
    console.error(e.message)
    early = `Ended early, because ${name}${id ? ` (${id})` : ''} could not be measured.`
    break
  }
  done++
  if (r.passed) passed++
  const time = clock(Date.now() - began)
  appendFileSync(out, `| ${[name, r.passed ? 'yes' : 'no', r.repairs, time, r.tokensIn, r.tokensOut, r.passed ? 'not judged yet' : 'no app', r.wrong, id].map(cell).join(' | ')} |\n`)
  console.log(`${name}: ${r.passed ? 'passed the checks' : 'did not pass'}, repairs: ${r.repairs}, ${time}, ${r.tokensIn} tokens in, ${r.tokensOut} out${r.wrong && `\n  ${r.wrong}`}`)
}
const total = `${passed} of ${done} passed the checks.${done < requests.length ? ` ${requests.length - done} of the ${requests.length} requests were not measured. ${early}` : ''}`
appendFileSync(out, `\n${total}\n`)
console.log(`\n${total}\nThe table is in ${out}. Try each app at ${at}, and write your verdict into the column "Does what was asked".`)
process.exit(early ? 1 : 0)
