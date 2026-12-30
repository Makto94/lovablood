// What happens after an app works: what is still rough goes back to the model, without putting the working
// version at risk. Then the ten small moves of examples/motion, which the model copies from. The model is scripted.
//   node tests/polish.mjs
// In the Lab: after a change to cli/polish, examples/motion/
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-polish-'))
const port = await freePort(), at = `http://localhost:${port}`
const model = await fakeModel([])
const env = { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_PORT: String(port), LOVABLOOD_LOCAL_URL: model.url }
const program = join(root, 'dist/lovablood')
const file = f => readFileSync(join(root, f), 'utf8')
const studio = spawn(program, [String(port)], { env, stdio: 'ignore' })
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
const finished = async id => { for (;;) { const p = await (await fetch(`${at}/api/p/${id}`)).json(); if (!p.running) return p; await new Promise(r => setTimeout(r, 200)) } }
const use = (tool, input) => new Promise(done => {
  const p = spawn(program, ['use', tool, '-'], { env })
  let text = ''
  p.stdout.on('data', d => text += d); p.stderr.on('data', d => text += d)
  p.on('close', code => done({ ok: code === 0, text }))
  p.stdin.end(JSON.stringify(input))
})
const write = (path, content) => ({ tool: 'write_file', input: { path, content } })
const asks = { provider: 'local', model: 'scripted', mode: 'build' }
const last = () => model.seen.at(-1).body.messages.at(-1).content

