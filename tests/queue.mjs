// Writing on while Lovablood works: requests wait and go out in their order, one goes to the model at once with
// its picture, and after a stop or a failure the rest waits for the person. Also more files than a model can be
// shown. The model is scripted.
//   node tests/queue.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/agent, cli/files, cli/project, cli/queue, studio/queue, studio/screens, studio/studio, vein/host.js
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { chooseModel, cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-queue-'))
const model = await fakeModel([])
// Waits until the test lets the model answer.
const gate = () => { let open; const wait = new Promise(r => { open = r }); return { wait, open } }
const port = await freePort()
const at = `http://localhost:${port}`
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, ANTHROPIC_API_KEY: 'made-up', OPENAI_API_KEY: 'made-up', LOVABLOOD_ANTHROPIC_URL: model.url, LOVABLOOD_OPENAI_URL: model.url }, stdio: ['ignore', 'ignore', 'inherit'] })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(20000)
const errors = []
page.on('pageerror', e => errors.push(String(e)))
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
const draft = page.locator('[data-key=draft]')
const queue = page.getByRole('region', { name: 'Waiting requests' })
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
const project = async id => (await fetch(`${at}/api/p/${id}`)).json()
const until = async (what, yes) => { for (let i = 0; i < 200; i++) { const r = await yes(); if (r) return r; await new Promise(r => setTimeout(r, 100)) } throw new Error('never: ' + what) }
const idle = id => until('the end of the work', async () => { const p = await project(id); return !p.running && p })
const said = p => p.events.filter(e => e.kind === 'user').map(e => e.text)
const last = n => JSON.stringify(model.seen[n].body.messages)
const text = m => JSON.stringify(m)
try {
  await until('the server', () => fetch(at + '/api/home').then(() => true, () => false))
  await page.goto(at)
  await chooseModel(page, 'Anthropic', 'claude-opus-5-6')
  await press('Build'); await page.locator('[data-key=mode-chat]').click()
  const first = gate(), second = gate()
  model.script.push({ hold: first.wait, tool: 'read_file', input: { path: 'app/app.blood' } }, { hold: second.wait, text: 'A page about clouds.' }, { text: 'It is blue.' }, { text: 'It is big.' })
  await draft.fill('What is this app?')
  await press('Build it')
  await page.getByText('Thinking...').waitFor()
  await until('the first request', () => model.seen.length === 1)
  const id = (await (await fetch(at + '/api/home')).json()).projects[0].id

  // Enter waits, and the box is free again.
  await draft.fill('What color is it?'); await draft.press('Enter')
  await queue.getByText('What color is it?').waitFor()
  assert.equal(await draft.inputValue(), '')
  await draft.fill('Is it big?'); await draft.press('Enter')
  await queue.getByText('Is it big?').waitFor()
  await draft.fill('Something I regret'); await draft.press('Enter')
  const regret = queue.locator('li', { hasText: 'Something I regret' })
  await regret.getByRole('button', { name: 'Edit' }).click()
  await regret.waitFor({ state: 'detached' })
  assert.equal(await draft.inputValue(), 'Something I regret')
  await draft.fill('Something else'); await draft.press('Enter')
  await queue.locator('li', { hasText: 'Something else' }).getByRole('button', { name: 'Remove' }).click()
  await queue.getByText('Something else').waitFor({ state: 'detached' })
  assert.equal(model.seen.length, 1, 'a waiting request reached the model')
  console.log('ok  Enter lets a request wait, and it can be edited or removed')

  // Ctrl+Enter, with a picture, reaches the model that is working.
  await page.locator('.drop input').setInputFiles(join(root, 'studio/web/duel.png'))
  await page.locator('.file img').waitFor()
  await draft.fill('Look at this photo too')
  await shot('queue')
  await draft.press('Control+Enter')
  await queue.getByText('Goes in with the next step').waitFor()
  await shot('queue-now')
  first.open()
  await until('the next step', () => model.seen.length === 2)
  const now = model.seen[1].body.messages
  assert.equal(now.at(-2).content[0].type, 'tool_result')
  assert.deepEqual(now.at(-1).content.map(c => c.type), ['image', 'text'])
  assert.match(text(now.at(-1)), /sent this while you were working.*Look at this photo too/)
  assert.ok(!text(now).includes('What color'))
  second.open()
  let p = await idle(id)
  assert.deepEqual(said(p), ['What is this app?', 'Look at this photo too', 'What color is it?', 'Is it big?'])
  assert.equal(p.queue.length, 0)
  assert.equal(model.seen.length, 4)
  assert.match(last(2), /What color is it\?/); assert.ok(!last(2).includes('Is it big'))
  await page.getByText('It is big.').waitFor()
  await queue.waitFor({ state: 'detached' })
  await shot('queue-done')
  console.log('ok  Ctrl+Enter reaches the working model with its picture, and the rest goes out in order')

  // One that comes while the model writes its last words still counts.
  const end = gate()
  model.script.push({ hold: end.wait, text: 'Done.' }, { text: 'And thanks to you too.' })
  await draft.fill('Say done'); await press('Send')
  await until('the request', () => model.seen.length === 5)
  await draft.fill('And say thanks'); await press('Send now')
  await queue.getByText('Goes in with the next step').waitFor()
  end.open()
  await idle(id)
  assert.match(text(model.seen[5].body.messages.at(-1)), /And say thanks/)
  await page.getByText('And thanks to you too.').waitFor()
  console.log('ok  one that comes at the very end is still answered')

  // A stop holds what waits.
  model.script.push({ hang: true })
  await draft.fill('Something endless'); await press('Send')
  await until('the request', () => model.seen.length === 7)
  await draft.fill('After the stop'); await draft.press('Enter')
  await queue.getByText('After the stop').waitFor()
  await press('Stop')
  await queue.getByRole('heading', { name: 'Not sent yet' }).waitFor()
  await shot('queue-held')
  model.script.push({ text: 'Fine.' })
  await draft.fill('Something short'); await press('Send')
  await page.getByText('Fine.').waitFor()
  p = await idle(id)
  assert.equal(p.queue.length, 1, 'a held request went out by itself')
  model.script.push({ text: 'The stop is over.' })
  await queue.getByRole('button', { name: 'Send this' }).click()
  await page.getByText('The stop is over.').waitFor()
  p = await idle(id)
  // And so does a failure.
  const bad = gate()
  model.script.push({ hold: bad.wait, status: 400, message: 'no credit' })
  await post(`/api/p/${id}/ask`, { mode: 'chat', text: 'This fails', provider: 'anthropic', model: 'm' })
  await post(`/api/p/${id}/ask`, { mode: 'chat', text: 'Then this', provider: 'anthropic', model: 'm', when: 'next' })
  // A change can't go into an answer, so it waits although it was sent at once.
  await post(`/api/p/${id}/ask`, { mode: 'build', text: 'Change it', provider: 'anthropic', model: 'm', when: 'now' })
  p = await project(id)
  assert.deepEqual(p.queue.map(w => [w.ask.text, w.now]), [['Change it', false], ['Then this', false]])
  assert.equal((await post(`/api/p/${id}/ask`, { mode: 'chat', text: 'x', provider: 'anthropic', model: 'm' })).status, 409)
  bad.open()
  p = await idle(id)
  assert.ok(p.queue.length === 2 && p.queue.every(w => w.held), JSON.stringify(p.queue))
  for (const w of p.queue) assert.equal((await post(`/api/p/${id}/queue`, { id: w.id, op: 'remove' })).status, 200)
  assert.equal((await post(`/api/p/${id}/queue`, { id: p.queue[0].id, op: 'now' })).status, 409)
  console.log('ok  after a stop or a failure, what waits stays until the person sends it')

  // More pictures than a model can be shown.
  const png = readFileSync(join(root, 'studio/web/duel.png'))
  for (let i = 0; i < 60; i++) writeFileSync(join(home, `face-${i}.png`), png)
  await page.locator('.drop input').setInputFiles(Array.from({ length: 60 }, (_, i) => join(home, `face-${i}.png`)))
  await until('sixty files', async () => await page.locator('.attached .file:not(.waiting)').count() === 60)
  await shot('many-files')
  model.script.push({ text: 'Many faces.' })
  await draft.fill('All my faces'); await press('Send')
  await page.getByText('Many faces.').waitFor()
  const parts = model.seen.at(-1).body.messages.at(-1).content
  assert.equal(parts.filter(c => c.type === 'image').length, 50)
  assert.match(parts.at(-1).text, /face-59\.png.*can't see the last 10/s)
  p = await idle(id)
  assert.equal(p.attached.filter(f => /face-/.test(f)).length, 60)
  assert.deepEqual(errors, [])
  console.log('ok  sixty pictures go along: the model sees fifty and knows the names of all')
} catch (e) { await page.screenshot({ path: '/tmp/failed-queue.png' }).catch(() => {}); throw e } finally { await cleanUp(home, [server], browser, model) }
