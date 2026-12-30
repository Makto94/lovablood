// An exported app on a phone's home screen, as far as a computer can tell: the manifest, the icon, and
// Chromium's own checks of both. Whether a phone does the same isn't tested here.
//   node tests/phone.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to starter/heart/icon, starter/server/, starter/web/web
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-phone-'))
// A title that would break out of HTML and out of JSON.
const title = `Tea "&" <b>Toast</b>'s \\ </script>`
const starter = readFileSync(join(root, 'starter/app/app.blood'), 'utf8')
const code = starter.replace('"Untitled"', JSON.stringify(title))
const style = ':root { --ink: #1c1f23; --paper: #fdfaf5; --accent: #0b5cad; }\nbody { background: var(--paper) }\n'
const write = (path, content) => ({ tool: 'write_file', input: { path, content } })
const use = end => ({ tool: 'use_picture', get input() { return { attachment: model.seen.at(-1).body.messages.map(m => JSON.stringify(m)).join().match(new RegExp(`\\d+-[\\w-]*${end}`))[0], name: 'icon.png' } } })
const model = await fakeModel([
  write('app/app_tests.blood', 'namespace app\n\ntest "it has a name" { assert TITLE.starts_with("Tea") }\n'),
  write('app/style.css', style), write('app/app.blood', code), { text: 'Tea is ready.' },
  use('wide.png'), use('square.png'), { text: 'That is the icon now.' },
])
const port = await freePort(), at = `http://localhost:${port}`
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, LOVABLOOD_LOCAL_URL: model.url }, stdio: ['ignore', 'ignore', 'inherit'] })
const apps = []
const post = (path, body, raw) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: raw ? body : JSON.stringify(body) })
const up = async url => { for (let i = 0; i < 80; i++) { try { await fetch(url); return } catch { await new Promise(r => setTimeout(r, 100)) } } assert.fail('nothing answers at ' + url) }
async function finished(id) {
  for (let i = 0; i < 600; i++) { const p = await (await fetch(`${at}/api/p/${id}`)).json(); if (!p.running) return p; await new Promise(r => setTimeout(r, 150)) }
  assert.fail('the turn never finished')
}
async function exported(id, name) {
  const dir = join(home, name), tar = dir + '.tar.gz'
  writeFileSync(tar, Buffer.from(await (await fetch(`${at}/api/p/${id}/export`)).arrayBuffer()))
  mkdirSync(dir)
  execFileSync('tar', ['xzf', tar, '-C', dir, '--strip-components=1'])
  execFileSync('./build.sh', { cwd: dir, stdio: 'ignore' })
  return join(dir, 'dist')
}
async function run(dist, container) {
  const own = await freePort(), site = `http://localhost:${own}`
  apps.push(spawn('./server', [container ? '--public' : String(own)], { cwd: dist, stdio: 'ignore', env: { PORT: String(own) } }))
  await up(site)
  return site
}
// The whole Chromium with a profile of its own: the small headless one says yes to every manifest.
const context = await chromium.launchPersistentContext(join(home, 'profile'), { channel: 'chromium', env: { ...process.env, HOME: home, XDG_DATA_HOME: join(home, 'share') }, viewport: { width: 390, height: 800 } })
const page = await context.newPage()
page.setDefaultTimeout(30000)

