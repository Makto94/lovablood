// Signing in to Google Cloud from the publish window, with a stand-in for `gcloud` that prints what the real
// 594.0.0 printed on 2027-01-01.
//   node tests/cloud_signin.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/cloud_signin, cli/publish, cli/signin, studio/cloud
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-cloud-'))
const bin = join(home, 'bin')
mkdirSync(bin)
writeFileSync(join(bin, 'gcloud'), `#!/bin/sh
H='${home}'
case "$*" in
  "auth login"*) echo "Go to the following link in your browser, and complete the sign-in prompts:"; echo
    echo "    https://accounts.google.com/o/oauth2/auth?state=made-up"; echo
    printf 'Once finished, enter the verification code provided in your browser: '; read code
    if [ "$code" = "4/good-code" ]; then touch $H/in; else echo "ERROR: There was a problem with web authentication."; echo "ERROR: (gcloud.auth.login) (invalid_grant) Malformed auth code."; exit 1; fi ;;
  "config list"*) if [ -f $H/in ]; then echo '{"core":{"account":"someone@example.com"}}'; else echo '{}'; fi ;;
  "projects list"*) echo my-shop-1; echo my-garden-2 ;;
esac
`, { mode: 0o755 })
const port = await freePort()
const at = `http://localhost:${port}`
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_HOME: join(home, 'projects'), LOVABLOOD_CONTAINER: '1' }, stdio: ['ignore', 'ignore', 'inherit'] })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(20000)
const errors = []
page.on('pageerror', e => errors.push(String(e)))
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
const link = page.getByRole('link', { name: "Open Google's sign-in page" })
const code = async text => { await page.locator('[data-key=cloud-code]').fill(text); await page.getByRole('dialog').getByRole('button', { name: 'Sign in', exact: true }).click() }
try {
  for (let i = 0; i < 50; i++) { try { await fetch(at + '/api/home'); break } catch { await new Promise(r => setTimeout(r, 100)) } }
  await page.goto(at)
  await page.getByRole('button', { name: 'An example' }).click()
  await page.getByText('settle any choice').first().waitFor()
  await press('Publish')
  await page.getByText("can't see the Google Cloud sign-in you already have outside").waitFor()
  await shot('cloud-start')
  await press('Sign in to Google Cloud')
  await link.waitFor()
  assert.equal(await link.getAttribute('href'), 'https://accounts.google.com/o/oauth2/auth?state=made-up')
  await shot('cloud-link')
  await code('4/bad')
  await page.getByText("Google didn't accept that code.").waitFor()
  await press('Get a new link')
  await link.waitFor()
  await code('4/good-code')
  await page.getByText('Signed in as someone@example.com').waitFor()
  await page.getByText('Yours: my-shop-1, my-garden-2').waitFor()
  await shot('cloud-done')
  const dir = join(home, 'config/lovablood/cloud-signin')
  assert.equal(statSync(dir).mode & 0o077, 0)
  assert.ok(!readdirSync(dir).some(f => f.startsWith('code')), 'the code was kept')
  assert.equal((await fetch(`${at}/api/cloud/signin`, { method: 'POST', body: '{"op":"start"}' })).status, 403)
  assert.deepEqual(errors, [])
  console.log('ok  a wrong code says so, the right one signs in, and the code is not kept')
} catch (e) { await page.screenshot({ path: '/tmp/failed-cloud.png' }).catch(() => {}); throw e } finally { await cleanUp(home, [server], browser) }
