// The line between the conversation and the app, and how the app's side follows its own width. Also the rail on
// the left, and how menus and windows open. The built-in example, without a model.
//   node tests/divide.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to studio/screens, studio/studio, vein/host.js, vein/view
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname, shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-divide-'))
const port = await freePort(), at = `http://localhost:${port}`
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home }, stdio: ['ignore', 'ignore', 'inherit'] })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1360, height: 850 } })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', e => errors.push(String(e)))
const shot = async name => { if (shots) await page.screenshot({ path: join(shots, name + '.png') }) }
const line = page.getByRole('separator', { name: 'Width of the conversation' })
const wide = what => page.locator(what).evaluate(n => n.getBoundingClientRect().width)
const near = (a, b, why) => assert.ok(Math.abs(a - b) <= 2, `${why}: ${a}, not ${b}`)
const sign = () => page.locator('[data-key=turn] .i:visible').getAttribute('class')
const says = () => page.locator('.size').evaluate(n => { const s = getComputedStyle(n); return s.opacity === '0' ? '' : JSON.parse(s.getPropertyValue('--as')) })
const still = () => page.waitForFunction(() => !document.querySelector('[data-gliding]') && !document.getAnimations().some(a => a instanceof CSSTransition))
async function drag(to, hold = async () => {}) {
  const b = await line.boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + 200)
  await page.mouse.down()
  await page.mouse.move(to, b.y + 220, { steps: 8 })
  await hold()
  await page.mouse.up()
}
try {
  for (let i = 0; i < 50; i++) { try { await fetch(at + '/api/home'); break } catch { await new Promise(r => setTimeout(r, 100)) } }
  const id = await (await fetch(at + '/api/projects', { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ text: 'Duel', provider: 'demo', pick: 'duel' }) })).text()
  for (let i = 0; i < 400 && (await (await fetch(`${at}/api/p/${id}`)).json()).running; i++) await new Promise(r => setTimeout(r, 150))
  await page.goto(at)
  await page.locator('.project').first().click()
  const app = page.frameLocator('iframe[data-key=preview]')
  await app.getByRole('button', { name: 'Try it with dinner' }).click()
  await app.getByText('Tacos').waitFor()
  const usual = await wide('.side')

  // To the right, over the app's own frame, which must not take the mouse.
  await drag(700, async () => { assert.equal(await says(), 'Tablet'); await shot('tablet') })
  near(await wide('.side'), 649, 'the conversation')
  assert.match(await sign(), /i-tablet/)
  await still()
  assert.equal(await says(), '', 'the label stayed')
  await drag(1340, async () => { assert.equal(await says(), 'Phone'); await shot('phone') })
  near(await wide('.stage'), 368, 'the app at its smallest')
  assert.match(await page.locator('[data-key=turn] .i.as-phone').evaluate(n => getComputedStyle(n).display), /block/)
  await app.getByText('Tacos').waitFor()
  // Everything in the bar fits beside each other.
  const fits = () => page.locator('.bar').evaluate(b => { const all = [...b.children].map(n => n.getBoundingClientRect()).filter(r => r.width); return all.every((r, i) => r.right <= innerWidth && (!i || r.left >= all[i - 1].right - 1)) })
  assert.ok(await fits(), 'the bar is wider than the app')
  await drag(20)
  near(await wide('.side'), 300, 'the conversation at its smallest')
  console.log('ok  the line sizes the conversation and the app, within limits, and the app keeps its place')

  await drag(620)
  const kept = await wide('.side')
  await page.reload()
  await app.getByRole('button', { name: 'Add', exact: true }).waitFor()
  near(await wide('.side'), kept, 'after a reload')
  await line.dblclick()
  await still()
  near(await wide('.side'), usual, 'after a double click')
  await page.reload()
  await app.getByRole('button', { name: 'Add', exact: true }).waitFor()
  near(await wide('.side'), usual, 'the usual width after a reload')
  console.log('ok  the width is kept, and a double click brings the usual one back')

  await line.focus()
  const share = async () => +await line.getAttribute('aria-valuenow')
  const first = await share()
  await page.keyboard.press('ArrowRight')
  await still()
  near(await wide('.side'), usual + 16, 'one step')
  await page.keyboard.press('Shift+ArrowRight')
  await still()
  near(await wide('.side'), usual + 80, 'a large step')
  assert.ok(await share() > first, 'a screen reader hears nothing of it')
  await page.keyboard.press('Home')
  await still()
  near(await wide('.side'), 300, 'Home')
  await page.keyboard.press('End')
  await still()
  near(await wide('.stage'), 368, 'End')
  await page.keyboard.press('ArrowLeft')
  await still()
  near(await wide('.stage'), 384, 'one step back from the end')
  assert.ok(await line.evaluate(n => n === document.activeElement), 'the focus went away')
  console.log('ok  the arrow keys, Home and End do the same')

  // The rail: a name beside the icon that someone points at, and everything moves aside once it is opened.
  await line.dblclick()
  await page.mouse.move(900, 500)
  await still()
  const rail = page.locator('.shelf'), left = () => page.locator('.side').evaluate(n => n.getBoundingClientRect().left)
  near(await wide('.shelf'), 56, 'the rail'); near(await wide('.shelf .brand svg'), 21, 'its drop'); near(await wide('.shelf .project b'), 19, 'the letter of a project'); near(await left(), 56, 'the conversation beside it')
  const opener = rail.getByRole('button', { name: 'Show or hide the sidebar' })
  for (const [name, button] of [['Connectors', rail.getByRole('button', { name: 'Connectors' })], ['Duel', rail.getByRole('button', { name: 'Duel' })]]) {
    const words = button.locator('[data-key=name]'), box = await button.boundingBox()
    const shown = () => words.evaluate(n => +getComputedStyle(n).opacity)
    assert.equal(await shown(), 0)
    await button.hover()
    await still()
    assert.equal(await shown(), 1)
    const at = await words.boundingBox()
    assert.ok(at.x >= 56 && Math.abs(at.y + at.height / 2 - box.y - box.height / 2) < 3, `${name} is not beside its icon`)
    near(await wide('.shelf'), 56, 'the rail opened by itself')
  }
  await shot('rail-names')
  await page.mouse.move(900, 500)
  await opener.focus()
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab')
  await still()
  assert.equal(await rail.locator('[data-key=new] [data-key=name]').evaluate(n => getComputedStyle(n).opacity), '1', 'no name for the keyboard')
  // On the way, the conversation begins where the rail ends, in every frame.
  const way = await opener.evaluate(b => new Promise(done => {
    const all = [], from = performance.now(), look = () => { all.push([document.querySelector('.shelf').getBoundingClientRect().right, document.querySelector('.side').getBoundingClientRect().left]); performance.now() - from < 500 ? requestAnimationFrame(look) : done(all) }
    b.click(); look()
  }))
  assert.ok(way.every(([a, b]) => Math.abs(a - b) < 1), 'the rail covers the conversation while it opens')
  assert.ok(way.every(([a], i) => !i || a >= way[i - 1][0]) && way.some(([a]) => a > 60 && a < 230), 'it jumps open')
  await still()
  assert.equal(await opener.getAttribute('aria-expanded'), 'true')
  near(await left(), 236, 'the conversation beside the open column')
  await shot('rail-open')
  await opener.click()
  await still()
  near(await left(), 56, 'after closing it')
  await page.setViewportSize({ width: 390, height: 800 })
  assert.equal(await rail.isVisible(), false)
  await page.getByRole('button', { name: 'Show or hide the sidebar' }).click()
  await rail.getByRole('button', { name: 'Connectors' }).waitFor()
  await still()
  await shot('rail-phone')
  await page.getByRole('button', { name: 'Close the sidebar' }).click({ position: { x: 360, y: 300 } })
  await rail.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 1360, height: 850 })
  console.log('ok  the rail names its icons, opens with everything moving aside, and is a drawer on a phone')

  // The other screens follow the width they have.
  for (const pane of ['Code', 'More']) {
    await page.getByRole('button', { name: pane, exact: true }).click()
    await page.locator(pane === 'Code' ? '.code' : '.more').waitFor()
    assert.ok(await page.locator('.stage').evaluate(n => n.scrollWidth <= n.clientWidth), `${pane} is wider than its place`)
    await shot(pane.toLowerCase())
  }
  await page.getByRole('button', { name: 'Back to the preview' }).click()
  await line.dblclick()
  await still()
  // A frame that loads is white, so nobody sees it before the app has drawn itself.
  const seen = await page.evaluate(() => new Promise(done => {
    const all = [], frame = document.querySelector('[data-key=preview].layer iframe, iframe[data-key=preview]'), from = frame.src
    let ready = false
    addEventListener('message', e => { if (String(e.data).includes('"ready"')) ready = true })
    document.querySelector('[data-key=reload]').click()
    const look = () => { if (frame.src !== from && !ready) all.push(+getComputedStyle(frame).opacity); if (ready) setTimeout(() => done({ all, end: getComputedStyle(frame).opacity }), 500); else requestAnimationFrame(look) }
    look()
  }))
  assert.equal(seen.end, '1')
  assert.ok(seen.all.every((o, i) => !i || o <= seen.all[i - 1]), 'the empty frame came into sight')
  console.log('ok  an app that loads shows no empty frame')
  await page.getByRole('button', { name: 'Hide the conversation' }).click()
  assert.equal(await line.count(), 0)
  await page.getByRole('button', { name: 'Show the conversation' }).click()
  for (const width of [390, 768, 801, 1024]) {
    await page.setViewportSize({ width, height: 800 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `wider than ${width}`)
    assert.ok(await fits(), `the bar doesn't fit at ${width}`)
    assert.equal(await line.isVisible(), width > 800)
    await shot('at-' + width)
  }
  console.log('ok  every screen fits from a phone to a desk, and the line is only there beside the app')

  // A window comes from below on a phone, and ends where it should.
  await page.setViewportSize({ width: 390, height: 800 })
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  const box = page.getByRole('dialog')
  const moves = () => box.evaluate(n => n.getAnimations().map(a => a.animationName).join())
  assert.equal(await moves(), 'lift')
  await box.evaluate(n => Promise.all(n.getAnimations().map(a => a.finished)))
  const b = await box.boundingBox()
  near(b.y + b.height, 800, 'the end of the window'); near(b.width, 390, 'its width')
  await shot('share-phone')
  await page.keyboard.press('Escape')
  await box.waitFor({ state: 'detached' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  assert.equal(await moves(), '', 'it moves for someone who asked for less motion')
  await page.keyboard.press('Escape')
  console.log('ok  windows open with a short movement, and with none for people who asked for that')
  assert.deepEqual(errors, [])
} catch (e) {
  await page.screenshot({ path: join(tmpdir(), 'failed-divide.png') }).catch(() => {})
  if (shots) await shot('failed')
  console.log(errors); throw e
} finally { await cleanUp(home, [server], browser) }
