// The Database, Users, Storage and Secrets screens on the preview's data, under the umask that many
// Linux users have. The model is scripted. tests/data.mjs covers the server behind them.
//   node tests/panels.mjs [FOLDER FOR SCREENSHOTS]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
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
const port = 5500 + (process.pid % 90)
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
  await page.getByRole('button', { name: /A club page/ }).first().click()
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
} catch (error) { await page.screenshot({ path: '/tmp/panels-failed.png' }); throw error } finally { await browser.close(); server.kill(); model.close(); await new Promise(r => setTimeout(r, 500)); rmSync(home, { recursive: true, force: true, maxRetries: 5 }) }
