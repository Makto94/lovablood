// A picture that someone attaches becomes part of the app: in the preview, in its versions, in the
// exported server at every address, and in a project file that someone else opens. The exported server
// also finds its files from the project's own folder.
//   node tests/pictures.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/pictures, cli/files, starter/build.sh, starter/server/
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { blood, cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-pictures-'))
const code = `namespace app

pub const TITLE: str = "Corner bakery"

pub fn data() -> vein.Data { vein.Data {} }

@derive(Eq)
pub enum Msg { Moved }

pub struct Model { pub page: str = "/", pub lost: bool = false }

pub fn start(mut _m: Model, mut cmds: vein.Cmds<Msg>) { cmds.pages([("/", "Home"), ("/bread/*", "Bread"), ("/pictures/*", "Gallery")], .Moved) }

pub fn draw(m: Model, mut v: vein.View<Msg>) {
    v.share_picture("pictures/logo.png")
    v.el("main", "page", "page") { mut v =>
        v.image("logo", "logo", "pictures/logo.png", "Corner bakery")
        v.text("h1", "title", "", if m.lost { "Nothing here" } else { "Page \${m.page}" })
        v.link("rye", "", "/bread/rye", "Rye")
    }
}

pub fn on(mut m: Model, move msg: Msg, mut cmds: vein.Cmds<Msg>) {
    match msg { .Moved => { m.page = cmds.reply.body.clone(); m.lost = cmds.reply.status == 404 } }
}
`
const attachedAs = end => model.seen[0].body.messages.at(-1).content.at(-1).text.match(new RegExp(`\\d+-[\\w-]*${end}`))[0]
const use = (end, name) => ({ tool: 'use_picture', get input() { return { attachment: end.includes('/') || /^\d/.test(end) ? end : attachedAs(end), name } } })
let other = ''
const model = await fakeModel([
  use('logo.png', 'mark.svg'), use('logo.png', '../logo.png'), use('logo.png', 'logo.jpg'), use('notes.txt', 'logo.png'),
  use('../../info.json', 'logo.png'), { tool: 'use_picture', get input() { return { attachment: other, name: 'logo.png' } } },
  { tool: 'write_file', input: { path: 'app/pictures/logo.png', content: '<svg/>' } },
  use('logo.png', 'logo.png'), use('logo.png', 'spare.png'), { tool: 'use_picture', input: { name: 'spare.png' } },
  { tool: 'read_file', input: { path: 'app/pictures/logo.png' } },
  { tool: 'write_file', input: { path: 'app/style.css', content: '.logo { width: 120px }\nbody { background: url("pictures/logo.png") }\n' } },
  { tool: 'write_file', input: { path: 'app/app_tests.blood', content: 'namespace app\n\ntest "it has a name" { assert TITLE == "Corner bakery" }\n' } },
  { tool: 'write_file', input: { path: 'app/app.blood', content: code } },
  { text: 'Your logo is on every page.' },
])
const port = await freePort(), own = await freePort(), container = await freePort()
const at = `http://localhost:${port}`, site = `http://localhost:${own}`
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, ANTHROPIC_API_KEY: 'made-up', LOVABLOOD_ANTHROPIC_URL: model.url }, stdio: ['ignore', 'ignore', 'inherit'] })
const post = (path, body, raw) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: raw ? body : JSON.stringify(body) })
const put = async (name, body) => (await post(`/api/files?name=${name}`, body, true)).text()
const project = async id => (await fetch(`${at}/api/p/${id}`)).json()
const up = async url => { for (let i = 0; i < 80; i++) { try { await fetch(url); return } catch { await new Promise(r => setTimeout(r, 100)) } } }
async function finished(id) {
  for (let i = 0; i < 400; i++) { const p = await project(id); if (!p.running) return p; await new Promise(r => setTimeout(r, 150)) }
  throw new Error('the turn never finished')
}
const apps = []
const run = async (url, ...args) => { apps.push(spawn('./server', args, { cwd: join(home, 'own/dist'), stdio: 'ignore', env: { PORT: String(container) } })); await up(url) }
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 820 } })
page.setDefaultTimeout(30000)
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
// The picture itself, not the space it would take.
const width = where => where.getByRole('img', { name: 'Corner bakery' }).evaluate(async i => { await i.decode(); return i.naturalWidth })
// The frame has its new address a moment before it has its new page.
async function turnsInto(want) {
  const frame = page.frameLocator('iframe[data-key=preview]')
  let now
  for (let i = 0; i < 100; i++) { now = await width(frame).catch(() => 0); if (now === want) return; await new Promise(r => setTimeout(r, 100)) }
  assert.equal(now, want)
}
async function drawn(color, size) {
  await page.setContent(`<body style="margin:0;background:${color}">`)
  await page.setViewportSize({ width: size, height: size })
  const png = await page.screenshot()
  await page.setViewportSize({ width: 1440, height: 820 })
  return png
}
try {
  await up(at)
  const red = await drawn('#c22', 90), blue = await drawn('#22c', 140)
  writeFileSync(join(home, 'Our logo.png'), red)
  writeFileSync(join(home, 'notes.txt'), 'Open from seven')
  // An attachment of another project, which this one must not reach.
  other = await put('secret.png', blue)
  await post('/api/projects', { mode: 'chat', text: 'Another app', provider: 'none', files: [other] })

  await page.goto(at)
  await press('Models'); await press('Anthropic'); await press('Done')
  await page.getByLabel('Attach pictures, PDFs or text files').setInputFiles([join(home, 'Our logo.png'), join(home, 'notes.txt')])
  await page.locator('.file img').waitFor()
  await page.locator('.file:not(.waiting)', { hasText: 'notes.txt' }).waitFor()
  await page.locator('[data-key=draft]').fill('A page for "Corner bakery" with this logo')
  await press('Build it')
  await page.locator('.event.version').waitFor({ timeout: 90000 })
  const frame = page.frameLocator('iframe[data-key=preview]')
  assert.equal(await width(frame), 90)
  await shot('picture-in-preview')
  const said = model.seen.slice(1).map(s => JSON.stringify(s.body.messages.at(-1)))
  for (const [i, want] of [/ending that fits/, /ending that fits/, /ending that fits/, /isn't a picture/, /There is no attachment/, /There is no attachment/, /Only .blood, .css and .md/, /The picture is in the app/, /The picture is in the app/, /Removed pictures\/spare.png/, /can't be read as text/].entries()) assert.match(said[i], want, `call ${i}`)
  assert.ok(!said[5].includes(other + ','), 'the pictures of another project were listed')
  console.log('ok  an attached picture shows in the preview, and nothing else can become one')

  const id = 'corner-bakery', dir = join(home, 'projects', id)
  let p = await project(id)
  assert.deepEqual(readdirSync(join(dir, 'app/pictures')), ['logo.png'])
  assert.deepEqual(readFileSync(join(dir, 'app/pictures/logo.png')), red)
  const base = at + p.preview.split('/index.html')[0]
  const r = await fetch(base + '/pictures/logo.png')
  assert.deepEqual([r.status, r.headers.get('content-type'), r.headers.get('x-content-type-options')], [200, 'image/png', 'nosniff'])
  writeFileSync(join(dir, 'app/pictures/fake.png'), '<svg onload="alert(1)"/>')
  writeFileSync(join(dir, 'app/pictures/x.svg'), '<svg/>')
  symlinkSync(join(home, 'Our logo.png'), join(dir, 'app/pictures/link.png'))
  for (const bad of ['fake.png', 'x.svg', 'link.png', 'none.png', '..%2Fapp.blood', '..%2F..%2F.lovablood%2Finfo.json']) assert.ok([400, 404].includes((await fetch(`${base}/pictures/${bad}`)).status), bad)
  assert.equal((await fetch(at + `/preview/0-/${id}/pictures/logo.png`)).status, 404, 'the preview needs its token')
  assert.match(r.headers.get('content-security-policy'), /^sandbox; default-src 'none'$/)
  const about = async f => { const a = await fetch(`${at}/api/p/${id}/file?path=app/pictures/${f}`); return [a.status, await a.json()] }
  const [status, logo] = await about('logo.png')
  assert.deepEqual([status, logo.size, logo.wide, logo.high], [409, red.length, 90, 90])
  for (const [f, why] of [['fake.png', /doesn't hold that kind/], ['link.png', /link to another file/]]) {
    const [status, a] = await about(f)
    assert.equal(status, 409); assert.match(a.why, why); assert.equal(a.at, '', f + ' got an address')
  }
  for (const f of ['fake.png', 'x.svg', 'link.png']) rmSync(join(dir, 'app/pictures', f))
  console.log('ok  the preview gives out pictures of this app only, by their first bytes')

  // The Code view.
  const editor = page.locator('[data-key=editor]'), seen = editor.getByRole('img', { name: 'logo.png' })
  const pixels = () => seen.evaluate(async i => { await i.decode(); return i.naturalWidth })
  const plain = async () => assert.deepEqual([await editor.locator('textarea').count(), await editor.getByRole('button').count()], [0, 0], 'there is something to edit or save')
  await press('Code')
  await press('pictures/logo.png')
  await seen.waitFor()
  assert.equal(await pixels(), 90)
  assert.equal(await editor.locator('[data-key=path]').innerText(), 'app/pictures/logo.png')
  assert.equal(await editor.locator('[data-key=size]').innerText(), `90 × 90, ${red.length} bytes`)
  await plain()
  await shot('picture-in-code')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 390, height: 780 })
  const box = await seen.boundingBox(), room = await editor.boundingBox()
  assert.ok(box.x >= room.x && box.y >= room.y && box.x + box.width <= room.x + room.width && box.y + box.height <= room.y + room.height, 'the picture does not fit a narrow window')
  assert.ok(await editor.locator('[data-key=size]').isVisible())
  await shot('picture-in-code-narrow-dark')
  await page.setViewportSize({ width: 1440, height: 820 })
  await page.emulateMedia({ colorScheme: 'light' })
  await press('app.blood')
  await editor.locator('textarea').waitFor()
  assert.match(await editor.locator('textarea').inputValue(), /Corner bakery/)
  // Removed behind Lovablood's back, and there again.
  rmSync(join(dir, 'app/pictures/logo.png'))
  await press('pictures/logo.png')
  await editor.getByText("isn't in the project any more").waitFor()
  assert.equal(await editor.locator('img').count(), 0); await plain()
  writeFileSync(join(dir, 'app/pictures/logo.png'), red)
  await press('app.blood'); await press('pictures/logo.png')
  await seen.waitFor()
  console.log('ok  the Code view shows a picture with its name and size, and says when it is gone')

  const first = p.versions[0].sha
  const bigger = await put('new.png', blue)
  model.script.push(use(bigger, 'logo.png'), { text: 'The new logo is in.' })
  await post(`/api/p/${id}/ask`, { mode: 'build', text: 'Use this logo instead', provider: 'anthropic', model: 'm', files: [bigger] })
  p = await finished(id)
  assert.equal(p.versions[0].title, 'Use this logo instead')
  assert.match(JSON.stringify(model.seen.at(-2).body.messages.at(-1)), /Pictures in the app: pictures\/logo.png/)
  await page.waitForFunction(src => document.querySelector('iframe[data-key=preview]').src.endsWith(src), p.preview)
  await editor.getByText('140 × 140').waitFor()
  assert.equal(await pixels(), 140, 'the Code view kept the old picture')
  await press('Preview')
  await turnsInto(140)
  assert.equal((await post(`/api/p/${id}/restore/${first}`, {})).status, 200)
  p = await finished(id)
  await page.waitForFunction(src => document.querySelector('iframe[data-key=preview]').src.endsWith(src), p.preview)
  await turnsInto(90)
  console.log('ok  a new picture is a version, and going back brings the old one back')

  const tar = join(home, 'app.tar.gz')
  writeFileSync(tar, Buffer.from(await (await fetch(`${at}/api/p/${id}/export`)).arrayBuffer()))
  mkdirSync(join(home, 'own'))
  execFileSync('tar', ['xzf', tar, '-C', join(home, 'own'), '--strip-components=1'])
  execFileSync('./build.sh', { cwd: join(home, 'own'), stdio: 'ignore' })
  writeFileSync(join(home, 'own/dist/public/pictures/x.svg'), '<svg/>')
  await run(site, String(own))
  for (const path of ['/', '/bread/rye', '/pictures/summer']) {
    await page.goto(site + path)
    await page.getByRole('heading', { name: 'Page ' + path }).waitFor()
    assert.equal(await width(page), 90, path)
  }
  await page.getByRole('link', { name: 'Rye' }).click()
  await page.getByRole('heading', { name: 'Page /bread/rye' }).waitFor()
  assert.equal(await width(page), 90)
  await shot('picture-exported')
  assert.ok((await (await fetch(site + '/bread/rye')).text()).includes(`<meta property="og:image" content="${site}/pictures/logo.png">`))
  for (const bad of ['x.svg', '..%2Fapp.wasm', '..%2F..%2Fserver']) assert.ok(!/image|wasm|octet/.test((await fetch(`${site}/pictures/${bad}`)).headers.get('content-type')), bad)
  // The way its container starts it.
  const live = `http://localhost:${container}`
  await run(live, '--public')
  const open = await fetch(live + '/pictures/logo.png')
  assert.deepEqual([open.status, open.headers.get('content-type'), open.headers.get('x-content-type-options')], [200, 'image/png', 'nosniff'])
  assert.deepEqual(Buffer.from(await open.arrayBuffer()), red)
  console.log('ok  the exported server shows the picture at every address, without Lovablood')

  // The way an editor's Run button starts it: at the root of the project, after one build.
  const top = join(home, 'own'), program = join(top, 'dist/server')
  const begin = async (cwd, command, ...args) => {
    const on = await freePort(), child = spawn(command, [...args, String(on)], { cwd, stdio: ['ignore', 'ignore', 'pipe'] })
    const s = { url: `http://localhost:${on}`, said: '' }
    child.stderr.on('data', d => s.said += d)
    apps.push(child)
    // `blood run` may compile first.
    for (let i = 0; i < 1200 && child.exitCode === null; i++) { try { await fetch(s.url); return s } catch { await new Promise(r => setTimeout(r, 100)) } }
    assert.fail('the server did not start: ' + s.said)
  }
  const text = async (s, path) => { const a = await fetch(s.url + path); return [a.status, await a.text()] }
  const root_run = await begin(top, blood, 'run', 'server', '--')
  await page.goto(root_run.url)
  await page.getByRole('heading', { name: 'Page /' }).waitFor()
  assert.equal(await width(page), 90)
  assert.equal(await page.locator('.logo').evaluate(e => getComputedStyle(e).width), '120px', 'the page has no style')
  // Without the browser's part the link would load a new page, and forget this.
  await page.evaluate(() => { window.still = true })
  await page.getByRole('link', { name: 'Rye' }).click()
  await page.getByRole('heading', { name: 'Page /bread/rye' }).waitFor()
  assert.equal(await page.evaluate(() => window.still), true, 'the browser part does not run')
  assert.equal((await fetch(root_run.url + '/app.wasm')).headers.get('content-type'), 'application/wasm')
  assert.doesNotMatch(root_run.said, /build\.sh/)

  const place = (name, files) => { for (const [f, body] of Object.entries(files)) { mkdirSync(join(home, name, f, '..'), { recursive: true }); writeFileSync(join(home, name, f), body) } return join(home, name) }
  const both = await begin(place('both', { 'public/app.wasm': 'near', 'public/style.css': 'near', 'dist/public/app.wasm': 'far', 'dist/public/style.css': 'far' }), program)
  assert.deepEqual([await text(both, '/style.css'), await text(both, '/app.wasm')], [[200, 'near'], [200, 'near']])
  assert.doesNotMatch(both.said, /build\.sh/)
  // A `public` without the browser's part is no build.
  const half = await begin(place('half', { 'public/style.css': 'near', 'dist/public/app.wasm': 'far', 'dist/public/style.css': 'far' }), program)
  assert.deepEqual(await text(half, '/style.css'), [200, 'far'])
  for (const [name, files] of [['none', { 'notes.txt': '' }], ['empty', { 'public/notes.txt': '' }]]) {
    const s = await begin(place(name, files), program)
    assert.match(s.said, /Run \.\/build\.sh first/, name)
    const [status, body] = await text(s, '/')
    assert.equal(status, 200, 'it no longer starts without a build'); assert.match(body, /Page \//)
    assert.equal((await text(s, '/app.wasm'))[0], 404)
  }

  // What the server keeps stays on this computer, whichever folder it was started from.
  place('own', { 'data/log/1': 'private', 'dist/data/log/1': 'private' })
  const git = (...a) => execFileSync('git', a, { cwd: top, encoding: 'utf8' })
  git('init', '-q'); git('add', '-A')
  assert.deepEqual(git('ls-files').split('\n').filter(f => /(^|\/)(data|dist)\//.test(f)), [])
  const left_out = readFileSync(join(top, '.dockerignore'), 'utf8').split('\n')
  for (const f of ['data', 'dist', '.lovablood']) assert.ok(left_out.includes(f), f + ' goes into the container build')
  console.log("ok  after one build the server also runs from the project's own folder, and says when there is no build")

  // The same project with things in it that must not come along.
  const work = join(home, 'work', id), pictures = join(work, 'app/pictures')
  mkdirSync(join(home, 'work'))
  execFileSync('tar', ['xzf', tar, '-C', join(home, 'work')])
  writeFileSync(join(pictures, 'fake.png'), '<svg/>')
  writeFileSync(join(pictures, 'x.svg'), '<svg/>')
  writeFileSync(join(pictures, 'big.png'), Buffer.concat([red, Buffer.alloc(3_700_000)]))
  mkdirSync(join(pictures, 'deep')); writeFileSync(join(pictures, 'deep/a.png'), red)
  symlinkSync(join(home, 'Our logo.png'), join(pictures, 'link.png'))
  execFileSync('tar', ['czf', tar, '-C', join(home, 'work'), id])
  const answer = await post('/api/open?name=x', readFileSync(tar), true)
  const copy = await answer.text()
  assert.equal(answer.status, 200, copy)
  p = await finished(copy)
  assert.deepEqual(readdirSync(join(home, 'projects', copy, 'app/pictures')), ['logo.png'])
  assert.deepEqual(readFileSync(join(home, 'projects', copy, 'app/pictures/logo.png')), red)
  assert.equal((await fetch(at + p.preview.split('/index.html')[0] + '/pictures/logo.png')).status, 200)
  for (const n of ['a', 'b', 'c']) writeFileSync(join(pictures, n + '.png'), Buffer.concat([red, Buffer.alloc(3_000_000)]))
  execFileSync('tar', ['czf', tar, '-C', join(home, 'work'), id])
  assert.match(await (await post('/api/open?name=x', readFileSync(tar), true)).text(), /too large/)
  assert.ok(!existsSync(join(home, 'projects', copy.replace(/-\d+$/, '') + '-3')), 'a refused file left a project behind')
  console.log('ok  the picture goes along in a shared project, and nothing pretends to be one')

  const large = await put('large.png', Buffer.concat([red, Buffer.alloc(3_000_000)]))
  writeFileSync(join(home, 'projects', copy, 'build.sh'), '# From before pictures\n')
  model.script.push(use(large, 'a.png'), use(large, 'b.png'), use(large, 'c.png'), { text: 'Done.' }, use(large, 'a.png'), { text: 'It has to be drawn.' })
  await post(`/api/p/${id}/ask`, { mode: 'build', text: 'Three photos', provider: 'anthropic', model: 'm', files: [large] })
  p = await finished(id)
  assert.match(JSON.stringify(model.seen.at(-1).body.messages.at(-1)), /8 MB together/)
  assert.ok(p.files.includes('app/pictures/b.png') && !p.files.includes('app/pictures/c.png'))
  const again = await put('large.png', red)
  model.script[0] = use(again, 'a.png')
  await post(`/api/p/${copy}/ask`, { mode: 'build', text: 'A photo', provider: 'anthropic', model: 'm', files: [again] })
  await finished(copy)
  assert.match(JSON.stringify(model.seen.at(-1).body.messages.at(-1)), /earlier Lovablood.*Bring it up to date/)
  console.log('ok  an app stays small enough to share, and an older project says what to do')
} catch (e) { await page.screenshot({ path: '/tmp/pictures-failed.png' }).catch(() => {}); throw e } finally { await cleanUp(home, [server, ...apps], browser, model) }
