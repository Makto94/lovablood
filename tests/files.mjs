// A picture, a PDF and a text file reach the model as themselves, in both wire formats, and through
// a page that picks, pastes and drops them. A failed or stopped request is sent again with its files.
// The model is scripted.
//   node tests/files.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/files, cli/provider, studio/screens
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-files-'))
const model = await fakeModel([{ text: 'A scoreboard, as in your sketch.' }, { text: 'Two people.' }, { text: 'It is a menu.' }])
const port = await freePort()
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

  // The same request once more, after everything that can go wrong with one.
  const again = page.getByRole('button', { name: 'Send it again', exact: true })
  const ends = async (ask, script = []) => {
    model.script.splice(0, Infinity, ...script)
    await post(`/api/p/${id}/ask`, { provider: 'openai', model: 'm', ...ask })
    return finished(id)
  }
  const asked = p => p.events.filter(e => e.kind === 'user').at(-1)
  const sees = async text => { await page.reload(); await page.getByText(text).last().waitFor() }
  assert.match((await ends({ mode: 'chat', text: 'What is on this menu?', files: [pdf] })).events.at(-1).text, /PDFs work with/)
  await sees(/PDFs work with/)
  await again.waitFor()
  await shot('again')
  await page.locator('[data-key=draft]').fill('Something for later')
  model.script.push({ text: 'Soup, mostly.' })
  await again.click()
  await page.getByText('Soup, mostly.').waitFor()
  let p = await finished(id)
  assert.equal(asked(p).text, 'What is on this menu?')
  assert.deepEqual(asked(p).files, [pdf])
  const sent = model.seen.at(-1)
  assert.equal(sent.body.model, 'claude-opus-5-6', 'it went to the model of before, not the one chosen now')
  assert.equal(sent.body.messages.at(-1).content[0].type, 'document')
  assert.equal(await page.locator('[data-key=draft]').inputValue(), 'Something for later')
  assert.equal(await again.count(), 0, 'an answered request was offered again')
  console.log('ok  a failed request is sent again to the model chosen now, with its files')

  const before = model.seen.length
  model.script.push({ hang: true })
  await post(`/api/p/${id}/ask`, { mode: 'plan', text: 'Plan a dessert page', provider: 'openai', model: 'm' })
  await page.reload()
  await page.locator('[data-key=working]').waitFor()
  assert.equal(await again.count(), 0, 'it was offered while something was running')
  // Stopped any earlier, the next request would be the one that hangs.
  while (model.seen.length === before) await new Promise(r => setTimeout(r, 50))
  await press('Stop')
  await again.waitFor()
  model.script.push({ text: 'Cake first.' })
  await again.click()
  await page.getByText('Cake first.').waitFor()
  p = await finished(id)
  assert.ok(p.events.some(e => e.kind === 'plan' && e.text === 'Cake first.'), 'a plan was sent again as something else')
  console.log('ok  a stopped request is sent again')

  p = await ends({ mode: 'build', text: 'Break it' }, [{ tool: 'write_file', input: { path: 'app/app.blood', content: 'namespace app\nlet' } }, ...Array(12).fill({ text: 'Done.' })])
  assert.equal(p.events.at(-1).kind, 'usage')
  await sees(/never passed its checks/)
  await again.waitFor()
  console.log('ok  so is a change that never passed its checks')

  for (const [ask, why] of [
    [{ mode: 'text', old: 'Not in the app', new: 'x' }, /put together by the app/],
    [{ mode: 'file', pick: 'app/app.blood', new: 'namespace app\nlet' }, /never passed its checks/],
    [{ mode: 'domain', new: 'example.com' }, /Publish the app before/],
    [{ mode: 'chat', text: 'Duel', provider: 'demo' }, /has no AI behind it/],
  ]) {
    p = await ends(ask)
    assert.ok(p.events.some(e => e.kind === 'fail' && why.test(e.text)), JSON.stringify(p.events.slice(-4)))
    await sees(why)
    assert.equal(await again.count(), 0, `${ask.mode} was offered again`)
    assert.equal((await post(`/api/p/${id}/ask`, { mode: 'again', provider: 'openai', model: 'm' })).status, 409)
  }
  console.log('ok  what no model was asked is not offered again')
} catch (error) { await page.screenshot({ path: '/tmp/files-failed.png' }).catch(() => {}); throw error } finally { await cleanUp(home, [server], browser, model) }
