// An app's own check of a row: in the preview, where it runs in the sandbox, on an exported server, and in a
// published app with two servers on one bucket. Google Cloud is played by a stand-in. It also prints
// how long an insert takes with a check and without one.
//   node tests/checks.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/checks, starter/heart/check, starter/web/check, vein/check
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeBucket } from './fake_bucket.mjs'
import { fakeModel } from './fake_model.mjs'
import { blood, cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-checks-'))
const bin = join(home, 'bin')
mkdirSync(bin)
const port = await freePort(), live = await freePort(), second = await freePort()
const alone = [await freePort(), await freePort()]
const sleep = ms => new Promise(r => setTimeout(r, ms))
const bucket = await fakeBucket()

const put = (name, text) => { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755) }
const calls = join(home, 'calls'), given = join(home, 'given')
put('gcloud', `#!/bin/bash
echo "$*" >> ${calls}
case "$*" in
  "config list"*) echo '{"core":{"account":"someone@example.com","project":"my-classes-1"}}' ;;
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
    echo "https://classes.example.run.app" ;;
esac
`)
const real = execFileSync('which', ['curl'], { encoding: 'utf8' }).trim()
put('curl', `#!/bin/bash
args=()
for a in "$@"; do a="\${a/https:\\/\\/classes.example.run.app/http://127.0.0.1:${live}}"; args+=("\${a/=https/=http}"); done
case " $* " in *" -K - "*) ;; *) exec ${real} "\${args[@]}" ;; esac
sed 's#https://classes.example.run.app#http://127.0.0.1:${live}#' | ${real} "\${args[@]}"
`)

const source = readFileSync(join(root, 'tests/checks.blood'), 'utf8')
const plain = source.replace(/, check: \.By\(\w+\)/g, '').replace(', sees: ["classes"]', '')
// A check that reads a file, and one that looks at a table which `sees` doesn't name. The second has a test, as the guide asks.
const reaches = source.replace('pub fn may_join(c: vein.Check) -> Option<str> {', 'pub fn may_join(c: vein.Check) -> Option<str> needs { std.sys.Fs } {\n    if std.sys.Fs.exists("/etc/passwd") ?? false { return .Some("read") }')
const blind = source.replace(', sees: ["classes"]', '')
const tests = `namespace app

priv fn joins(places: str) -> vein.Check {
    vein.Check.new("signups", std.json.encode(Signup { class: "yoga" })).having("classes", "[{\\"id\\":\\"yoga\\",\\"places\\":\\"$places\\"}]").having("signups", "[{\\"id\\":\\"1\\",\\"class\\":\\"yoga\\"}]")
}

test "a full class takes nobody" {
    assert data().refuses(joins("1")) == .Some("This class is full.")
    assert data().refuses(joins("2")) is .None
}
`
const file = (path, content) => ({ tool: 'write_file', input: { path, content } })
const model = await fakeModel([
  file('app/app_tests.blood', 'namespace app\n\ntest "it has a name" { assert TITLE == "Studio classes" }\n'), file('app/app.blood', plain), { text: 'Done.' },
  // Its functions for the checks aren't used yet, which goes back to the model once.
  { text: 'They are for the next change.' },
  file('app/app.blood', reaches), { text: 'Done.' },
  file('app/app.blood', blind), file('app/app_tests.blood', tests), { text: 'Done.' },
  file('app/app.blood', source), { text: 'Classes can be full now.' },
])
const at = `http://localhost:${port}`
const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url }
const studio = spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] })
const started = [studio]
const post = (path, body = {}) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
const project = async id => (await fetch(`${at}/api/p/${id}`)).json()
async function finished(id) { for (let i = 0; i < 900; i++) { const p = await project(id); if (!p.running) return p; await sleep(200) } throw new Error('the turn never finished') }
async function until(check, what, seconds = 20) { for (let i = 0; i < seconds * 10; i++) { if (await check()) return; await sleep(100) } throw new Error('never happened: ' + what) }
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }
const browser = await chromium.launch()
let id, preview

