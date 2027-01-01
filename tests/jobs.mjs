// The jobs of a built app: in the preview, on a server of its own, and in a published app that sleeps.
// Google Cloud and Resend are played by stand-ins. Nothing waits for a real day to pass: the test writes
// into the bucket that a job was due. The clock itself is tested in starter/heart/jobs_tests.blood.
//   node tests/jobs.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/timer, starter/heart/curl, starter/heart/jobs, starter/heart/mail, starter/heart/times, vein/data
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeBucket } from './fake_bucket.mjs'
import { fakeModel } from './fake_model.mjs'
import { blood, cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-jobs-'))
const bin = join(home, 'bin')
mkdirSync(bin)
const MAIL = 're_stand_in_for_a_key', MINUTE = 60000, DAY = 86400000
const port = await freePort(), live = await freePort(), alone = await freePort()
const sleep = ms => new Promise(r => setTimeout(r, ms))
const bucket = await fakeBucket()

// Resend, with its promise that one key sends one email. `mode` is how it behaves.
const letters = [], keys = new Map(), tries = []
let mode = 'fine'
const resend = createServer(async (req, res) => {
  let raw = ''
  for await (const c of req) raw += c
  const say = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  const key = req.headers['idempotency-key'], mail = JSON.parse(raw)
  tries.push({ key, mail })
  if (mode === 'down') return say(500, { message: 'Something went wrong' })
  if (mode === 'slow') await sleep(4000)
  if (keys.has(key) && keys.get(key) !== raw) return say(409, { name: 'invalid_idempotent_request', message: 'Used with a different payload' })
  if (!keys.has(key)) { keys.set(key, raw); letters.push(mail) }
  // It went out, and the app never hears so.
  if (mode === 'silent') return
  say(200, { id: 'x' })
})
await new Promise(r => resend.listen(0, '127.0.0.1', r))

const put = (name, text) => { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755) }
const calls = join(home, 'calls'), given = join(home, 'given')
put('gcloud', `#!/bin/bash
echo "$*" >> ${calls}
case "$*" in
  "config list"*) echo '{"core":{"account":"someone@example.com","project":"my-steps-1"}}' ;;
  *" describe "*) grep -q "$2 $3 create\\|$1 $2 create" ${calls} ;;
  "secrets versions add"*) cat > ${given} ;;
  "run deploy"*)
    for a in "$@"; do case "$a" in --source=*) cd "\${a#--source=}" ;; --set-env-vars=*) export "\${a#--set-env-vars=}" ;; esac; done
    BLOOD=${blood} ./build.sh > ${home}/build.log 2>&1 || { echo "ERROR: build failed" >&2; exit 1; }
    cd dist
    echo "$PWD" > ${home}/live.dir
    echo "$HEART_BUCKET" > ${home}/live.bucket
    PORT=${live} HEART_SECRETS="$(cat ${given})" HEART_GOOGLE=${bucket.url} HEART_GOOGLE_META=${bucket.url} setsid ./server --public > ${home}/live.log 2>&1 < /dev/null &
    echo $! > ${home}/live.pid
    echo "https://steps.example.run.app" ;;
esac
`)
const real = execFileSync('which', ['curl'], { encoding: 'utf8' }).trim()
put('curl', `#!/bin/bash
args=()
for a in "$@"; do a="\${a/https:\\/\\/steps.example.run.app/http://127.0.0.1:${live}}"; args+=("\${a/=https/=http}"); done
case " $* " in *" -K - "*) ;; *) exec ${real} "\${args[@]}" ;; esac
sed -e 's#https://steps.example.run.app#http://127.0.0.1:${live}#' -e 's#https://api.resend.com#http://127.0.0.1:${resend.address().port}#' | ${real} "\${args[@]}"
`)

