// The Database, Users, Storage and Secrets screens on the preview's data, under the umask that many
// Linux users have. The model is scripted. tests/data.mjs covers the server behind them.
//   node tests/panels.mjs [FOLDER FOR SCREENSHOTS]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-panels-'))
const model = await fakeModel([
  { tool: 'write_file', input: { path: 'app/app_tests.blood', content: 'namespace app\n\ntest "it has a name" { assert TITLE == "Club" }\n' } },
  { tool: 'write_file', input: { path: 'app/app.blood', content: readFileSync(join(root, 'tests/club.blood'), 'utf8') } },
  { text: 'Your club is open.' },
])
const port = await freePort()
const at = `http://localhost:${port}`
process.umask(0o002)
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, LOVABLOOD_LOCAL_URL: model.url }, stdio: ['ignore', 'ignore', 'inherit'] })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 820 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(15000)
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
try {
  for (let i = 0; i < 50; i++) { try { await fetch(at + '/api/home'); break } catch { await new Promise(r => setTimeout(r, 100)) } }
  const id = await (await post('/api/projects', { mode: 'build', text: 'A club page', provider: 'local', model: 'scripted' })).text()
  await page.goto(at)
  await page.getByRole('button', { name: /Club/ }).first().click()
  await page.locator('.event.version').waitFor({ timeout: 60000 })
  console.log('ok  an app is built under a umask of 002')
  for (const [text, photo] of [['Bring snacks on Friday', ''], ['New court booked', '']]) assert.equal((await post(`/api/p/${id}/data/preview`, { op: 'insert', table: 'posts', row: JSON.stringify({ text, photo }) })).status, 200)
  const app = page.frameLocator('iframe[data-key=preview]')
  await app.getByLabel('Email').fill('sam@example.com')
  await app.getByLabel('Password').fill('correct horse')
  await app.getByRole('button', { name: 'Sign up' }).click()
  await app.getByText('Signed in as sam@example.com').waitFor()
  await app.locator('input[type=file]').setInputFiles(join(root, 'studio/web/duel.png'))
  await app.getByText('Photo ready').waitFor()

  await press('More'); await press('Database')
  await page.getByRole('cell', { name: 'New court booked' }).waitFor()
  await page.locator('tr', { hasText: 'New court' }).getByRole('button', { name: 'Edit this row' }).click()
  await page.getByLabel('text', { exact: true }).fill('New court booked for Sunday')
  await shot('panel-database')
  await press('Save')
  await page.getByRole('cell', { name: 'New court booked for Sunday' }).waitFor()
  const snacks = page.locator('tr', { hasText: 'snacks' })
  await snacks.getByRole('button', { name: 'Delete this row' }).click()
  assert.equal(await snacks.count(), 1, 'one click deleted a row')
  await snacks.getByRole('button', { name: 'Delete this row' }).click()
  await snacks.waitFor({ state: 'detached' })
  await press('Add a row')
  await page.getByLabel('text', { exact: true }).fill('Added by hand')
  await press('Save')
  await page.getByRole('cell', { name: 'Added by hand' }).waitFor()
  console.log('ok  rows are shown, edited, added, and deleted on the second click')

  const table = page.locator('[data-key=csv]'), bring = text => page.getByLabel('Add from CSV').setInputFiles({ name: 'posts.csv', mimeType: 'text/csv', buffer: Buffer.from(text) })
  const hard = ['=HYPERLINK("http://x")', 'one\r\ntwo', 'a, "b"; c', 'שלום 日本 Ærlig 🩸']
  await bring('Text,photo,Mood\n' + hard.map(t => `"${t.replaceAll('"', '""')}",,good`).join('\n') + '\n"never","ends')
  await page.getByText('In row 6 a cell begins with a quotation mark').waitFor()
  await bring(Buffer.from([0x54, 0x0a, 0xe6, 0x0a]))
  await page.getByText("This file isn't in UTF-8").waitFor()
  await bring('text\n' + 'x'.repeat(5_000_001))
  await page.getByText('It can be 5 MB at most').waitFor()
  await bring('Text,photo,Mood\n' + hard.map((t, i) => `"${t.replaceAll('"', '""')}",,${i}`).join('\n') + '\n')
  assert.equal(await table.getByLabel('Where Text goes').inputValue(), 'text')
  assert.equal(await table.getByLabel('What Mood is').inputValue(), 'whole')
  await table.getByLabel('What Mood is').selectOption('yes')
  await table.getByText('Row 4, Mood: "2" isn\'t yes or no.').waitFor()
  assert.equal(await table.getByRole('button', { name: /^Add/ }).count(), 0, 'a file with a mistake can be added')
  await shot('panel-csv-wrong')
  await table.getByLabel('Where Mood goes').selectOption('')
  await table.getByRole('button', { name: 'Add 4 rows' }).waitFor()
  await shot('panel-csv')
  const count = async () => (await (await post(`/api/p/${id}/data/preview`, { op: 'overview' })).json()).tables[0].rows
  assert.equal(await count(), 2, 'rows were saved before anyone said so')
  await table.getByRole('button', { name: 'Add 4 rows' }).click()
  await page.getByText('Added 4 rows to posts.').waitFor()
  await page.getByRole('cell', { name: hard[3] }).waitFor()
  assert.equal(await count(), 6)
  // More rows than one page, and out again: the download has them all, and going back in they are the same.
  await bring('text,photo\n' + Array.from({ length: 250 }, (_, i) => `row ${i},`).join('\n'))
  await table.getByRole('button', { name: 'Add 250 rows' }).click()
  await page.getByText('Added 250 rows to posts.').waitFor()
  const [file] = await Promise.all([page.waitForEvent('download'), press('Download CSV')])
  assert.equal(file.suggestedFilename(), 'posts.csv')
  const csv = readFileSync(await file.path(), 'utf8')
  assert.equal(csv.split('\r\n').length, 256 + 1 + 1 + 1, 'not every row is in the download')
  assert.ok(csv.startsWith('\ufeff"text","photo","id","owner","at"\r\n') && csv.includes(`"'=HYPERLINK(""http://x"")"`))
  assert.ok(!readdirSync(join(home, 'projects', id, '.lovablood')).some(f => f.endsWith('.csv') || f === 'import.json'), 'a copy of the rows was left behind')
  await bring(csv)
  await table.getByRole('button', { name: 'Add 256 rows' }).click()
  await page.getByText('Added 256 rows to posts.').waitFor()
  const read = async skip => (await (await post(`/api/p/${id}/data/preview`, { op: 'rows', table: 'posts', skip })).json()).map(r => [r.text, r.photo])
  const newest = [...await read(0), ...await read(100), ...await read(200)].slice(0, 256)
  const before = [...await read(256), ...await read(356), ...await read(456)]
  assert.deepEqual(newest, before)
  assert.deepEqual(newest.slice(250, 254).map(r => r[0]).reverse(), hard)
  await bring('text\nchanged my mind')
  await table.getByRole('button', { name: 'Cancel' }).click()
  await table.waitFor({ state: 'detached' })
  assert.equal(await count(), 512)
  console.log('ok  a CSV goes in after its mistakes are said, and a table comes out whole and harmless')

  await press('Users')
  await page.getByText('sam@example.com').waitFor()
  await page.getByLabel('Email of someone to add').fill('riley@example.com')
  await press('Add')
  await page.locator('.made code').waitFor()
  assert.ok((await page.locator('.made code').textContent()).length >= 12)
  await shot('panel-users')
  await press('Done')
  const riley = page.locator('.file-list li', { hasText: 'riley' })
  await riley.getByRole('button', { name: 'Admin' }).click()
  await riley.locator('[aria-pressed=true]').waitFor()
  console.log('ok  people are added with a password shown once, and made admins')

  await press('Storage')
  await page.waitForFunction(() => document.querySelector('.face img')?.naturalWidth > 0)
  await shot('panel-storage')
  await press('Secrets')
  await page.getByText('Sent only to weather.example.com').waitFor()
  await press('Add')
  await page.getByLabel('Paste the key').fill('a-weather-key')
  await press('Save')
  await page.locator('.set').waitFor()
  assert.ok(!(await page.content()).includes('a-weather-key'))
  await shot('panel-secrets')
  console.log('ok  uploads are shown, and a key is set without coming back')
} catch (error) { await page.screenshot({ path: '/tmp/panels-failed.png' }).catch(() => {}); throw error } finally { await cleanUp(home, [server], browser, model) }
