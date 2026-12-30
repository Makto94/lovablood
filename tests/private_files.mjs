// Files that open only to people who may read their row: in the preview, where a picture can send neither a
// cookie nor a header, and on the app's own server, asked over HTTP as different people. The model is
// scripted, and what Stripe said about a subscription is written into the server's data.
//   node tests/private_files.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to starter/heart/answer, starter/heart/files, starter/heart/serve, starter/web/data
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { blood, cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-private-files-'))
const port = await freePort(), alone = await freePort()
const at = `http://localhost:${port}`, site = `http://localhost:${alone}`
const sleep = ms => new Promise(r => setTimeout(r, ms))
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64')
const source = readFileSync(join(root, 'tests/papers.blood'), 'utf8')
const model = await fakeModel([
  { tool: 'write_file', input: { path: 'app/app_tests.blood', content: 'namespace app\n\ntest "it has a name" { assert TITLE == "Papers" }\n' } },
  // No table could hold a file: the proof refuses that in words the model can act on.
  { tool: 'write_file', input: { path: 'app/app.blood', content: source.replace(/tables: \[.*\]\n/, '').replace(/ +prices: .*\n/, '') } },
  { text: 'Done.' },
  { tool: 'write_file', input: { path: 'app/app.blood', content: source } },
  { text: 'Your papers are private.' },
])
const env = { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url }
const started = [spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] })]
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
async function until(check, what) { for (let i = 0; i < 150; i++) { if (await Promise.resolve().then(check).catch(() => false)) return; await sleep(100) } throw new Error('never happened: ' + what) }
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }
const browser = await chromium.launch()
const shows = (where, yes = true) => until(() => where.locator('.paper img').first().evaluate((i, yes) => i.complete && (i.naturalWidth === 1) === yes, yes), yes ? 'the picture shows' : 'the picture is refused')
let id