/// Chromium's verdict on the page that is open, and the manifest as it understood it.
async function verdict(url) {
  await page.goto(url)
  const c = await context.newCDPSession(page)
  const { errors, data } = await c.send('Page.getAppManifest')
  const { installabilityErrors } = await c.send('Page.getInstallabilityErrors')
  await c.detach()
  return { errors, manifest: data && JSON.parse(data), refused: installabilityErrors.map(e => e.errorId) }
}
/// A picture as the browser sees it: its size, and the colors of a corner and of all its pixels.
const seen = src => page.evaluate(async src => {
  const i = new Image(); i.src = src; await i.decode()
  const c = Object.assign(document.createElement('canvas'), { width: i.naturalWidth, height: i.naturalHeight }), x = c.getContext('2d')
  x.drawImage(i, 0, 0)
  const all = new Uint32Array(x.getImageData(0, 0, c.width, c.height).data.buffer), hex = n => '#' + [n & 255, n >> 8 & 255, n >> 16 & 255].map(v => v.toString(16).padStart(2, '0')).join('')
  return { wide: c.width, high: c.height, corner: hex(all[0]), white: all.some(n => hex(n) === '#ffffff'), clear: all.some(n => n >>> 24 !== 255) }
}, src)
try {
  await up(at)
  const id = await (await post('/api/projects', { mode: 'build', text: 'A tea shop', provider: 'local', model: 'scripted' })).text()
  assert.equal((await finished(id)).versions.length, 2)
  const dist = await exported(id, 'drawn')
  const sites = [await run(dist, false), await run(dist, true)]
  for (const site of sites) {
    const v = await verdict(site + '/')
    assert.deepEqual([v.errors, v.refused], [[], []])
    const { icons, ...rest } = v.manifest
    assert.deepEqual(rest, { id: '/', name: title, start_url: '/', scope: '/', display: 'standalone', background_color: '#fdfaf5', theme_color: '#0b5cad' })
    assert.deepEqual(icons.map(i => `${i.sizes} ${i.purpose}`), ['192x192 any', '512x512 any', '192x192 maskable', '512x512 maskable'])
    for (const i of icons) assert.deepEqual(await seen(i.src), { wide: parseInt(i.sizes), high: parseInt(i.sizes), corner: '#0b5cad', white: true, clear: false })
  }
  const [site] = sites
  const r = await fetch(site + '/manifest.webmanifest')
  assert.deepEqual([r.status, r.headers.get('content-type'), r.headers.get('x-content-type-options')], [200, 'application/manifest+json', 'nosniff'])
  assert.equal((await fetch(site + '/icons/180.png')).headers.get('content-type'), 'image/png')
  for (const none of ['/icons/181.png', '/icons/', '/icons/..%2Fstyle.css']) assert.ok([400, 404].includes((await fetch(site + none)).status), none)
  // The checks really run: they refuse a manifest that is wrong.
  await page.route('**/manifest.webmanifest', route => route.fulfill({ contentType: 'application/manifest+json', body: '{"name":"x","display":"browser"}' }))
  assert.ok((await verdict(site + '/')).refused.length > 0, 'nothing was refused')
  await page.unroute('**/manifest.webmanifest')
  console.log("ok  Chromium's checks accept the manifest and the icons, and a title stays a title")

  // What Safari reads.
  const apple = await page.evaluate(() => ({ icon: document.querySelector('link[rel=apple-touch-icon]').getAttribute('href'), name: document.querySelector('meta[name=apple-mobile-web-app-title]').content, others: document.querySelectorAll('head b, head script').length }))
  assert.deepEqual(apple, { icon: '/icons/180.png', name: title, others: 0 })
  assert.deepEqual(await seen(apple.icon), { wide: 180, high: 180, corner: '#0b5cad', white: true, clear: false })
  if (shots) { await page.goto(site + '/icons/512.png'); await page.screenshot({ path: join(shots, 'icon.png') }) }
  console.log('ok  the page names a PNG of 180 pixels and the title for an iPhone')

  // Installed in this Chromium, in a window of its own, as its install dialog does it.
  await page.goto(site + '/')
  const c = await context.newCDPSession(page), app = { manifestId: site + '/' }
  await c.send('PWA.install', app)
  await c.send('PWA.changeAppUserSettings', { ...app, displayMode: 'standalone' })
  const [opened] = await Promise.all([context.waitForEvent('page'), c.send('PWA.launch', app)])
  await opened.waitForFunction(() => matchMedia('(display-mode: standalone)').matches)
  assert.equal(new URL(opened.url()).pathname, '/')
  await opened.getByRole('button', { name: 'Wake it up' }).click()
  await opened.getByText("It's alive.").waitFor()
  await c.send('PWA.uninstall', app)
  console.log("ok  installed in Chromium, the app opens and works in a window without the browser's bars")

  const draw = async (width, height) => { await page.goto('about:blank'); await page.setContent('<body style="margin:0;background:#c22">'); await page.setViewportSize({ width, height }); return page.screenshot() }
  const files = []
  for (const [name, w, h] of [['wide.png', 300, 200], ['square.png', 300, 300]]) files.push(await (await post(`/api/files?name=${name}`, await draw(w, h), true)).text())
  await post(`/api/p/${id}/ask`, { mode: 'build', text: 'Use my picture as the icon', provider: 'local', model: 'scripted', files })
  assert.equal((await finished(id)).versions.length, 3)
  const said = model.seen.slice(-2).map(s => JSON.stringify(s.body.messages.at(-1)))
  assert.match(said[0], /isn't the app's icon.*at least 192 by 192/)
  assert.match(said[1], /It is also the app's icon/)
  const own = await exported(id, 'own')
  const pictured = await run(own, false), v = await verdict(pictured + '/')
  assert.deepEqual([v.errors, v.refused], [[], []])
  assert.deepEqual(v.manifest.icons, [{ src: '/pictures/icon.png', sizes: '300x300', type: 'image/png', purpose: 'any' }])
  assert.equal(await page.locator('link[rel=apple-touch-icon]').getAttribute('href'), '/pictures/icon.png')
  assert.deepEqual(await seen('/pictures/icon.png'), { wide: 300, high: 300, corner: '#cc2222', white: false, clear: false })
  // One that doesn't fit, such as a small picture that an app had under this name before.
  const small = join(home, 'small')
  cpSync(own, small, { recursive: true })
  writeFileSync(join(small, 'public/pictures/icon.png'), await draw(90, 90))
  const kept = await verdict(await run(small, false))
  assert.deepEqual([kept.errors, kept.refused, kept.manifest.icons.length], [[], [], 4])
  console.log('ok  an attached picture takes its place when it fits, and the drawn icon stays when it does not')
} catch (e) { await page.screenshot({ path: '/tmp/phone-failed.png' }).catch(() => {}); throw e } finally { await cleanUp(home, [server, ...apps], context, model) }
