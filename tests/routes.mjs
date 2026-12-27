// An app with several pages: the page menu over the preview, and real addresses once it is exported.
//   node tests/routes.mjs [FOLDER FOR SCREENSHOTS]
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-routes-'))
const code = readFileSync(join(root, 'tests/recipes.blood'), 'utf8')
const model = await fakeModel([
  { tool: 'write_file', input: { path: 'app/app_tests.blood', content: 'namespace app\n\ntest "it has a name" { assert TITLE == "Cookbook" }\n' } },
  { tool: 'write_file', input: { path: 'app/app.blood', content: code } },
  { text: 'Your cookbook has three kinds of page.' },
  { tool: 'write_file', input: { path: 'app/app.blood', content: code.replace('Every recipe', 'All our recipes') } },
  { text: 'Renamed.' },
])
const port = 5700 + (process.pid % 90), own = port + 100
const at = `http://localhost:${port}`, site = `http://localhost:${own}`
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, LOVABLOOD_LOCAL_URL: model.url }, stdio: ['ignore', 'ignore', 'inherit'] })
let app
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
const up = async url => { for (let i = 0; i < 80; i++) { try { await fetch(url); return } catch { await new Promise(r => setTimeout(r, 100)) } } }
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 820 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(15000)
try {
  await up(at)
  const id = await (await post('/api/projects', { mode: 'build', text: 'A cookbook', provider: 'local', model: 'scripted' })).text()
  await page.goto(at)
  await page.getByRole('button', { name: /A cookbook/ }).first().click()
  await page.locator('.event.version').waitFor({ timeout: 60000 })
  const frame = page.frameLocator('iframe[data-key=preview]')
  const menu = page.getByLabel('Page', { exact: true })
  const heading = text => frame.getByRole('heading', { name: text }).waitFor()
  await heading("What's for dinner?")
  assert.deepEqual(await menu.locator('option').allTextContents(), ['Home', 'Recipes'])
  await menu.selectOption('/recipes')
  await heading('Every recipe')
  if (shots) await page.screenshot({ path: join(shots, 'pages.png') })
  await frame.getByRole('link', { name: 'Flatbread' }).click()
  await heading('Flatbread')
  await page.waitForFunction(() => document.querySelector('.page-menu').value === '/recipes/1')
  await menu.selectOption('/recipes')
  await post(`/api/p/${id}/ask`, { mode: 'build', text: 'Rename it', provider: 'local', model: 'scripted' })
  await frame.getByRole('heading', { name: 'All our recipes' }).waitFor({ timeout: 60000 })
  console.log('ok  the page menu follows the app, and a new version stays on the open page')

  const tar = join(home, 'app.tar.gz')
  writeFileSync(tar, Buffer.from(await (await fetch(`${at}/api/p/${id}/export`)).arrayBuffer()))
  mkdirSync(join(home, 'own'))
  execFileSync('tar', ['xzf', tar, '-C', join(home, 'own'), '--strip-components=1'])
  execFileSync('./build.sh', { cwd: join(home, 'own'), stdio: 'ignore' })
  app = spawn('./server', [String(own)], { cwd: join(home, 'own/dist'), stdio: 'ignore' })
  await up(site)
  const deep = await fetch(site + '/recipes/1')
  const text = await deep.text()
  assert.equal(deep.status, 200)
  assert.ok(text.includes('>Flatbread</h1>') && text.includes('<title>Recipe · Cookbook</title>'), text.slice(0, 600))
  assert.equal((await fetch(site + '/nothing')).status, 404)
  assert.equal((await fetch(site + '/server')).status, 404)
  await page.goto(site + '/recipes/1')
  const title = text => page.getByRole('heading', { name: text }).waitFor()
  await title('Flatbread')
  await page.getByRole('link', { name: 'Home' }).click()
  await title("What's for dinner?")
  assert.equal(new URL(page.url()).pathname, '/')
  assert.equal(await page.title(), 'Cookbook')
  await page.getByRole('button', { name: 'Surprise me' }).click()
  await title('Flatbread')
  assert.equal(await page.title(), 'Recipe · Cookbook')
  await page.goBack(); await title("What's for dinner?")
  await page.goBack(); await title('Flatbread')
  await page.reload(); await title('Flatbread')
  console.log('ok  an exported app draws each address on its server, and Back and reload work')
} catch (e) { if (shots) await page.screenshot({ path: join(shots, 'routes-failed.png') }); throw e } finally {
  await browser.close(); server.kill(); app?.kill(); model.close()
  rmSync(home, { recursive: true, force: true, maxRetries: 5 })
}