/// One person at a server. `site` is where its addresses begin, and `from` where the person is.
function person(site, from = '') {
  let session = ''
  const ask = async (op, body = {}) => {
    const headers = { 'x-lovablood': '1', ...(from ? { 'x-forwarded-for': from } : {}), ...(session ? { 'x-session': session, cookie: 'session=' + session } : {}) }
    const r = await fetch(`${site}/_data/${op}`, { method: 'POST', headers, body: JSON.stringify(body) })
    const s = r.headers.get('x-session') ?? r.headers.get('set-cookie')?.match(/^session=([^;]*)/)?.[1]
    if (s) session = s
    return { status: r.status, text: await r.text() }
  }
  const add = (table, row) => ask('insert', { table, row: JSON.stringify(row) })
  return { ask, add, join: email => ask('sign-up', { email, password: 'correct horse' }) }
}
const manage = async (site, key, body) => {
  const r = await fetch(site, { method: 'POST', headers: { 'x-lovablood': '1', ...(key ? { 'x-manage-key': key } : {}) }, body: JSON.stringify(body) }), text = await r.text()
  assert.equal(r.status, 200, text)
  return JSON.parse(text)
}
const middle = list => list.sort((a, b) => a - b)[Math.floor(list.length / 2)]
const timed = async run => { const t = performance.now(); await run(); return performance.now() - t }

/// What has to hold wherever the check runs. `servers` are ways to the same data, `owner` is Lovablood's own way to it.
async function sound(servers, owner, alive) {
  const [site] = servers
  const yoga = (await owner({ op: 'insert', table: 'classes', row: '{"places":"1"}' })).id
  const guest = n => person(site, `10.0.0.${n}`)
  await step('the rule comes before the check, and a refusal is a sentence', async () => {
    const visitor = guest(1)
    assert.equal((await visitor.add('signups', { class: yoga })).status, 401)
    await visitor.join('visitor@example.com')
    assert.deepEqual(await visitor.add('signups', { class: 'nowhere' }), { status: 409, text: 'There is no such class.' })
    const long = await visitor.add('guests', { name: 'long' })
    assert.equal(long.status, 409)
    assert.match(long.text, /^<b>no<\/b> far too long .*\.\.\.$/)
    assert.ok(long.text.length <= 300)
    assert.deepEqual(await visitor.add('guests', { name: 'who' }), { status: 409, text: 'visitor@example.com true false' })
  })
  await step('one free place and twelve people at once: exactly one gets it', async () => {
    const people = []
    for (let i = 0; i < 12; i++) { const p = person(servers[i % servers.length], `10.0.1.${i}`); assert.equal((await p.join(`p${i}@example.com`)).status, 200); people.push(p) }
    const said = await Promise.all(people.map((p, i) => p.add('signups', { class: yoga, name: 'p' + i })))
    assert.deepEqual(said.map(r => r.status).sort(), [200, ...Array(11).fill(409)], JSON.stringify(said))
    assert.ok(said.filter(r => r.status === 409).every(r => r.text === 'This class is full.'))
    // Whoever has the place can change their row, though the class is full.
    const won = said.findIndex(r => r.status === 200), row = JSON.parse(said[won].text)
    assert.equal((await people[won].ask('update', { table: 'signups', id: row.id, row: JSON.stringify({ class: yoga, name: 'Sam' }) })).status, 200)
    assert.equal((await people[won].ask('delete', { table: 'signups', id: row.id })).status, 200)
    assert.equal((await people[(won + 1) % 12].add('signups', { class: yoga })).status, 200)
  })
  await step('a crash, an endless loop and too much memory refuse the row and nothing else', async () => {
    let n = 2
    for (const [name, why] of [['crash', /^it crashed: bounds_check in app:app\.goes_wrong at .*app\.blood:\d+/], ['loop', /^it took longer than a second$/], ['memory', /^it crashed/], ['deep', /^it crashed/], ['blind', /^it crashed: .*vein/]]) {
      const bad = guest(n++).add('guests', { name })
      // Meanwhile everybody else is served.
      const t = performance.now()
      assert.equal((await guest(n++).add('notes', { name: 'hello' })).status, 200)
      assert.ok(performance.now() - t < 900, `${name} held up another person for ${performance.now() - t} ms`)
      const r = await bad
      assert.equal(r.status, 500, name)
      assert.equal(r.text, 'This can\'t be saved right now, because the app couldn\'t check it. Nothing was changed.')
      const table = (await owner({ op: 'overview' })).tables.find(t => t.name === 'guests')
      assert.match(table.why, why, name)
      assert.ok(table.check && table.broke < 20000 && table.rows === 0)
      await alive()
    }
    assert.equal((await guest(n++).add('guests', { name: 'fine' })).status, 200)
    await until(async () => !execFileSync('ps', ['-A', '-ww', '-o', 'args='], { encoding: 'utf8' }).split('\n').some(l => l.includes(home) && / --check$|\/check$/.test(l)), 'no check is left running', 5)
  })
  await step('what the owner adds goes past the check', async () => {
    await owner({ op: 'insert', table: 'signups', row: '{"class":"nowhere"}' })
    await owner({ op: 'import', table: 'signups', id: '0123456789abcdef', rows: [{ class: 'nowhere' }] })
  })
}

