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
const still = () => page.waitForFunction(() => !document.querySelector('[data-divide][data-gliding]') && !document.getAnimations().some(a => a instanceof CSSTransition))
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
  // Every screen that is drawn on the way back into the project.
  await page.addInitScript(() => {
    if (top !== self) return
    window.drawn = []
    const look = () => {
      const front = document.querySelector('.front')
      const now = front && getComputedStyle(front).opacity !== '0' ? 'home' : document.querySelector('.space.alone') ? 'a project without its app' : document.querySelector('.space') ? 'the project' : ''
      if (now && window.drawn.at(-1) !== now) window.drawn.push(now)
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  await page.reload()
  await app.getByRole('button', { name: 'Add', exact: true }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.drawn), ['the project'], 'a reload shows another screen first')
  near(await wide('.side'), kept, 'after a reload')
  await line.dblclick()
  await still()
  near(await wide('.side'), usual, 'after a double click')
  await page.reload()
  await app.getByRole('button', { name: 'Add', exact: true }).waitFor()
  near(await wide('.side'), usual, 'the usual width after a reload')
  console.log('ok  a reload goes straight back into the project, with the width that was kept, and a double click brings the usual one back')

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

  // The app keeps its own edge, also while the line is at its widest.
  await line.hover()
  await page.waitForTimeout(300)
  assert.ok(await page.evaluate(() => { const r = document.querySelector('.stage').getBoundingClientRect(); return [.1, .5, .9].every(y => document.elementFromPoint(r.left + 2, r.top + r.height * y).closest('.stage')) }), 'the line covers the edge of the app')

  // The rail: a name beside the icon that someone points at, and everything moves aside once it is opened.
  await line.dblclick()
  await page.mouse.move(900, 500)
  await still()
  const rail = page.locator('.shelf'), left = () => page.locator('.side').evaluate(n => n.getBoundingClientRect().left)
  near(await wide('.shelf'), 56, 'the rail'); near(await wide('.shelf .brand svg'), 21, 'its drop'); near(await wide('.shelf .project b'), 19, 'the letter of a project'); near(await left(), 56, 'the conversation beside it')
  assert.ok(await rail.evaluate(n => getComputedStyle(n).backgroundColor === getComputedStyle(document.body).backgroundColor && getComputedStyle(n).borderRightWidth === '0px'), 'the rail looks apart from the conversation')
  const opener = rail.getByRole('button', { name: 'Show or hide the sidebar' })
  // One bubble names every button without words. The first one waits, and the next ones are there at once.
  const tips = page.locator('.tips'), named = text => page.waitForFunction(text => { const n = document.querySelector('.tips'); return 'shown' in n.dataset && n.textContent === text }, text, { timeout: 3000 })
  const head = name => page.locator('.who').getByRole('button', { name, exact: true })
  await head('History').hover()
  assert.equal(await tips.getAttribute('data-shown'), null, 'it came at once')
  await named('History')
  const since = Date.now()
  await head('Hide the conversation').hover()
  await named('Hide the conversation')
  assert.ok(Date.now() - since < 400, 'the next one waited again')
  // Each of them, wherever it is, whole and inside the window.
  const bare = await page.locator('.who button, .bar button:not(.on), .bar a, .composer button, .composer label').all()
  let count = 0
  for (const b of bare) {
    if (!await b.isVisible()) continue
    await b.hover()
    await page.waitForFunction(() => 'shown' in document.querySelector('.tips').dataset, null, { timeout: 2000 }).catch(() => {})
    await still()
    const t = await tips.evaluate(n => ({ shown: 'shown' in n.dataset, text: n.textContent, ...n.getBoundingClientRect().toJSON() })), words = await b.evaluate(n => n.ariaLabel || n.textContent)
    if (!t.shown) { assert.fail(`nothing explains "${words}"`) }
    assert.ok(t.left >= 0 && t.right <= 1360 && t.top >= 0 && t.bottom <= 850, `"${t.text}" is cut off`)
    count++
  }
  assert.ok(count > 10, `only ${count} were tried`)
  await page.locator('[data-key=attach]').hover(); await named('Attach pictures, PDFs or text files'); await still(); await shot('tip-attach')
  await page.emulateMedia({ colorScheme: 'dark' }); await still(); await shot('tip-dark'); await page.emulateMedia({ colorScheme: null })
  // It goes with a press and with Escape, and an open menu needs none.
  await page.getByRole('button', { name: 'More options', exact: true }).hover(); await named('More options')
  await page.mouse.down(); await page.mouse.up()
  await page.locator('[data-key=plus-menu]').waitFor()
  assert.equal(await tips.getAttribute('data-shown'), null)
  await page.keyboard.press('Escape')
  await page.mouse.move(900, 500)
  await head('History').focus()
  await named('History')
  await page.keyboard.press('Escape')
  assert.equal(await tips.getAttribute('data-shown'), null, 'Escape leaves it there')
  console.log(`ok  a bubble explains each of ${count} buttons, at once after the first one, and goes when it should`)
  // Pointing at the rail opens it over the page, which stays where it is. Its names are in it, so no bubble comes.
  const frames = page.evaluate(() => new Promise(done => {
    const all = [], from = performance.now(), look = () => { all.push([document.querySelector('.shelf').offsetWidth, document.querySelector('.side').getBoundingClientRect().left]); performance.now() - from < 1200 ? requestAnimationFrame(look) : done(all) }
    look()
  }))
  await rail.getByRole('button', { name: 'Connectors' }).hover()
  const over = await frames
  assert.ok(over.every(([, side]) => Math.abs(side - 56) < 1), 'the page moves when someone only points at the rail')
  assert.ok(over.every(([w], i) => !i || w >= over[i - 1][0]) && new Set(over.map(([w]) => w)).size > 5, 'it jumps open')
  near(await wide('.shelf'), 236, 'the rail under the mouse')
  assert.equal(await rail.locator('[data-key=label]').first().evaluate(n => getComputedStyle(n).opacity), '1', 'its names are not there')
  assert.equal(await tips.evaluate(n => getComputedStyle(n).visibility), 'hidden', 'a bubble repeats the name')
  await shot('rail-over')
  await page.mouse.move(900, 500); await still()
  near(await wide('.shelf'), 56, 'the rail without the mouse')
  // The button keeps it open, and a second press closes it, also while the mouse is still there.
  await opener.hover(); await still(); near(await wide('.shelf'), 236, 'the rail under the mouse, at its button')
  await opener.click(); await page.mouse.move(900, 500); await still(); near(await left(), 236, 'the conversation beside the kept column')
  await opener.click(); await still(); near(await wide('.shelf'), 56, 'after the press that closes it'); near(await left(), 56, 'the conversation after it')
  await page.mouse.move(900, 500); await head('History').focus()
  // The keyboard opens it too.
  await opener.focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await still(); near(await wide('.shelf'), 236, 'the rail with the keyboard in it')
  await head('History').focus(); await still(); near(await wide('.shelf'), 56, 'the rail without the keyboard')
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
  // Closing it must not show names on the way.
  const popped = await opener.evaluate(b => new Promise(done => {
    let any = false
    const from = performance.now(), look = () => { const n = document.querySelector('.tips'); any ||= 'shown' in n.dataset && n.textContent !== 'History'; performance.now() - from < 700 ? requestAnimationFrame(look) : done(any) }
    b.click(); look()
  }))
  assert.equal(popped, false, 'a name pops up while it closes')
  await still()
  near(await left(), 56, 'after closing it')
  console.log('ok  the rail opens over the page under the mouse, and its button keeps it open with everything moving aside')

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
  // The conversation leaves and comes back like the rail: the app's edge glides, and takes the conversation along.
  const glide = async (name, to) => {
    const all = await page.getByRole('button', { name }).evaluate(b => new Promise(done => {
      const all = [], at = s => document.querySelector(s).getBoundingClientRect(), from = performance.now()
      const look = () => { all.push({ edge: at('.stage').left, end: at('.side').right, button: b.getBoundingClientRect().left }); performance.now() - from < 600 ? requestAnimationFrame(look) : done(all) }
      look(); b.click()
    }))
    await still()
    const way = Math.sign(to - all[0].edge)
    near(all.at(-1).edge, to, name)
    assert.ok(all.every((f, i) => !i || (f.edge - all[i - 1].edge) * way > -1), `${name}: it goes back on the way`)
    assert.ok(all.filter(f => Math.abs(f.edge - to) > 3 && Math.abs(f.edge - all[0].edge) > 3).length > 3, `${name}: it jumps`)
    assert.ok(all.every(f => f.edge - f.end > -1 && f.edge - f.end < 9), `${name}: the conversation comes apart from the app`)
    assert.ok(all.every(f => Math.abs(f.button - all[0].button) < 1), `${name}: the button moves away from the mouse`)
  }
  const edge = await page.locator('.stage').evaluate(n => n.getBoundingClientRect().left)
  await glide('Hide the conversation', 64)
  assert.equal(await line.count(), 0)
  assert.equal(await page.locator('.side').isVisible(), false)
  await shot('no-talk')
  await glide('Show the conversation', edge)
  assert.equal(await page.locator('.side').isVisible(), true)
  console.log('ok  the conversation closes and opens as smoothly as the rail')
  for (const width of [801, 1024, 1360]) {
    await page.setViewportSize({ width, height: 800 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `wider than ${width}`)
    assert.ok(await fits(), `the bar doesn't fit at ${width}`)
    assert.equal(await line.isVisible(), true)
    const row = await page.evaluate(() => ['plus', 'voice', 'mode', 'send'].map(key => document.querySelector(`.composer [data-key=${key}]`)?.getBoundingClientRect()).filter(r => r?.width).map(r => r.top + r.height / 2))
    assert.ok(row.length >= 3 && Math.max(...row) - Math.min(...row) < 3, `the buttons under the box take two lines at ${width}`)
    await still()
    await shot('at-' + width)
  }
  console.log('ok  every screen fits at each width, with the line beside the app')

  // This window grows a little from its button as it opens.
  // The page writes down what moves, because the movement can be over before anyone looks.
  await page.evaluate(() => { window.moved = []; addEventListener('animationstart', e => { if (e.target.matches('[role=dialog]')) window.moved.push(e.animationName) }, true) })
  const box = page.getByRole('dialog')
  const moves = async () => {
    await page.evaluate(() => { window.moved = [] })
    await page.getByRole('button', { name: 'Share', exact: true }).click()
    await box.waitFor()
    await page.waitForTimeout(300)
    await page.keyboard.press('Escape')
    await box.waitFor({ state: 'detached' })
    return page.evaluate(() => window.moved.join())
  }
  assert.equal(await moves(), 'open')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await moves(), '', 'it moves for someone who asked for less motion')
  console.log('ok  windows open with a short movement, and with none for people who asked for that')
  assert.deepEqual(errors, [])
} catch (e) {
  await page.screenshot({ path: join(tmpdir(), 'failed-divide.png') }).catch(() => {})
  if (shots) await shot('failed').catch(() => {})
  console.log(errors); throw e
} finally { await cleanUp(home, [server], browser) }
