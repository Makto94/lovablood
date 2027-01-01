// Changing the color, size and spacing of an element by pointing at it, with the mouse and with the
// keyboard alone, and what a later change by a model leaves of it. The model is scripted.
//   node tests/look.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/look, studio/look, studio/paint
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-look-'))
const model = await fakeModel([
  { tool: 'edit_file', input: { path: 'app/app.blood', old: '"Can\'t decide?"', new: '"Undecided?"' } },
  { tool: 'edit_file', input: { path: 'app/style.css', old: '.link { border: 0;', new: '.link { border: 0; font-weight: 400;' } },
  { text: 'The title is shorter.' },
])
const port = await freePort()
const at = `http://localhost:${port}`
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, LOVABLOOD_LOCAL_URL: model.url }, stdio: ['ignore', 'ignore', 'inherit'] })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(20000)
const errors = []
page.on('pageerror', e => errors.push(String(e)))
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
const project = async id => (await fetch(`${at}/api/p/${id}`)).json()
async function finished(id) {
  for (let i = 0; i < 400; i++) { const p = await project(id); if (!p.running) return p; await new Promise(r => setTimeout(r, 150)) }
  throw new Error('the turn never finished')
}
const app = page.frameLocator('iframe[data-key=preview]')
// The frame starts again with a new version, and then an element is gone for a moment.
async function shows(where, what, want) {
  let now
  for (let i = 0; i < 200; i++) {
    now = await where.evaluate((n, w) => getComputedStyle(n)[w], what, { timeout: 5000 }).catch(() => null)
    if (now === want) return
    await new Promise(r => setTimeout(r, 100))
  }
  assert.equal(now, want, what)
}
async function begin() { await press('More options'); await press('Point at something in the app'); await app.getByRole('button', { name: 'Stop picking' }).waitFor() }
// Veintap lies over the app while it is on.
async function select(where) { await app.locator('h1[data-veintap]').waitFor(); await begin(); await where.click({ position: { x: 4, y: 4 }, force: true }); await press('Edit'); await page.locator('.restyle').waitFor() }
try {
  for (let i = 0; i < 50; i++) { try { await fetch(at + '/api/home'); break } catch { await new Promise(r => setTimeout(r, 100)) } }
  const id = await (await post('/api/projects', { text: 'Duel', provider: 'demo', pick: 'duel' })).text()
  const first = await finished(id)
  const style = () => readFileSync(join(home, 'projects', id, 'app/style.css'), 'utf8')
  const before = style()
  await page.goto(at)
  await page.locator('.project').first().click()
  await app.getByRole('button', { name: 'Try it with dinner' }).click()
  const plain = app.getByRole('button', { name: 'Add', exact: true }), title = app.getByRole('heading', { name: "Can't decide?" })
  await select(plain)
  assert.equal(await page.getByLabel('Text color as a code').inputValue(), '#10131a')
  assert.equal(await page.getByLabel('Background as a code').inputValue(), '', 'an element without a background shows a color')
  assert.equal(await page.getByLabel('Space above and below').inputValue(), '13')
  assert.equal(await page.getByLabel('Corners').inputValue(), '16')
  await page.getByText('Every element with the class "plain" changes').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Save this look' }).count(), 0, 'there is nothing to save yet')
  await page.getByLabel('Text color', { exact: true }).fill('#1a7f5a')
  await page.getByLabel('Background as a code').fill('#e8f5ee')
  await page.getByLabel('Text size').fill('24')
  await page.getByLabel('Space left and right').fill('40')
  await page.getByLabel('Corners').fill('4')
  await shows(plain, 'color', 'rgb(26, 127, 90)')
  await shows(plain, 'backgroundColor', 'rgb(232, 245, 238)')
  await shows(plain, 'fontSize', '24px')
  await shows(plain, 'paddingLeft', '40px')
  await shows(plain, 'borderTopLeftRadius', '4px')
  await shot('look')
  await page.emulateMedia({ colorScheme: 'dark' }); await shot('look-dark'); await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 390, height: 800 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the workspace is wider than a phone')
  await page.getByRole('button', { name: 'Save this look' }).scrollIntoViewIfNeeded()
  await shot('look-phone')
  await page.setViewportSize({ width: 1360, height: 850 })
  await page.getByLabel('Text size').fill('900')
  await page.getByText('Text size can be 8 to 200.').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Save this look' }).count(), 0)
  console.log('ok  what an element has is shown, and new values show in the preview at once')

  await press('Undo')
  await shows(plain, 'color', 'rgb(16, 19, 26)')
  await page.getByLabel('Text size').fill('30')
  await shows(plain, 'fontSize', '30px')
  await page.getByRole('button', { name: 'Remove add-button', exact: true }).click()
  await shows(plain, 'fontSize', '17px')
  assert.equal(style(), before)
  assert.equal((await project(id)).versions.length, first.versions.length)
  console.log('ok  leaving without saving changes nothing')

  // The whole way by keyboard: to the title, its size, and Save.
  await page.getByRole('button', { name: 'More options', exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Point at something in the app' }).focus()
  await page.keyboard.press('Enter')
  await app.getByRole('button', { name: 'Stop picking' }).waitFor()
  await page.waitForTimeout(300)
  // It begins where the mouse was, so first out to the page, then in, and back to the first one there.
  const spoken = async () => (await app.locator('[role=status]').allTextContents()).join(' '), heard = []
  for (const k of [...Array(8).fill('ArrowUp'), ...Array(4).fill(['ArrowDown', ...Array(6).fill('ArrowLeft')]).flat()]) {
    await page.keyboard.press(k)
    await page.waitForTimeout(120)
    heard.push(await spoken())
    if (heard.at(-1).includes('h1')) break
  }
  assert.match(heard.at(-1), /h1/, heard.join(' | '))
  await page.keyboard.press('Control+c')
  await page.locator('.picked .what', { hasText: 'title' }).waitFor()
  const onto = async name => { for (let i = 0; i < 60; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(() => document.activeElement.ariaLabel ?? document.activeElement.textContent) === name) return } throw new Error('Tab never reached ' + name) }
  await page.getByRole('button', { name: 'Edit', exact: true }).focus(); await page.keyboard.press('Enter')
  await onto('Text size')
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('70')
  await shows(title, 'fontSize', '70px')
  await onto('Save this look'); await page.keyboard.press('Enter')
  await page.locator('.event.version', { hasText: 'Changed the look of "title"' }).waitFor()
  assert.equal((await finished(id)).versions.length, first.versions.length + 1)
  await shows(title, 'fontSize', '70px')
  assert.ok(style().startsWith(before) && style().endsWith('#app > [data-key="page"] > [data-key="title"] { font-size: 70px; }\n'), style().slice(before.length))
  console.log('ok  an element without a class is styled and saved with the keyboard alone')

  // Several elements with one class: all of them, or one.
  await app.getByRole('button', { name: 'Try it with dinner' }).click()
  const items = app.locator('.remove')
  await items.first().waitFor()
  assert.ok(await items.count() > 2)
  await select(items.nth(1))
  await page.getByText(`${await items.count()} on this page`).waitFor()
  await page.getByLabel('Background as a code').fill('#ffd02b')
  await shows(items.nth(0), 'backgroundColor', 'rgb(255, 208, 43)')
  await press('Only this one')
  await page.getByText('Only this element changes.').waitFor()
  await shows(items.nth(0), 'backgroundColor', 'rgba(0, 0, 0, 0)')
  await shows(items.nth(1), 'backgroundColor', 'rgb(255, 208, 43)')
  await shot('look-only')
  await press('Save this look')
  await page.locator('.event.version').nth(2).waitFor()
  await finished(id)
  await app.getByRole('button', { name: 'Try it with dinner' }).click()
  await shows(items.nth(1), 'backgroundColor', 'rgb(255, 208, 43)')
  await shows(items.nth(0), 'backgroundColor', 'rgba(0, 0, 0, 0)')
  console.log('ok  one of several elements with the same class is changed alone')

  await post(`/api/p/${id}/ask`, { mode: 'build', text: 'A shorter title', provider: 'local', model: 'scripted' })
  await finished(id)
  assert.ok(JSON.stringify(model.seen[0].body).includes('Chosen by a person in Lovablood'), 'the model never saw who chose this')
  await shows(app.getByRole('heading', { name: 'Undecided?' }), 'fontSize', '70px')
  await app.getByRole('button', { name: 'Try it with dinner' }).click()
  await shows(items.nth(1), 'backgroundColor', 'rgb(255, 208, 43)')
  assert.equal(model.seen.length, 3, 'a look asked a model')
  console.log('ok  the looks are still there after a model changed the app')

  // A browser can't send CSS, another property or a value outside of the list.
  const kept = style(), count = (await project(id)).versions.length
  const look = { keys: ['page', 'title'], class: '', only: true, set: [{ what: 'color', to: '#112233' }] }
  for (const bad of [{ set: [] }, { set: [{ what: 'color', to: 'red;} body{display:none' }] }, { set: [{ what: 'position', to: '1' }] }, { set: [{ what: 'font-size', to: '9999' }] }, { keys: [] }, { only: false }])
    assert.equal((await post(`/api/p/${id}/ask`, { mode: 'look', look: { ...look, ...bad } })).status, 409, JSON.stringify(bad))
  assert.equal((await post(`/api/p/${id}/ask`, { mode: 'look' })).status, 409)
  assert.equal(style(), kept)
  assert.equal((await post(`/api/p/${id}/ask`, { mode: 'look', look: { ...look, keys: ['a"] { } body { display: none } /*'] } })).status, 200)
  assert.equal((await finished(id)).versions.length, count + 1)
  assert.equal(style().slice(kept.length), '#app > [data-key="a\\22 \\5d \\20 \\7b \\20 \\7d \\20 body\\20 \\7b \\20 display\\3a \\20 none\\20 \\7d \\20 \\2f \\2a "] { color: #112233; }\n')
  console.log('ok  the server takes only listed properties and checked values')

  // A page that shows a real app in a frame can't restyle it. Without the sandbox the app has an origin, as on its own site.
  const other = await browser.newPage()
  await other.route('**/preview/**', async r => { const a = await r.fetch(), headers = a.headers(); delete headers['content-security-policy']; await r.fulfill({ response: a, headers }) })
  await other.goto(at + '/api/home')
  const src = at + (await project(id)).preview
  const color = sandboxed => other.evaluate(async ([src, sandboxed]) => {
    const f = document.createElement('iframe')
    if (sandboxed) f.sandbox = 'allow-scripts'
    f.src = src
    const heard = want => new Promise(done => addEventListener('message', function on(e) { const m = JSON.parse(e.data); if (e.source === f.contentWindow && m.vein === want) { removeEventListener('message', on); done(m) } }))
    const ready = heard('ready')
    document.body.append(f)
    await ready
    f.contentWindow.postMessage('look:#app { display: none }', '*')
    // The answer to the next message comes after the first one was handled.
    const told = heard('audit')
    f.contentWindow.postMessage('audit', '*')
    await told
    return f.contentDocument ? f.contentWindow.getComputedStyle(f.contentDocument.getElementById('app')).display : 'hidden from here'
  }, [src, sandboxed])
  assert.equal(await color(false), 'block')
  await color(true)
  assert.equal(await other.frames().at(-1).evaluate(() => getComputedStyle(document.getElementById('app')).display), 'none')
  await other.close()
  console.log('ok  an app on a site of its own takes no styles from the page around it')
  assert.deepEqual(errors, [])
} catch (e) {
  await page.screenshot({ path: join(tmpdir(), 'failed-look.png') }).catch(() => {}); console.log(errors); throw e
} finally { await cleanUp(home, [server], browser, model) }