async function keeps(where, email) {
  await where.getByLabel('Email').fill(email)
  await where.getByLabel('Password').fill('correct horse')
  await where.getByRole('button', { name: 'Sign up' }).click()
  await where.getByText('Signed in as ' + email).waitFor()
  await where.locator('input[type=file]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: DOT })
  await where.getByText('Ready: dot.png').waitFor()
  await where.getByRole('button', { name: 'Keep it' }).click()
  await shows(where)
}

// Someone at the app's own server, with nothing but a cookie, as an <img> has.
function someone() {
  let cookie = ''
  const ask = async (op, body) => {
    const r = await fetch(`${site}/_data/${op}`, { method: 'POST', headers: { 'x-lovablood': '1', cookie }, body: JSON.stringify(body) })
    if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
    return { status: r.status, body: await r.text() }
  }
  return {
    ask,
    add: async (kind = 'image/png', body = DOT, name = 'dot.png') => (await (await fetch(`${site}/_files?name=${name}`, { method: 'POST', headers: { 'x-lovablood': '1', 'content-type': kind, cookie }, body })).json()).id,
    row: async (table, row) => { const r = await ask('insert', { table, row: JSON.stringify(row) }); return r.status === 200 ? JSON.parse(r.body).id : r.status },
    get: (file, headers = {}, method = 'GET') => fetch(`${site}/_files/${file}`, { method, headers: { ...headers, ...(cookie && { cookie }) } }),
  }
}

try {
  await until(async () => (await fetch(at + '/api/home')).ok, 'the studio starts')
  await step('files that follow rows without a table are sent back to the model', async () => {
    id = await (await post('/api/projects', { mode: 'build', text: 'Private papers', provider: 'local', model: 'scripted' })).text()
    let p
    for (let i = 0; i < 600; i++) { p = await (await fetch(`${at}/api/p/${id}`)).json(); if (!p.running) break; await sleep(200) }
    assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
    assert.match(JSON.stringify(model.seen[3].body.messages.at(-1)), /declare a table for those rows/)
  })

  await step('a picture shows in the preview to its owner, and its bare address opens nothing', async () => {
    const page = await browser.newPage({ viewport: { width: 1360, height: 850 } })
    page.setDefaultTimeout(15000)
    await page.goto(at)
    await page.getByRole('button', { name: /Papers/ }).first().click()
    const app = page.frameLocator('iframe[data-key=preview]')
    await keeps(app, 'sam@example.com')
    const src = await app.locator('.paper img').getAttribute('src')
    assert.match(src, /^_files\/[0-9a-f]{32}\?session=[0-9a-f]{64}$/)
    assert.equal(await app.locator('.paper a').getAttribute('href'), src)
    const p = await (await fetch(`${at}/api/p/${id}`)).json(), base = at + p.preview.replace(/index\.html.*$/, '')
    assert.equal((await fetch(base + src)).status, 200)
    for (const bad of [src.split('?')[0], src.slice(0, -1), src.split('=')[0] + '=']) assert.equal((await fetch(base + bad)).status, 401, bad)
    // The row keeps the plain address, without anybody's session.
    const [row] = await (await post(`/api/p/${id}/data/preview`, { op: 'rows', table: 'papers' })).json()
    assert.equal(row.url, src.split('?')[0])
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.locator('[data-key=s-security]').click()
    await page.getByText('A file opens only for people who may read its row').waitFor()
    await page.getByText('Everyone may read board, so files there are open to everyone.').waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'private-files.png') })
    await page.locator('[data-key=s-storage]').click()
    await page.getByText('dot.png').waitFor()
    assert.equal(await page.locator('[data-key=stored] img').count(), 0, 'Storage shows a broken picture')
    await page.close()
  })

  const kept = join(home, 'kept')
  await step('the app builds without Lovablood', async () => {
    const copy = join(home, 'copy')
    execFileSync('git', ['clone', '-q', join(home, 'projects', id), copy])
    execFileSync('./build.sh', { cwd: copy, env: { ...process.env, BLOOD: blood }, stdio: ['ignore', 'ignore', 'inherit'] })
    started.push(spawn('./server', [String(alone)], { cwd: join(copy, 'dist'), env: { ...process.env, HEART_DIR: kept }, stdio: 'ignore' }))
    await until(async () => (await fetch(site)).ok, 'the server starts')
  })

  // What the server would write after Stripe answered, and what Lovablood writes for a new admin.
  const write = async (table, row) => {
    const logs = join(kept, 'log'), next = Number(readdirSync(logs).sort().at(-1)) + 1
    writeFileSync(join(logs, String(next).padStart(20, '0')), JSON.stringify({ by: 'the test', changes: [{ table, gone: false, row }] }))
    await sleep(5500) // The server looks for others' entries every five seconds.
  }
  const stranger = someone(), ann = someone(), bob = someone(), boss = someone()
  const all = async file => { const out = []; for (const who of [stranger, ann, bob, boss]) out.push((await who.get(file)).status); return out.join(' ') }
  let me

  await step('a stranger, others, someone who paid, and someone whose subscription ended', async () => {
    const up = async (who, email) => JSON.parse((await who.ask('sign-up', { email, password: 'correct horse' })).body).id
    await up(ann, 'ann@example.com')
    me = await up(bob, 'bob@example.com')
    const admin = await up(boss, 'boss@example.com')
    const file = await ann.add()
    assert.equal(await all(file), '401 404 404 404', 'a file in no row')
    const row = await ann.row('papers', { url: `_files/${file}` })
    assert.equal(await all(file), '401 200 404 404')
    assert.deepEqual(Buffer.from(await (await ann.get(file)).arrayBuffer()), DOT)
    assert.equal(await bob.row('papers', { url: `_files/${file}` }), 403, 'an id was enough to take a file')
    await ann.ask('delete', { table: 'papers', id: row })
    assert.equal(await all(file), '401 404 404 404', 'the row is gone')
    const open = await ann.add()
    await ann.row('board', { photos: [`_files/${open}`] })
    assert.equal(await all(open), '200 200 200 200')

    const users = readdirSync(join(kept, 'log')).flatMap(n => JSON.parse(readFileSync(join(kept, 'log', n))).changes).filter(c => c.table === '_users')
    const was = users.find(c => c.row.id === admin).row
    await write('_users', { ...was, body: JSON.stringify({ ...JSON.parse(was.body), admin: true }) })
    const pdf = await boss.add('application/pdf', Buffer.from('%PDF-1.4 lesson'), 'Lesson.pdf')
    assert.equal(typeof await boss.row('lessons', { url: `_files/${pdf}` }), 'string')
    assert.equal(await all(pdf), '401 402 402 200')
    const order = state => write('_orders', { id: 'o1', owner: me, at: Date.now(), body: JSON.stringify({ item: 'member', label: 'Membership', quantity: 1, cents: 900, currency: 'usd', every: 'month', state, over: state === 'ended', trial: false, session: 'cs_1', checked: Date.now() }) })
    await order('paid')
    assert.equal(await all(pdf), '401 402 200 200')
    const r = await bob.get(pdf), mark = r.headers.get('etag')
    assert.match(r.headers.get('content-disposition'), /^attachment; .*Lesson\.pdf/)
    await order('ended')
    assert.equal(await all(pdf), '401 402 402 200')
    assert.equal((await bob.get(pdf, { 'if-none-match': mark })).status, 402, 'the browser may show its old copy')
  })

  await step('no shared cache keeps one, and no kind of request goes around the check', async () => {
    const file = await ann.add()
    await ann.row('papers', { url: `_files/${file}` })
    const r = await ann.get(file)
    assert.deepEqual(['cache-control', 'vary', 'x-content-type-options'].map(h => r.headers.get(h)), ['private, no-cache', 'cookie', 'nosniff'])
    const mark = r.headers.get('etag')
    const again = await ann.get(file, { 'if-none-match': mark })
    assert.deepEqual([again.status, again.headers.get('cache-control'), (await again.arrayBuffer()).byteLength], [304, 'private, no-cache', 0])
    // Parts of a file aren't served: who may open it gets all of it.
    assert.ok([200, 206].includes((await ann.get(file, { range: 'bytes=0-3' })).status))
    for (const who of [stranger, bob]) {
      for (const headers of [{ range: 'bytes=0-3' }, { 'if-none-match': mark }, { 'if-none-match': '*' }, { 'x-session': 'x'.repeat(64) }]) {
        const no = await who.get(file, headers)
        assert.deepEqual([no.status, no.headers.get('cache-control'), no.headers.get('etag')], [who === stranger ? 401 : 404, 'no-store', null], JSON.stringify(headers))
      }
      assert.ok((await who.get(file, {}, 'HEAD')).status >= 400)
    }
  })

  await step('in a browser the cookie is enough, and the picture goes with the session', async () => {
    const context = await browser.newContext(), page = await context.newPage()
    page.setDefaultTimeout(15000)
    await page.goto(site)
    await keeps(page, 'kim@example.com')
    const src = await page.locator('.paper img').getAttribute('src')
    assert.match(src, /^_files\/[0-9a-f]{32}$/)
    const cookie = (await context.cookies()).find(c => c.name === 'session').value
    assert.equal((await fetch(`${site}/${src}?session=${cookie}`)).status, 401, 'a session in an address opened a file')
    await page.reload()
    await shows(page)
    // Drawing the page again doesn't ask for its pictures again.
    let asked = 0
    page.on('request', r => { if (r.url().endsWith(src)) asked++ })
    await page.locator('input[type=file]').setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: DOT })
    await page.getByText('Ready: second.png').waitFor()
    assert.equal(asked, 0, 'each redraw asked for the picture')
    await page.getByRole('button', { name: 'Sign out' }).click()
    await page.getByLabel('Email').waitFor()
    const later = await page.goto(`${site}/${src}`)
    assert.equal(later.status(), 401, 'the browser showed its copy after signing out')
    // A name that another site gave the window never becomes part of the page.
    await page.evaluate(() => { window.name = 'vein:"><b id=bad>' })
    await page.goto(site)
    await page.getByLabel('Email').waitFor()
    assert.equal(await page.locator('#bad').count(), 0)
  })
  console.log('all passed')
} finally { await cleanUp(home, started, browser, model) }