const source = readFileSync(join(root, 'tests/jobs.blood'), 'utf8')
const wrong = s => [{ tool: 'write_file', input: { path: 'app/app.blood', content: s } }, { text: 'Done.' }]
const model = await fakeModel([
  { tool: 'write_file', input: { path: 'app/app_tests.blood', content: 'namespace app\n\ntest "it has a name" { assert TITLE == "Steady Steps" }\n' } },
  // The server's own tables, and a place that has no time: both go back to the model in words it can act on.
  ...wrong(source.replace('does: .Cleanup, table: "questions"', 'does: .Cleanup, table: "_users"')),
  ...wrong(source.replaceAll('Europe/Oslo', 'Europe/Osloo')),
  ...wrong(source),
])
const at = `http://localhost:${port}`, site = `http://localhost:${live}`
const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url }
const studio = spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] })
const started = [studio]
const post = (path, body = {}) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
const project = async id => (await fetch(`${at}/api/p/${id}`)).json()
async function finished(id) { for (let i = 0; i < 600; i++) { const p = await project(id); if (!p.running) return p; await sleep(200) } throw new Error('the turn never finished') }
async function until(check, what, seconds = 15) { for (let i = 0; i < seconds * 10; i++) { if (await check()) return; await sleep(100) } throw new Error('never happened: ' + what) }
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }
const browser = await chromium.launch()
let id, page, server
const data = async (where, body, status = 200) => {
  const r = await post(`/api/p/${id}/data/${where}`, body), text = await r.text()
  assert.equal(r.status, status, text)
  return r.headers.get('content-type').startsWith('application/json') ? JSON.parse(text) : text
}
const jobsOf = async where => Object.fromEntries((await data(where, { op: 'jobs' })).map(j => [j.job.name, j]))
const go = async name => { const more = page.getByRole('button', { name: 'More', exact: true }); if (await more.count()) await more.click(); await page.locator(`[data-key=s-${name}]`).click() }
const entry = n => 'log/' + String(n).padStart(20, '0')
const ask = (op, body = {}, headers = { 'x-lovablood': '1' }) => fetch(`${site}/_data/${op}`, { method: 'POST', headers, body: JSON.stringify(body) })
const knock = () => fetch(site + '/_jobs', { method: 'POST' })

/// What the published app has kept, read as it reads it itself.
const written = () => [...bucket.blobs.keys()].filter(n => n.startsWith('log/')).length
const rowsOf = table => {
  const rows = new Map()
  for (const n of [...bucket.blobs.keys()].filter(n => n.startsWith('log/')).sort()) for (const c of JSON.parse(bucket.blobs.get(n)).changes) if (c.table === table) { if (c.gone) rows.delete(c.row.id); else rows.set(c.row.id, c.row) }
  return rows
}
const write = (table, ...rows) => bucket.blobs.set(entry(written() + 1), Buffer.from(JSON.stringify({ by: 'the test', changes: rows.map(row => ({ table, gone: false, row })) })))
const stateOf = name => JSON.parse(rowsOf('_jobs').get(name).body)
const setState = (name, change) => { const row = rowsOf('_jobs').get(name), body = JSON.parse(row.body); change(body); write('_jobs', { ...row, body: JSON.stringify(body) }) }

const livePid = () => Number(readFileSync(join(home, 'live.pid'), 'utf8'))
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
async function asleep() {
  const pid = server?.pid ?? livePid()
  process.kill(pid, 'SIGKILL')
  await until(async () => server ? server.exitCode !== null || server.signalCode !== null : !alive(pid), 'the published server ends')
}
/// The next request finds a server that has just begun, as after a night on Cloud Run.
async function awake() {
  server = spawn('./server', ['--public'], { cwd: readFileSync(join(home, 'live.dir'), 'utf8').trim(), stdio: 'ignore', env: { ...env, PORT: String(live), HEART_BUCKET: readFileSync(join(home, 'live.bucket'), 'utf8').trim(), HEART_SECRETS: readFileSync(given, 'utf8'), HEART_GOOGLE: bucket.url, HEART_GOOGLE_META: bucket.url } })
  started.push(server)
  await until(() => fetch(site + '/robots.txt').then(r => r.ok, () => false), 'the published server starts')
}