/// Prints how long an insert takes. `notes` has no check, and `guests` has one that sees its own rows.
async function measure(where, site, owner) {
  let n = 0
  const one = table => timed(async () => assert.equal((await person(site, `10.9.${n >> 8}.${n++ & 255}`).add(table, { name: 'fine', about: 'x'.repeat(150) })).status, 200))
  const times = async table => { const all = []; for (let i = 0; i < 15; i++) all.push(await one(table)); return middle(all).toFixed(1) }
  const lines = [`few rows: ${await times('notes')} ms without a check, ${await times('guests')} ms with one`]
  const rows = Array.from({ length: 4900 }, (_, i) => ({ name: 'Person ' + i, about: 'x'.repeat(150) }))
  for (const table of ['notes', 'guests']) for (let i = 0; i < 7; i++) await owner({ op: 'import', table, id: `${i}`.repeat(16), rows: rows.slice(i * 700, i * 700 + 700) })
  lines.push(`4900 rows: ${await times('notes')} ms without a check, ${await times('guests')} ms with one`)
  for (const l of lines) console.log(`    ${where}, ${l}`)
}

try {
  await until(() => fetch(at + '/api/home').then(r => r.ok, () => false), 'the studio starts')
  const panel = body => manage(`${at}/api/p/${id}/data/preview`, '', body)

  await step('an app without a check gets no program for one', async () => {
    id = await (await post('/api/projects', { mode: 'build', text: 'Classes to join', provider: 'local', model: 'scripted' })).text()
    const p = await finished(id)
    assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
    assert.ok(!p.events.some(e => /own check/.test(e.text)))
    assert.ok(!existsSync(join(home, 'projects', id, '.lovablood/out/check')))
    assert.ok((await panel({ op: 'overview' })).tables.every(t => !t.check))
  })

  await step('a check that reaches for a file, or for a table it doesn\'t name, is sent back to the model', async () => {
    await post(`/api/p/${id}/ask`, { mode: 'build', text: 'A class can be full', provider: 'local', model: 'scripted' })
    const p = await finished(id), told = model.seen.map(s => JSON.stringify(s.body.messages.at(-1)))
    assert.equal(p.versions.length, 3, JSON.stringify(p.events, null, 1))
    assert.ok(told.some(t => /Types and ownership failed/.test(t) && /may_join/.test(t)), 'the compiler refuses an effect')
    assert.ok(told.some(t => /Tests failed/.test(t) && /check\.blood/.test(t)), 'the test finds the missing table')
    assert.ok(existsSync(join(home, 'projects', id, '.lovablood/out/check')))
    preview = at + p.preview.replace(/\/index\.html.*/, '')
  })

  await step('the Security screen names the tables', async () => {
    const found = await (await post(`/api/p/${id}/data/security`)).json()
    assert.match(found.find(f => /checks each row/.test(f.title)).title, /signups and guests/)
  })

  console.log('In the preview:')
  await sound([preview], panel, async () => { assert.equal(studio.exitCode, null); assert.ok((await fetch(at + '/api/home')).ok) })

  await step('the Database screen says that the owner goes past it, and what went wrong', async () => {
    const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
    page.setDefaultTimeout(15000)
    await page.goto(at)
    await page.getByRole('button', { name: /Studio classes/ }).first().click()
    const go = async name => { const more = page.getByRole('button', { name: 'More', exact: true }); if (await more.count()) await more.click(); await page.locator(`[data-key=s-${name}]`).click() }
    await go('database')
    await page.locator('[data-key=table-guests]').click()
    await page.getByText(/aren't checked/).waitFor()
    await page.getByText(/the check itself went wrong, and the row was refused: it crashed/).waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'checks-database.png') })
    await page.locator('[data-key=table-notes]').click()
    await page.getByText('Everyone reads and adds, without signing in.').waitFor()
    assert.equal(await page.getByText(/aren't checked/).count(), 0)
    // The person who uses the app reads the reason as text.
    const app = page.frameLocator('iframe[data-key=preview]')
    if (!await app.getByLabel('Class').isVisible()) await page.locator('.tabs [data-key=preview-tab]').click()
    await app.getByLabel('Class').fill('yoga')
    await app.getByRole('button', { name: 'Join' }).click()
    await app.getByText('Sign in first.').waitFor()
    await page.close()
  })
  await measure('Preview', preview, panel)

  await post(`/api/p/${id}/ask`, { mode: 'publish', new: 'my-classes-1', pick: 'us-central1', who: 'everyone' })
  const p = await finished(id)
  assert.ok(p.events.some(e => e.kind === 'live'), JSON.stringify(p.events.slice(-4), null, 1))
  const cwd = readFileSync(join(home, 'live.dir'), 'utf8').trim()
  assert.ok(!readFileSync(join(cwd, 'public/app.wasm')).includes('This class is full.'), 'the browser gets the check')
  const serve = async (args, port, extra) => {
    const s = spawn('./server', args, { cwd, stdio: 'ignore', env: { PATH: process.env.PATH, ...extra } })
    started.push(s)
    await until(() => fetch(`http://localhost:${port}/robots.txt`).then(r => r.ok, () => false), 'a server starts')
    return s
  }

  console.log('Published, with two servers on one bucket:')
  const other = await serve(['--public'], second, { PORT: String(second), HEART_BUCKET: readFileSync(join(home, 'live.bucket'), 'utf8').trim(), HEART_SECRETS: readFileSync(given, 'utf8'), HEART_GOOGLE: bucket.url, HEART_GOOGLE_META: bucket.url })
  const sites = [`http://localhost:${live}`, `http://localhost:${second}`]
  await sound(sites, body => manage(`${at}/api/p/${id}/data/live`, '', body), async () => { assert.equal(other.exitCode, null); for (const s of sites) assert.ok((await fetch(s)).ok) })

  console.log('Exported, with two servers on one folder:')
  const KEY = 'k'.repeat(40), extra = { HEART_DIR: join(home, 'kept'), HEART_SECRETS: JSON.stringify({ key: KEY }) }
  const both = []
  for (const port of alone) both.push(await serve(['--public'], port, { ...extra, PORT: String(port) }))
  const own = alone.map(port => `http://localhost:${port}`)
  const owner = body => manage(own[0] + '/_manage', KEY, body)
  await sound(own, owner, async () => { for (const [i, s] of both.entries()) { assert.equal(s.exitCode, null); assert.ok((await fetch(own[i])).ok) } })
  await measure('Exported server', own[0], owner)
  console.log('all passed')
} catch (error) {
  for (const f of ['build.log', 'live.log']) if (existsSync(join(home, f))) console.error(readFileSync(join(home, f), 'utf8').slice(-1500))
  throw error
} finally {
  const published = existsSync(join(home, 'live.pid')) && Number(readFileSync(join(home, 'live.pid'), 'utf8'))
  await cleanUp(home, [...started, published], browser, bucket, model)
}
