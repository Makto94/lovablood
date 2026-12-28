// An app with several pages: the page menu over the preview, and real addresses once it is exported.
//   node tests/routes.mjs [FOLDER FOR SCREENSHOTS]
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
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
const port = await freePort(), own = await freePort()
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
  await page.getByRole('button', { name: /Cookbook/ }).first().click()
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

  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: 'SEO', exact: true }).click()
  await page.getByText('with <five> ingredients', { exact: false }).waitFor()
  assert.deepEqual(await page.locator('.look strong').allTextContents(), ['Cookbook', 'Recipes · Cookbook'])
  await page.locator('.look').nth(1).getByText('It has no description', { exact: false }).waitFor()
  if (shots) await page.screenshot({ path: join(shots, 'seo.png') })
  await page.getByRole('button', { name: 'Ask to fix these' }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('textarea')].some(t => t.value.includes('Recipes: It has no description')))
  console.log('ok  the SEO screen reads every page and says what to fix')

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
  const front = await (await fetch(site + '/')).text()
  assert.ok(front.includes('<meta name="description" content="Pick tonight&#39;s dinner from recipes with &lt;five&gt; ingredients or fewer.">') && front.includes(`<meta property="og:image" content="${site}/table.png">`) && front.includes(`<link rel="canonical" href="${site}/">`), front.slice(0, 900))
  assert.ok((await (await fetch(site + '/robots.txt')).text()).includes(`Sitemap: ${site}/sitemap.xml`))
  assert.deepEqual([...(await (await fetch(site + '/sitemap.xml')).text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]), [site + '/', site + '/recipes'])
  assert.ok((await (await fetch(site + '/llms.txt')).text()).includes(`- [Recipes](${site}/recipes)`))
  assert.equal((await fetch(site + '/nothing')).status, 404)
  assert.equal((await fetch(site + '/server')).status, 404)
  // What the browser draws first, before any answer, is what the server sent. The date comes after that.
  await page.goto(site + '/')
  await page.getByText(/^It is [a-z]+day\.$/).waitFor()
  assert.ok(!front.includes('It is '), 'the server drew a date')
  const drawn = await page.evaluate(async () => {
    const { instance: { exports: w } } = await WebAssembly.instantiateStreaming(fetch('/app.wasm'), {})
    w.__wasm_call_ctors?.()
    const s = w.vein_open(), at = w.blood_alloc(65536, 16) >>> 0
    new Uint8Array(w.memory.buffer, at, 1)[0] = 47
    w.vein_event(s, 3, 0n, 0n, at, 1)
    const n = w.vein_html(s, at, 65536) >>> 0
    return new TextDecoder().decode(new Uint8Array(w.memory.buffer, at, n))
  })
  assert.ok(drawn.includes('for dinner?') && front.includes(`<div id="app">${drawn}</div>`), drawn)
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
} catch (e) { if (shots) await page.screenshot({ path: join(shots, 'routes-failed.png') }).catch(() => {}); throw e } finally {
  await cleanUp(home, [server, app], browser, model)
}