try {
  await until(() => fetch(at + '/api/home').then(r => r.ok, () => false), 'the studio starts')

  await step('a job about a table of the server, or in no real place, is sent back to the model', async () => {
    id = await (await post('/api/projects', { mode: 'build', text: 'A page for bookings', provider: 'local', model: 'scripted' })).text()
    const p = await finished(id), told = JSON.stringify(model.seen.at(-1).body.messages)
    assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
    assert.match(told, /isn't declared/)
    assert.match(told, /Europe\/Osloo, which this computer doesn't know/)
    // The person reads that this version deletes something, once.
    const said = p.events.filter(e => e.kind === 'say' && /deletes data by itself/.test(e.text))
    assert.equal(said.length, 1)
    assert.match(said[0].text, /Every Sunday at 3:00 AM \(Europe\/Oslo\) it deletes the rows of questions that were added more than 30 days ago/)
  })

  await step('a preview runs a job when its button is pressed, and sends nothing', async () => {
    page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
    page.setDefaultTimeout(15000)
    await page.goto(at)
    await page.getByRole('button', { name: /Steady Steps/ }).first().click()
    const app = page.frameLocator('iframe[data-key=preview]')
    await app.getByLabel('Email').fill('ann@example.com')
    await app.getByLabel('Password').fill('correct horse')
    await app.getByRole('button', { name: 'Sign up' }).click()
    await app.getByLabel('Name').fill('Ann')
    await app.getByLabel('When').fill('2099-05-04T14:30')
    await app.getByRole('button', { name: 'Book' }).click()
    await app.getByText('Ann: 2099-05-04T14:30').waitFor()
    await data('preview', { op: 'insert', table: 'questions', row: '{"text":"new"}' })
    // A question from forty days ago.
    const log = join(home, 'projects', id, '.lovablood/data/log'), n = readdirSync(log).length + 1
    writeFileSync(join(home, 'projects', id, '.lovablood/data', entry(n)), JSON.stringify({ by: 'the test', changes: [{ table: 'questions', gone: false, row: { id: 'old', owner: '', at: Date.now() - 40 * DAY, body: '{"text":"old"}' } }] }))
    // The address for timers does nothing here.
    const base = (await project(id)).preview.replace(/index\.html.*$/, '')
    assert.equal((await fetch(new URL(base + '_jobs', at), { method: 'POST' })).status, 200)
    assert.deepEqual((await data('preview', { op: 'jobs' })).map(j => [j.next, j.runs.length]), [[0, 0], [0, 0], [0, 0]])

    await go('jobs')
    await page.getByText('Looks every hour').waitFor()
    for (const name of ['morning', 'today', 'tidy']) {
      const row = page.locator(`[data-key=job-${name}]`)
      await row.getByRole('button', { name: 'Try it' }).click()
      await row.getByText(/^Just now: /).waitFor()
    }
    await page.getByText('Just now: An email with 1 new row.').waitFor()
    await page.getByText('Just now: 1 reminder.').waitFor()
    await page.getByText('Just now: Deleted 1 row older than 30 days.').waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'jobs-preview.png') })
    assert.deepEqual((await data('preview', { op: 'rows', table: 'questions' })).map(r => r.text), ['new'])
    assert.deepEqual((await data('preview', { op: 'mail' })).map(m => [m.to, m.subject, m.text, m.state]), [['ann@example.com', 'See you soon, Ann', 'You booked 2099-05-04T14:30.', 'preview'], ['', 'New bookings: 1', 'Ann on 2099-05-04T14:30\n', 'preview']])
    assert.equal(tries.length, 0)
    await go('emails')
    await page.getByText('New bookings: {count}').waitFor()
    await page.getByText('See you soon, Ann').waitFor()
  })

  await step('the publish window says what will be deleted, and what the timer adds', async () => {
    const button = page.getByRole('button', { name: 'Connect', exact: true })
    await button.click()
    await page.getByLabel('Resend key').fill(MAIL)
    await page.getByLabel(/^Sender/).fill('Steps <hello@example.com>')
    await page.getByLabel('Your own address').fill('owner@example.com')
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByText('From Steps <hello@example.com>.').waitFor()
    await page.locator('.tabs [data-key=preview-tab]').click()
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByText(/^This version deletes data by itself. Delete rows of questions added more than 30 days ago\./).waitFor()
    await page.getByText(/sets up one Cloud Scheduler timer/).waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'jobs-publish.png') })
    await page.locator('[data-key=cloud-who]').selectOption('everyone')
    await page.locator('[data-key=publish-now]').click()
    await page.getByText('Open live app').waitFor({ timeout: 180000 })
    // The jobs are at 08:00, at 03:00 and at every full hour.
    await until(() => /scheduler jobs create/.test(readFileSync(calls, 'utf8')), 'the timer is made')
    const [timer, ...more] = readFileSync(calls, 'utf8').split('\n').filter(c => /^scheduler/.test(c))
    assert.match(timer, /^scheduler jobs create http app-\S+ .*--schedule=2 \* \* \* \* .*--uri=https:\/\/steps\.example\.run\.app\/_jobs --http-method=post /)
    assert.deepEqual(more, [])
    await until(async () => (await project(id)).timer, 'the timer is on record')
  })

  const visitor = await (await browser.newContext()).newPage()
  visitor.setDefaultTimeout(15000)
  await step('a visit makes the published app look, and a new cleanup waits a day', async () => {
    await visitor.goto(site)
    await until(() => rowsOf('_jobs').size === 3, 'the jobs are on record')
    await visitor.getByLabel('Email').fill('kim@example.com')
    await visitor.getByLabel('Password').fill('correct horse')
    await visitor.getByRole('button', { name: 'Sign up' }).click()
    await visitor.getByLabel('Name').fill('Kim')
    await visitor.getByLabel('When').fill('2099-05-04T14:30')
    await visitor.getByRole('button', { name: 'Book' }).click()
    await visitor.getByText('Kim: 2099-05-04T14:30').waitFor()
    const j = await jobsOf('live')
    assert.ok(j.morning.wait > 0 && j.morning.wait <= DAY + 3600000 && j.today.wait <= 3600000 && j.tidy.wait >= DAY - MINUTE)
    assert.ok(Object.values(j).every(x => x.runs.length === 0 && !x.no_zone))
    assert.equal(tries.length, 0)
  })

  await step('a browser can neither start, change nor read a job', async () => {
    const before = written()
    for (const table of ['_jobs', '_reminded', '_mail']) for (const op of ['list', 'insert', 'update', 'delete']) assert.equal((await ask(op, { table, id: 'morning', row: '{"next":0}' })).status, 404)
    assert.equal((await ask('try-job', { id: 'morning' })).status, 404)
    for (const op of ['jobs', 'try-job']) assert.equal((await fetch(site + '/_manage', { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ op, id: 'morning' }) })).status, 403)
    await data('live', { op: 'try-job', id: 'morning' }, 403)
    const r = await fetch(site + '/_jobs', { method: 'POST', body: '{"job":"morning","now":true}' })
    assert.deepEqual([r.status, await r.text()], [200, '{}'])
    assert.deepEqual([written(), tries.length], [before, 0])
  })

  await step('a thousand calls write nothing', async () => {
    const before = written(), t = Date.now()
    for (let i = 0; i < 20; i++) for (const r of await Promise.all(Array.from({ length: 50 }, knock))) assert.equal(r.status, 200)
    assert.equal(written(), before)
    assert.ok(Date.now() - t < 10000, `they took ${Date.now() - t} ms`)
  })

  const oslo = ms => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Oslo' }).slice(0, 16).replace(' ', 'T')
  await step('an app that slept through its jobs shows its page at once, and does each job once', async () => {
    await asleep()
    const now = Date.now(), kim = [...rowsOf('_users').keys()][0]
    // Everything began four days ago, and each job was due two or three times since.
    for (const name of ['morning', 'today', 'tidy']) setState(name, s => { s.since = s.told = now - 4 * DAY; s.next = now - 3 * DAY })
    write('bookings', { id: 'soon', owner: kim, at: now - 3 * DAY, body: JSON.stringify({ name: 'Kim', day: oslo(now - 5 * MINUTE) }) })
    write('questions', { id: 'old', owner: '', at: now - 40 * DAY, body: '{"text":"old"}' }, { id: 'new', owner: '', at: now - 5 * DAY, body: '{"text":"new"}' })
    mode = 'slow'
    await awake()
    const t = Date.now()
    await visitor.goto(site)
    await visitor.getByText('Kim: 2099-05-04T14:30').waitFor()
    assert.ok(Date.now() - t < 3000 && letters.length === 0, `the page took ${Date.now() - t} ms`)
    // Others call at the same time, and later.
    await Promise.all(Array.from({ length: 20 }, knock))
    await until(() => stateOf('tidy').runs[0]?.state === 'done', 'all jobs are done', 30)
    mode = 'fine'
    for (let i = 0; i < 20; i++) await knock()
    // The booking of the last minute is for the next summary.
    assert.deepEqual(letters.map(l => [l.to[0], l.subject]).sort(), [['kim@example.com', 'See you soon, Kim'], ['owner@example.com', 'New bookings: 1']])
    assert.equal(tries.length, 2)
    assert.deepEqual([...rowsOf('questions').keys()], ['new'])
    const j = await jobsOf('live')
    assert.ok(Object.values(j).every(x => x.runs.length === 1 && x.runs[0].state === 'done' && x.wait > 0), JSON.stringify(j))
    await go('jobs')
    await page.locator('[data-key=where-live]').click()
    await page.getByText(/: An email with 1 new row\./).waitFor()
    await page.getByText(/, next due in /).first().waitFor()
    await page.getByText(/a timer in your Google Cloud wakes it once an hour/).waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'jobs-live.png') })
  })

  await step('a run that stopped halfway is tried again, and Resend sends one email', async () => {
    const before = letters.length
    await asleep()
    setState('morning', s => { s.told = Date.now() - 4 * DAY; s.next = Date.now() - 1000 })
    mode = 'silent'
    await awake()
    knock().catch(() => {})
    await until(() => letters.length === before + 1, 'Resend has the email')
    await asleep()
    assert.deepEqual([stateOf('morning').runs[0].state, stateOf('morning').runs[0].tries], ['running', 1])
    mode = 'fine'
    await awake()
    // It may still be someone's: nobody else takes it for ten minutes.
    await knock()
    assert.equal(stateOf('morning').runs[0].tries, 1)
    await asleep()
    setState('morning', s => { s.runs[0].retry = Date.now() - 1000 })
    await awake()
    await knock()
    assert.deepEqual([stateOf('morning').runs[0].state, stateOf('morning').runs[0].tries], ['done', 2])
    assert.equal(tries.at(-1).key, tries.at(-2).key)
    assert.equal(letters.length, before + 1, 'the owner got the email twice')
  })

  await step('an email that fails is tried again later, and the person sees why', async () => {
    const before = letters.length
    await asleep()
    setState('morning', s => { s.told = Date.now() - 4 * DAY; s.next = Date.now() - 1000 })
    mode = 'down'
    await awake()
    await knock()
    const failed = stateOf('morning').runs[0]
    assert.deepEqual([failed.state, failed.note], ['waiting', "It didn't go out: Something went wrong"])
    assert.ok(failed.retry > Date.now() + 30000 && failed.retry < Date.now() + 90000)
    for (let i = 0; i < 20; i++) await knock()
    assert.equal(stateOf('morning').runs[0].tries, 1)
    await asleep()
    setState('morning', s => { s.runs[0].retry = Date.now() - 1000 })
    mode = 'fine'
    await awake()
    await knock()
    assert.equal(stateOf('morning').runs[0].state, 'done')
    assert.equal(letters.length, before + 1)
  })

  await step('someone with a great many reminders keeps nobody else from theirs', async () => {
    const before = letters.length, now = Date.now(), [kim, person] = [...rowsOf('_users').entries()][0]
    await asleep()
    write('_users', { ...person, id: 'lee', body: JSON.stringify({ ...JSON.parse(person.body), email: 'lee@example.com' }) })
    write('bookings', ...Array.from({ length: 45 }, (_, i) => ({ id: `many${i}`, owner: kim, at: now - DAY, body: JSON.stringify({ name: 'Kim', day: oslo(now - 10 * MINUTE) }) })),
      { id: 'one', owner: 'lee', at: now - DAY, body: JSON.stringify({ name: 'Lee', day: oslo(now - 5 * MINUTE) }) })
    setState('today', s => { s.next = now - 1000 })
    await awake()
    await knock()
    const to = letters.slice(before).map(l => l.to[0])
    assert.deepEqual([to.filter(a => a === 'kim@example.com').length, to.filter(a => a === 'lee@example.com').length], [20, 1])
    // The others aren't lost: they wait for the next hour.
    assert.deepEqual([stateOf('today').runs[0].state, stateOf('today').runs[0].tries], ['waiting', 0])
    assert.match(stateOf('today').runs[0].note, /The rest waits/)
  })

  await step('an exported app on a computer of your own keeps time without any visitor', async () => {
    const folder = join(home, 'alone'), now = Date.now(), before = letters.length
    const state = { ...stateOf('morning'), mark: 'another', since: now - 4 * DAY, told: now - 4 * DAY, next: now - 1000, runs: [] }
    mkdirSync(join(folder, 'log'), { recursive: true })
    writeFileSync(join(folder, entry(1)), JSON.stringify({ by: 'the test', changes: [
      { table: '_jobs', gone: false, row: { id: 'morning', owner: '', at: now, body: JSON.stringify(state) } },
      { table: 'bookings', gone: false, row: { id: 'a', owner: 'x', at: now - DAY, body: '{"name":"Lee","day":"soon"}' } }] }))
    started.push(spawn('./server', [String(alone)], { cwd: readFileSync(join(home, 'live.dir'), 'utf8').trim(), stdio: 'ignore', env: { ...env, HEART_DIR: folder, HEART_SECRETS: readFileSync(given, 'utf8') } }))
    await until(() => letters.length > before, 'the summary', 40)
    assert.deepEqual([letters.at(-1).subject, letters.at(-1).text], ['New bookings: 1', 'Lee on soon\n'])
  })
  console.log('all passed')
} catch (error) {
  for (const c of browser.contexts()) for (const [i, p] of c.pages().entries()) await p.screenshot({ path: `/tmp/jobs-failed-${browser.contexts().indexOf(c)}-${i}.png` }).catch(() => {})
  for (const f of ['build.log', 'live.log']) if (existsSync(join(home, f))) console.error(readFileSync(join(home, f), 'utf8').slice(-1500))
  throw error
} finally {
  const published = existsSync(join(home, 'live.pid')) && livePid()
  await cleanUp(home, [...started, published], browser, bucket, model, resend)
}