const style = file('starter/app/style.css'), rough = style + '.primary { transition: all .3s; background: linear-gradient(#8b5cf6, #6366f1); }\n.gone { margin: 0; }\n'
const code = file('starter/app/app.blood').replace('"Untitled"', '"Bread"'), dead = code + '\npriv fn never(a: u64) -> u64 { a + 1 }\n'
let browser
try {
  for (let i = 0; i < 50 && !(await fetch(at).catch(() => 0)); i++) await new Promise(r => setTimeout(r, 100))

  model.script.push(write('app/app.blood', dead), write('app/style.css', rough), { text: 'Your page is ready.' }, write('app/app.blood', code), write('app/style.css', style), { text: 'Tidied.' })
  const id = await (await post('/api/projects', { ...asks, text: 'A page about bread' })).text()
  let p = await finished(id)
  assert.deepEqual(p.versions.slice(0, 2).map(v => v.title), ['Tidied up', 'A page about bread'], JSON.stringify(p.events, null, 1))
  assert.equal(model.script.length, 0)
  const told = model.seen[3].body.messages.at(-1).content
  for (const what of ['app.never', 'every property', 'purple', 'gone']) assert.ok(told.includes(what), `${what} is missing: ${told}`)
  assert.equal(told.match(/^- /gm).length, 4, told)
  console.log('ok  what is rough goes back to the model after the app is a version, and tidying up is another one')

  model.script.push(write('app/style.css', rough), { text: 'Purple.' }, write('app/app.blood', 'namespace app'), { text: 'Oops.' }, ...Array(6).fill({ text: 'I give up.' }))
  await post(`/api/p/${id}/ask`, { ...asks, text: 'Make it bolder' })
  p = await finished(id)
  assert.equal(p.versions[0].title, 'Make it bolder', JSON.stringify(p.events.slice(-6)))
  assert.ok(readFileSync(join(home, 'projects', id, 'app/style.css'), 'utf8') === rough && p.events.some(e => e.kind === 'fail'))
  console.log('ok  tidying up that fails leaves the version that worked')

  // The rough parts are old now. What the person asked for stays, too.
  model.script.push(write('app/style.css', rough + 'h1 { /* asked: glass */ backdrop-filter: blur(4px); }\n'), { tool: 'check' }, { text: 'Glass.' })
  await post(`/api/p/${id}/ask`, { ...asks, text: 'I want glass' })
  p = await finished(id)
  assert.equal(p.versions[0].title, 'I want glass')
  assert.equal(last(), 'Everything passed: types, tests and build.')
  console.log('ok  old findings and what the person asked for are left alone')

  model.script.push(write('app/style.css', rough + 'h2 { font-size: 9px; }\n'), { text: 'a' }, write('app/style.css', rough + 'h2 { font-size: 10px; }\n'), { text: 'b' }, write('app/style.css', rough + 'h2 { font-size: 11px; }\n'), { text: 'c' })
  await post(`/api/p/${id}/ask`, { ...asks, text: 'Small print' })
  p = await finished(id)
  assert.ok(model.script.length === 0 && p.versions[0].title === 'Tidied up')
  assert.ok(p.events.some(e => e.text.startsWith('Left as it is: ') && e.text.includes('11px')), JSON.stringify(p.events.slice(-6)))
  console.log('ok  after two rounds the rest is named and left')

  model.script.push(write('app/style.css', rough + 'h3 { font-size: 9px; }\n'), { text: 'a' }, { text: 'I would keep it.' })
  await post(`/api/p/${id}/ask`, { ...asks, text: 'Smaller print' })
  p = await finished(id)
  assert.ok(model.script.length === 0 && p.versions[0].title === 'Smaller print' && p.events.some(e => e.text.startsWith('Left as it is: ') && e.text.includes('h3')))
  console.log('ok  a model that changes nothing is not asked again')

  // An outside agent hears of it once. Duel and the ten moves pass the rules that models are held to.
  const made = await use('create_app', { name: 'outside' })
  assert.ok(made.ok, made.text)
  const change = async (from, more = '') => use('change_app', { app: 'outside', summary: from, files: ['app.blood', 'app_tests.blood', 'style.css'].map(f => ({ path: 'app/' + f, content: file(`${from}/${f}`) + (f === 'style.css' ? more : '') })) })
  for (const from of ['demo', 'examples/motion']) { const r = await change(from); assert.ok(r.ok && !r.text.includes('send one more'), r.text) }
  let r = await change('examples/motion', '.gone { margin: 0; font-size: 9px }')
  assert.ok(r.ok && r.text.includes('send one more change_app') && r.text.includes('gone'), r.text)
  r = await change('examples/motion', '.gone { margin: 0; font-size: 9px }\nh2 { margin: 1px }')
  assert.ok(r.ok && !r.text.includes('send one more'), r.text)
  console.log('ok  an outside agent gets the findings with its answer, once')

  browser = await chromium.launch()
  const open = async more => {
    const page = await (await browser.newContext({ viewport: { width: 900, height: 1400 }, ...more })).newPage()
    page.setDefaultTimeout(10000)
    page.on('pageerror', e => { throw e })
    await page.goto(`${at}/app/outside`)
    await page.locator('h1').waitFor()
    return page
  }
  const button = (q, name) => q.getByRole('button', { name, exact: true }), pause = (q, ms) => q.waitForTimeout(ms)
  let q = await open()
  const remove = button(q, 'Delete draft'), back = button(q, 'Deleted. Put it back')
  const kept = async why => { await pause(q, 1100); assert.equal(await back.count(), 0, why) }
  await remove.click()
  await kept('a short press deleted it')
  await remove.hover(); await q.mouse.down(); await pause(q, 300)
  assert.equal(await remove.getAttribute('data-holding'), '')
  await q.mouse.move(5, 5)
  await kept('it was deleted after the pointer left'); await q.mouse.up()
  await remove.hover(); await q.mouse.down(); await back.waitFor(); await q.mouse.up()
  await back.click()
  await remove.focus(); await q.keyboard.press('Enter')
  await kept('a short key press deleted it')
  await q.keyboard.down(' '); await back.waitFor(); await q.keyboard.up(' ')
  await back.click()
  // Only Chromium runs here. Firefox clicks when Space comes up unless keyup itself is refused.
  assert.equal(await remove.evaluate(b => b.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true }))), false, 'Space coming up still presses it in Firefox')
  await remove.hover(); await q.mouse.down(); await pause(q, 200)
  await remove.evaluate(b => { b.disabled = true })
  await kept('it was deleted after it was switched off'); await q.mouse.up()
  await q.mouse.move(5, 5); await remove.hover(); await q.mouse.down()
  await kept('a switched-off button was held'); await q.mouse.up()
  await remove.evaluate(b => { b.disabled = false })
  // This is how a screen reader presses.
  await remove.evaluate(b => b.click())
  await kept('one press of a screen reader deleted it')
  await remove.evaluate(b => b.click())
  await back.waitFor()
  console.log('ok  holding deletes, with a mouse and with the keyboard, and nothing shorter does')

  const vars = async where => where.evaluate(n => Object.fromEntries(['x', 'y', 'tilt'].map(v => [v, parseFloat(n.style.getPropertyValue('--' + v)) || 0])))
  const lean = button(q, 'Say hello'), box = await lean.boundingBox()
  await q.mouse.move(box.x + box.width + 15, box.y + box.height / 2)
  assert.ok((await vars(lean)).x > 0.5)
  // A redraw keeps it where it is.
  await button(q, 'Week').evaluate(b => b.click())
  assert.ok((await vars(lean)).x > 0.5, 'a redraw took the lean away')
  await q.mouse.move(5, 5)
  assert.equal((await vars(lean)).x, 0)
  const drag = async (page, by) => {
    const bubble = page.locator('.bubble')
    await bubble.scrollIntoViewIfNeeded()
    const b = await bubble.boundingBox()
    await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down()
    let most = 0
    for (let i = 1; i <= 12; i++) { await page.mouse.move(b.x + 20 + by * i / 12, b.y + 20); await pause(page, 16); most = Math.max(most, Math.abs((await vars(bubble)).tilt)) }
    await page.mouse.up()
    return { most, ...await vars(bubble) }
  }
  let d = await drag(q, 2000)
  const inside = await q.locator('[data-key=move-swing] .try').boundingBox()
  assert.ok(d.most > 5 && d.tilt === 0 && d.x > 100 && d.x < inside.width, JSON.stringify(d))
  console.log('ok  leaning, dragging and swinging follow the mouse, and stay within bounds')

  await button(q, 'Search').click()
  await q.keyboard.type('drains')
  assert.equal(await q.locator('.move').count(), 1)
  await button(q, 'Close the search').click()
  await button(q, 'Order').click()
  await button(q, 'By name').click()
  assert.equal(await q.locator('.move h2').first().textContent(), 'Button that counts')
  await button(q, 'Send 5 invitations').click()
  assert.ok(await q.locator('.send').isDisabled(), 'the button can be pressed while it counts')
  await button(q, 'Sent. Send again').waitFor()
  await button(q, 'Load again').click()
  await q.locator('.note.arrived').waitFor()
  console.log('ok  the search, the menu, the counting button and the shimmer do their work')

  q = await open({ reducedMotion: 'reduce', viewport: { width: 360, height: 800 } })
  d = await drag(q, 100)
  assert.ok(d.most === 0 && d.x > 50, JSON.stringify(d))
  assert.equal(await q.evaluate(() => document.documentElement.scrollWidth), 360)
  await button(q, 'Like').click()
  assert.ok(await q.locator('.water').evaluate(w => parseFloat(getComputedStyle(w).animationDuration) < 0.01))
  console.log('ok  with less motion nothing swings, and the page fits a small phone')
} finally {
  await cleanUp(home, [studio], browser, model)
}
