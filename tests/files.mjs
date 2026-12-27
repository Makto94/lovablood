// A picture, a PDF and a text file reach the model as themselves, in both wire formats, and through
// a page that picks, pastes and drops them. The model is scripted.
//   node tests/files.mjs [FOLDER FOR SCREENSHOTS]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-files-'))
const model = await fakeModel([{ text: 'A scoreboard, as in your sketch.' }, { text: 'Two people.' }, { text: 'It is a menu.' }])
const port = 5200 + (process.pid % 90)
const at = `http://localhost:${port}`
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, ANTHROPIC_API_KEY: 'made-up', OPENAI_API_KEY: 'made-up', LOVABLOOD_ANTHROPIC_URL: model.url, LOVABLOOD_OPENAI_URL: model.url }, stdio: ['ignore', 'ignore', 'inherit'] })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 820 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(20000)
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
const put = (name, body, headers = { 'x-lovablood': '1' }) => fetch(`${at}/api/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers, body })
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
async function finished(id) {
  for (let i = 0; i < 200; i++) { const p = await (await fetch(`${at}/api/p/${id}`)).json(); if (!p.running) return p; await new Promise(r => setTimeout(r, 150)) }
  throw new Error('the turn never finished')
}
// Puts files on the clipboard or a drag the way a browser does.
const give = (kind, files) => page.evaluate(([kind, files]) => {
  const d = new DataTransfer()
  for (const [name, type, text] of files) d.items.add(new File([text], name, { type }))
  const target = document.querySelector('[data-key=draft]')
  target.dispatchEvent(kind === 'paste' ? new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true }))
}, [kind, files])
try {
  for (let i = 0; i < 50; i++) { try { await fetch(at + '/api/home'); break } catch { await new Promise(r => setTimeout(r, 100)) } }
  assert.equal((await put('a.txt', 'hi', {})).status, 403, 'another site could upload')
  assert.equal((await put('a.bin', Buffer.from([1, 0, 2]))).status, 409)
  assert.equal((await put('big.txt', 'x'.repeat(3_750_000))).status, 409)
  assert.ok((await fetch(at + '/api/files/..%2F..%2Fsecret')).status >= 400)
  assert.equal((await post('/api/projects', { mode: 'chat', text: 'x', provider: 'anthropic', model: 'm', files: ['../../x.png'] })).status, 409)
  assert.equal((await (await fetch(at + '/api/home')).json()).projects.length, 0, 'a refused request left a project behind')
  console.log('ok  unreadable, oversized and outside files are refused')

  await page.goto(at)
  // A sketch bigger than any model needs, drawn here so that the test holds no picture.
  await page.setContent('<body style="margin:0;background:#fff;font:700 150px sans-serif;color:#c8102e"><div style="display:flex;gap:80px;padding:120px"><div style="border:14px solid;border-radius:50px;padding:90px 180px">Sam<br>12</div><div style="border:14px solid;border-radius:50px;padding:90px 180px">Riley<br>9</div></div>')
  await page.setViewportSize({ width: 2600, height: 1000 })
  writeFileSync(join(home, 'Score sketch.png'), await page.screenshot())
  await page.setViewportSize({ width: 1440, height: 820 })
  await page.goto(at)
  await press('Models'); await press('Anthropic'); await press('Done')
  await page.getByLabel('Attach pictures, PDFs or text files').setInputFiles(join(home, 'Score sketch.png'))
  await page.locator('.file img').waitFor()
  await give('paste', [['names.csv', 'text/csv', 'name,score\nSam,12\nRiley,9\n']])
  await page.locator('.file', { hasText: 'names.csv' }).waitFor()
  await give('drop', [['extra.txt', 'text/plain', 'not wanted'], ['rules.pdf', 'application/pdf', '%PDF-1.4 rules']])
  await page.locator('.file:not(.waiting)', { hasText: 'rules.pdf' }).waitFor()
  await press('Remove extra.txt')
  await page.locator('[data-key=draft]').fill('A scoreboard for two, like this sketch')
  await shot('attach-home')
  await press('Build'); await page.locator('[data-key=mode-chat]').click()
  await press('Build it')
  await page.getByText('A scoreboard, as in your sketch.').waitFor()
  await page.locator('.sent-files img').waitFor()
  await shot('attach-talk')
  const parts = model.seen[0].body.messages.at(-1).content
  assert.deepEqual(parts.map(p => p.type), ['image', 'document', 'text'])
  const png = Buffer.from(parts[0].source.data, 'base64')
  assert.equal(png.readUInt32BE(16), 2000, 'the picture was not made smaller')
  assert.equal(Buffer.from(parts[1].source.data, 'base64').toString(), '%PDF-1.4 rules')
  assert.match(parts[2].text, /Riley,9/)
  assert.ok(!JSON.stringify(parts).includes('extra.txt'))
  console.log('ok  picked, pasted and dropped files reached the model')

  const id = readdirSync(join(home, 'projects')).find(x => !x.startsWith('.'))
  const pdf = await (await put('menu.pdf', '%PDF-1.4')).text()
  await post(`/api/p/${id}/ask`, { mode: 'chat', text: 'And this?', provider: 'openai', model: 'm', files: [pdf] })
  assert.match((await finished(id)).events.at(-1).text, /PDFs work with/)
  const png2 = await (await put('menu.png', readFileSync(join(home, 'Score sketch.png')))).text()
  await post(`/api/p/${id}/ask`, { mode: 'chat', text: 'And this?', provider: 'openai', model: 'm', files: [png2] })
  await finished(id)
  assert.match(model.seen.at(-1).body.messages.at(-1).content[0].image_url.url, /^data:image\/png;base64,/)
  console.log('ok  other providers get pictures, and a clear answer about PDFs')
} catch (error) { await page.screenshot({ path: '/tmp/files-failed.png' }); throw error } finally { await browser.close(); server.kill(); model.close(); await new Promise(r => setTimeout(r, 500)); rmSync(home, { recursive: true, force: true, maxRetries: 5 }) }
