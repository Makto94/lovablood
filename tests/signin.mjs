// Signing in to Claude Code from the window, with a stand-in for the `claude` program.
//   node tests/signin.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/claude_code, cli/signin
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort, toolchain } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-signin-'))
const bin = join(home, 'bin')
mkdirSync(bin)
writeFileSync(join(home, 'answer.jsonl'), JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'A coffee wheel is a fine idea.', session_id: 's1', usage: {} }))
writeFileSync(join(home, 'refusal.jsonl'), JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login', session_id: 's0', usage: {} }))
writeFileSync(join(bin, 'claude'), `#!/bin/sh
H='${home}'
[ -n "$ANTHROPIC_API_KEY" ] && echo leaked >> $H/leaks
case "$1 $2" in
  "auth status") if [ -f $H/in ]; then echo '{"loggedIn": true}'; else echo '{"loggedIn": false}'; exit 1; fi ;;
  "auth login") echo "Opening browser to sign in"; echo "If the browser didn't open, visit:"; echo "https://claude.ai/oauth/authorize?state=made-up"
    printf 'Paste code here if prompted > '; read code
    if [ "$code" = "good#code" ]; then touch $H/in; echo "Login successful."; else echo "Couldn't log in: That code wasn't accepted."; exit 1; fi ;;
  *) cat > $H/request; if [ -f $H/in ]; then cat $H/answer.jsonl; else cat $H/refusal.jsonl; exit 1; fi ;;
esac
`, { mode: 0o755 })
const port = await freePort()
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_HOME: join(home, 'projects'), LOVABLOOD_TOOLCHAIN: toolchain, LOVABLOOD_CONTAINER: '1', ANTHROPIC_API_KEY: 'must-not-be-used' }, stdio: ['ignore', 'ignore', 'inherit'] })
const at = `http://localhost:${port}`
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(20000)
const errors = []
page.on('pageerror', e => errors.push(String(e)))
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
const dialog = page.getByRole('dialog')
const code = async text => { await dialog.locator('[data-key=signin-code]').fill(text); await dialog.getByRole('button', { name: 'Sign in', exact: true }).click() }
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
try {
  await new Promise(r => setTimeout(r, 400))
  // A project from before, stopped the way it used to be.
  const id = await (await post('/api/projects', { mode: 'chat', text: "Who's buying coffee?", provider: 'claude-code', model: 'opus' })).text()
  const view = async () => (await fetch(`${at}/api/p/${id}`)).json()
  const done = async () => { for (;;) { const p = await view(); if (!p.running) return p; await new Promise(r => setTimeout(r, 150)) } }
  assert.match((await done()).events.at(-1).text, /isn't signed in here yet/)
  await post(`/api/p/${id}/ask`, { mode: 'chat', text: '/login', provider: 'claude-code', model: 'opus' })
  await done()

  await page.goto(at)
  await page.getByText("Claude Code isn't signed in here yet.").waitFor()
  await shot('signin-home')
  await page.locator('[data-key=draft]').fill('A wheel that picks who pays')
  await press('Build it')
  await dialog.getByText("It can't see the sign-in you already have outside").waitFor()
  const link = dialog.getByRole('link', { name: "Open Claude's sign-in page" })
  await link.waitFor()
  assert.equal(await dialog.locator('[aria-live]', { hasText: 'The link is ready.' }).count(), 1)
  assert.equal(await link.getAttribute('href'), 'https://claude.ai/oauth/authorize?state=made-up')
  await shot('signin')
  await code('bad')
  await dialog.getByText("That code wasn't accepted.").waitFor()
  await dialog.getByText('Or do it in a terminal').click()
  await dialog.getByText('lob claude').waitFor()
  console.log('ok  a request without a sign-in opens the sign-in, and a wrong code says so')

  await press('Not now')
  assert.equal(await page.locator('[data-key=draft]').inputValue(), 'A wheel that picks who pays', 'the request was lost')
  await page.locator('[data-key=draft]').fill('')
  await page.getByRole('button', { name: "Who's buying coffee?" }).first().click()
  await page.locator('.event.signin').getByRole('button', { name: 'Sign in' }).click()
  await link.waitFor()
  await code('good#code')
  await dialog.getByText("You're signed in.").waitFor()
  assert.ok(await page.evaluate(() => !!document.activeElement.closest('[role=dialog]')), 'the window lost the focus with the field for the code')
  await shot('signin-done')
  await press('Send my request again')
  await page.getByText('A coffee wheel is a fine idea.').waitFor()
  const p = await done()
  assert.equal(p.events.filter(e => e.kind === 'user').at(-1).text, "Who's buying coffee?", '"/login" was sent instead of the request')
  assert.match(readFileSync(join(home, 'request'), 'utf8'), /Who's buying coffee\?/)
  console.log('ok  after signing in, one click sends the same request again')

  await page.locator('[data-key=draft]').fill('/login')
  await press('Send')
  await dialog.getByText("You're signed in.").waitFor()
  await press('Done')
  const dir = join(home, 'config/lovablood/signin')
  assert.equal(statSync(dir).mode & 0o077, 0)
  assert.ok(!readdirSync(dir).some(f => f.startsWith('code')), 'the code was kept')
  assert.ok(!existsSync(join(home, 'leaks')), 'an API key reached Claude Code')
  assert.equal((await fetch(`${at}/api/claude`, { method: 'POST', body: '{"op":"start"}' })).status, 403)
  assert.deepEqual(errors, [])
  console.log('ok  the code is not kept, and no key reaches Claude Code')
} catch (e) { await shot('signin-failed').catch(() => {}); throw e } finally {
  await cleanUp(home, [server], browser)
}
