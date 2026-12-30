// Apps that show what other people change by themselves: in the preview, and between browsers on the app's own
// server. It also counts the questions of an open page and measures how long one takes. The model is scripted.
//   node tests/live.mjs
// In the Lab: after a change to starter/heart/answer, starter/heart/state, starter/heart/watch, starter/web/data, vein/host.js
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { blood, cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-live-'))
const port = await freePort(), alone = await freePort()
const at = `http://localhost:${port}`, site = `http://localhost:${alone}`, KEY = 'k'.repeat(40)
const sleep = ms => new Promise(r => setTimeout(r, ms))
const source = readFileSync(join(root, 'tests/board.blood'), 'utf8')
const model = await fakeModel([
  { tool: 'write_file', input: { path: 'app/app_tests.blood', content: 'namespace app\n\ntest "it has a name" { assert TITLE == "Board" }\n' } },
  // A table that isn't declared would never change: the proof says so.
  { tool: 'write_file', input: { path: 'app/app.blood', content: source.replace('watch("tasks"', 'watch("task"') } },
  { text: 'Done.' },
  { tool: 'write_file', input: { path: 'app/app.blood', content: source } },
  { text: 'Your board follows what others do.' },
])
const env = { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url }
const started = [spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] })]
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
async function until(check, what, tries = 300) { for (let i = 0; i < tries; i++) { if (await Promise.resolve().then(check).catch(() => false)) return; await sleep(100) } throw new Error('never happened: ' + what) }
const step = async (name, run) => { const t = Date.now(), more = await run(); console.log(`ok  ${name}${more ? ': ' + more : ''} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }
const browser = await chromium.launch()
const manage = async q => { const r = await fetch(site + '/_manage', { method: 'POST', headers: { 'x-lovablood': '1', 'x-manage-key': KEY }, body: JSON.stringify(q) }); assert.equal(r.status, 200, await r.clone().text()); return r.json() }
const add = (table, text) => manage({ op: 'insert', table, row: JSON.stringify({ text }) })
let server, inner, id
// A server that starts again can't have its old port while connections to it are still ending. So browsers reach
// it through this one, wherever it is.
const door = createServer(from => { const to = connect(inner, 'localhost'); from.on('error', () => to.destroy()); to.on('error', () => from.destroy()); from.pipe(to).pipe(from) })
await new Promise(done => door.listen(alone, done))

async function start() {
  inner = await freePort()
  server = spawn('./server', [String(inner)], { cwd: join(home, 'copy/dist'), env: { ...process.env, HEART_DIR: join(home, 'kept'), HEART_SECRETS: JSON.stringify({ key: KEY }) }, stdio: 'ignore' })
  started.push(server)
  await until(async () => (await fetch(site)).ok, 'the server starts')
}
async function signUp(where, email) {
  await where.getByLabel('Email').fill(email)
  await where.getByLabel('Password').fill('correct horse')
  await where.getByRole('button', { name: 'Sign up' }).click()
  await where.getByText('Signed in as ' + email).waitFor()
}
// A page of its own, with what it asked and was answered.
async function visitor(email, clock) {
  const context = await browser.newContext(), page = await context.newPage()
  page.setDefaultTimeout(15000)
  const v = { context, page, asked: 0, open: 0, lists: 0, answers: [] }
  page.on('request', r => { if (r.url().endsWith('/_data/changes')) { v.asked++; v.open++ } if (r.url().includes('/_data/list')) { v.lists++; v.open++ } })
  page.on('requestfailed', r => { if (/_data\/(changes|list)/.test(r.url())) v.open-- })
  page.on('requestfinished', async r => { if (/_data\/(changes|list)/.test(r.url())) v.open--; if (r.url().endsWith('/_data/changes')) v.answers.push(await (await r.response()).text().catch(() => '')) })
  if (clock) await page.clock.install()
  await page.goto(site)
  if (email) await signUp(page, email)
  return v
}
const quiet = async v => { await until(() => v.asked > 1 && v.answers.at(-1) === '{}', 'the page is up to date') }

try {
  await until(async () => (await fetch(at + '/api/home')).ok, 'the studio starts')
  await step('the proof refuses an app that watches a table it does not declare', async () => {
    id = await (await post('/api/projects', { mode: 'build', text: 'A shared board', provider: 'local', model: 'scripted' })).text()
    let p
    do { await sleep(200); p = await (await fetch(`${at}/api/p/${id}`)).json() } while (p.running)
    assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
    assert.match(JSON.stringify(model.seen[3].body.messages.at(-1)), /every table that the app watches from the start is declared/)
  })

  await step('the preview, whose frame has no origin, shows a row that came from elsewhere', async () => {
    const page = await browser.newPage({ viewport: { width: 1360, height: 850 } })
    page.setDefaultTimeout(15000)
    let asked = 0
    page.on('request', r => { if (r.url().endsWith('/_data/changes') && r.method() === 'POST') asked++ })
    await page.goto(at)
    await page.getByRole('button', { name: /Board/ }).first().click()
    const app = page.frameLocator('iframe[data-key=preview]')
    await signUp(app, 'sam@example.com')
    const text = 'From the Database screen'
    assert.equal((await post(`/api/p/${id}/data/preview`, { op: 'insert', table: 'tasks', row: JSON.stringify({ text }) })).status, 200)
    await app.getByText(text).waitFor()
    // Nothing more to say, so the lists come to rest although each request reads the folder anew.
    let lists = 0
    await sleep(4000)
    page.on('request', r => { if (r.url().includes('/_data/list') && r.method() === 'POST') lists++ })
    const before = asked
    await sleep(7000)
    assert.equal(lists, 0, 'the preview lists again and again')
    assert.ok(asked - before >= 1 && asked - before <= 3, `${asked - before} questions in 7 s`)
    await page.close()
  })

  await step('the app builds without Lovablood, and the server draws its page', async () => {
    execFileSync('git', ['clone', '-q', join(home, 'projects', id), join(home, 'copy')])
    execFileSync('./build.sh', { cwd: join(home, 'copy'), env: { ...process.env, BLOOD: blood }, stdio: ['ignore', 'ignore', 'inherit'] })
    await start()
    assert.match(await (await fetch(site)).text(), /<h1[^>]*>Board<\/h1>/)
  })

  const ann = await visitor('ann@example.com'), bob = await visitor('bob@example.com')
  const put = async (who, text, button = 'Add') => { await who.page.getByLabel('New').fill(text); await who.page.getByRole('button', { name: button, exact: true }).click() }
  await step('a new task shows on the other page, and a private note leaves no trace there', async () => {
    await quiet(bob)
    const t = Date.now()
    await put(ann, 'Buy paint')
    await bob.page.getByText('Buy paint').waitFor()
    const took = Date.now() - t
    assert.ok(took < 5000, `${took} ms`)
    await sleep(3500)
    await quiet(bob)
    const from = bob.answers.length, lists = bob.lists
    for (const text of ['one', 'two', 'three']) { await put(ann, text, 'Note'); await ann.page.locator('.note', { hasText: text }).waitFor(); await sleep(1500) }
    await sleep(3500)
    assert.ok(bob.answers.length > from + 1)
    assert.deepEqual(new Set(bob.answers.slice(from)), new Set(['{}']))
    assert.equal(bob.lists, lists)
    return `${took} ms`
  })

  await step('what someone types stays while lists arrive, also when the task is deleted', async () => {
    await bob.page.getByRole('button', { name: 'Change' }).click()
    const field = bob.page.getByLabel('Edit')
    await field.fill('Buy green paint')
    await field.press('Home')
    for (const text of ['Call Kim', 'Sweep']) { await put(ann, text); await bob.page.getByText(text).waitFor(); await bob.page.keyboard.type('x') }
    await ann.page.locator('.task', { hasText: 'Buy paint' }).getByRole('button', { name: 'Remove' }).click()
    await bob.page.locator('.task', { hasText: 'Buy paint' }).waitFor({ state: 'detached' })
    await bob.page.keyboard.type('x')
    assert.equal(await field.inputValue(), 'xxxBuy green paint')
    assert.ok(await field.evaluate(n => n === document.activeElement && n.selectionStart === 3), 'the cursor moved')
    await bob.page.getByRole('button', { name: 'Save' }).click()
    await bob.page.getByText("That row doesn't exist.").waitFor()
    assert.equal(await field.inputValue(), 'xxxBuy green paint')
  })

  await step('a list that got lost is made up for', async () => {
    let lost = 0
    await bob.page.route('**/_data/list*', r => { if (lost++) r.continue(); else r.abort() })
    await add('tasks', 'After a lost list')
    await bob.page.getByText('After a lost list').waitFor()
    assert.ok(lost > 1)
    await bob.page.unroute('**/_data/list*')
  })

  // Where there is only this computer, as in the Lab's sandbox, a browser never says that it is back online.
  if (!await bob.page.evaluate(() => navigator.onLine)) console.log('skipped: a page after a lost connection, because the browser has no network')
  else await step('after a lost connection the page catches up at once', async () => {
    await bob.context.setOffline(true)
    await add('tasks', 'While Bob was away')
    await sleep(9000)
    assert.equal(await bob.page.getByText('While Bob was away').count(), 0)
    const t = Date.now()
    await bob.context.setOffline(false)
    await bob.page.getByText('While Bob was away').waitFor()
    assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`)
  })

  await step('a server that starts again brings no needless lists, and no change is missed', async () => {
    await sleep(3500)
    await quiet(bob)
    const lists = bob.lists, n = bob.answers.length
    server.kill()
    await new Promise(r => server.on('exit', r))
    await start()
    await until(() => bob.answers.length > n + 1, 'the page asks the new server')
    assert.equal(bob.lists, lists)
    server.kill()
    await new Promise(r => server.on('exit', r))
    await start()
    await add('tasks', 'Right after the start')
    await bob.page.getByText('Right after the start').waitFor()
  })

  await step('signing out in another tab closes the list here', async () => {
    const other = await bob.context.newPage()
    await other.goto(site)
    await other.getByRole('button', { name: 'Sign out' }).click()
    await bob.page.locator('.task').first().waitFor({ state: 'detached' })
    await other.close()
  })
  await ann.context.close()
  await bob.context.close()

  await step('questions in a minute', async () => {
    const v = await visitor('cara@example.com', true)
    // The page's clock runs fast, and waits for each answer.
    const minute = async touch => {
      const from = v.asked
      for (let i = 0; i < 120; i++) {
        if (touch && i % 20 === 0) await v.page.keyboard.press('Shift')
        await v.page.clock.runFor(500)
        await until(() => v.open === 0, 'an answer')
      }
      return v.asked - from
    }
    await minute(true)
    const active = await minute(true)
    const resting = []
    for (let i = 0; i < 7; i++) resting.push(await minute(false))
    const hide = yes => v.page.evaluate(yes => { Object.defineProperty(document, 'hidden', { get: () => yes, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }, yes)
    await hide(true)
    const hidden = await minute(false)
    await add('tasks', 'While it was hidden')
    const from = v.asked
    await hide(false)
    // Its clock stands still now: this question isn't one that was due.
    await v.page.getByText('While it was hidden').waitFor()
    assert.equal(v.asked - from, 1)
    assert.ok(active >= 17 && active <= 21, `active ${active}`)
    assert.ok(resting.at(-1) <= 3 && resting.at(-1) >= 1, `resting ${resting}`)
    assert.equal(hidden, 0)
    await v.context.close()
    return `${active} while someone uses it, then ${resting.join(', ')} in the minutes after, ${hidden} while hidden`
  })

  await step('one question with 20,000 rows of 1 KB', async () => {
    for (let n = 0; n < 4; n++) await manage({ op: 'import', id: `00000000000000a${n}`, table: 'tasks', rows: Array.from({ length: 5000 }, (_, i) => ({ text: `${n} ${i} ` + 'x'.repeat(1000) })) })
    let cookie = ''
    const ask = async (op, body) => { const r = await fetch(`http://localhost:${inner}/_data/${op}`, { method: 'POST', headers: { 'x-lovablood': '1', cookie }, body: JSON.stringify(body) }); if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return r }
    await ask('sign-up', { email: 'dan@example.com', password: 'correct horse' })
    const marks = { tasks: '', notes: '' }
    const question = async () => {
      const t = performance.now(), r = await (await ask('changes', { tables: Object.entries(marks).map(([name, mark]) => ({ name, mark })) })).json()
      Object.assign(marks, r.marks)
      return [performance.now() - t, r]
    }
    await question()
    const same = [], new_ = []
    for (let i = 0; i < 300; i++) { const [ms, r] = await question(); assert.equal(r.marks, undefined); same.push(ms) }
    for (let i = 0; i < 20; i++) { await add('tasks', 'new ' + i); const [ms, r] = await question(); assert.ok(r.marks.tasks); new_.push(ms) }
    const t = performance.now(), rows = (await (await ask('list', { table: 'tasks' })).text()).length, list = performance.now() - t
    const mid = xs => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)], late = xs => xs[Math.floor(xs.length * 0.95)]
    const out = `${mid(same).toFixed(2)} ms when nothing changed (95 of 100 under ${late(same).toFixed(2)}), ${mid(new_).toFixed(2)} ms after a change, a list of ${rows} letters ${list.toFixed(0)} ms`
    assert.ok(mid(same) < 20, out)
    return out
  })

  await step('a busy server asks pages to wait longer, and takes it back', async () => {
    const one = () => fetch(`${site}/_data/changes`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: '{"tables":[{"name":"tasks","mark":"-"}]}' }).then(r => r.json())
    let wait = 0, n = 0
    const until_ = Date.now() + 7000
    await Promise.all(Array.from({ length: 16 }, async () => { while (Date.now() < until_) { wait = Math.max(wait, (await one()).wait ?? 0); n++ } }))
    assert.ok(wait > 3 && wait <= 60, `wait ${wait}`)
    const v = await visitor('', false)
    await sleep(8000)
    // It has heard so with its first question, and doesn't ask a second time yet.
    assert.equal(v.asked, 1, `${v.asked} questions`)
    await until(async () => (await one()).wait === undefined, 'it is quiet again', 400)
    return `${Math.round(n / 7)} questions a second made it ${wait} s`
  })
  console.log('all passed')
} finally { await cleanUp(home, started, browser, model, door) }
