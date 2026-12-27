// Publishes through a stand-in for gcloud that records its arguments and runs the app here instead.
// It proves what Lovablood asks Google for, not what Google answers.
//   node tests/publish.mjs [FOLDER FOR SCREENSHOTS]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, chmodSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-publish-'))
const bin = join(home, 'bin'), calls = join(home, 'calls')
mkdirSync(bin)
const put = (name, text) => { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755) }
put('gcloud', `#!/bin/sh
echo "$*" >> ${calls}
case "$*" in
  "config list"*) echo '{"core":{"account":"someone@example.com","project":"my-shop-1"}}' ;;
  "run deploy"*) [ -e ${home}/refuse ] && { echo "Building..." >&2; echo "ERROR: (gcloud.run.deploy) PERMISSION_DENIED" >&2; exit 1; }; echo "https://app-duel.example.run.app" ;;
esac
`)
// The address is made up, so the check that the app answers there is played as well.
put('curl', `#!/bin/sh
echo '<meta name="generator" content="lovablood">'
`)
const port = 5100 + (process.pid % 90)
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home }, stdio: ['ignore', 'ignore', 'inherit'] })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: process.argv[2] ? 2 : 1 })
page.setDefaultTimeout(20000)
const shot = name => process.argv[2] && page.screenshot({ path: join(process.argv[2], name + '.png') })
const asked = () => readFileSync(calls, 'utf8').trim().split('\n')
const press = name => page.getByRole('button', { name, exact: true }).click()
try {
  await new Promise(r => setTimeout(r, 400))
  await page.goto(`http://localhost:${port}`)
  await page.getByRole('button', { name: /Duel example/ }).click()
  await page.getByText('settle any choice').first().waitFor()
  await press('Publish')
  await page.getByText('someone@example.com').waitFor()
  assert.equal(await page.getByLabel("The project's id").inputValue(), 'my-shop-1')
  await shot('publish')
  assert.ok(asked().every(c => c.startsWith('config list')), 'something was sent before Publish was pressed')
  console.log('ok  the panel shows the account and sends nothing')

  writeFileSync(join(home, 'refuse'), '')
  await page.locator('[data-key=publish-now]').click()
  await page.getByText('PERMISSION_DENIED').waitFor()
  assert.equal(await page.getByText('Open live app').count(), 0)
  rmSync(join(home, 'refuse'))
  console.log("ok  a refusal is shown in Google's words")

  await press('Publish')
  await page.getByText('someone@example.com').waitFor()
  await page.locator('[data-key=publish-now]').click()
  await page.getByText('Open live app').waitFor()
  await shot('published')
  const deploys = asked().filter(c => c.startsWith('run deploy'))
  assert.equal(new Set(deploys).size, 1, 'the service changed its name')
  assert.match(deploys[0], /^run deploy app-duel-[a-z]{6} --source=\S+ --project=my-shop-1 --region=us-central1 --allow-unauthenticated .* --max-instances=2 /)
  assert.ok(!asked().some(c => /storage|secrets|iam/.test(c)), 'an app that keeps nothing got a bucket')
  assert.ok(existsSync(join(deploys[0].match(/--source=(\S+)/)[1], 'Dockerfile')))
  console.log('ok  publishing uploads the project with its Dockerfile, under one name')

  await press('Publish')
  await press('Take it offline')
  await page.getByText('The app is offline.').waitFor()
  assert.match(asked().at(-1), /^run services delete app-duel-[a-z]{6} --project=my-shop-1 --region=us-central1 --quiet$/)
  console.log('ok  taking it offline deletes that service only')
} catch (e) { await page.screenshot({ path: '/tmp/failed.png' }); throw e }
finally { await browser.close(); server.kill(); await new Promise(r => setTimeout(r, 500)); rmSync(home, { recursive: true, force: true, maxRetries: 5 }) }
