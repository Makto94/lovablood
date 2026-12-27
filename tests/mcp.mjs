// An agent outside Lovablood uses all of it over MCP: it builds an app, fails and repairs, and asks
// for steps that only the person can start. gcloud and the published app are stand-ins.
//   node tests/mcp.mjs [FOLDER FOR SCREENSHOTS]
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-mcp-'))
const bin = join(home, 'bin'), calls = join(home, 'calls'), sent = join(home, 'sent')
mkdirSync(bin); writeFileSync(calls, ''); writeFileSync(sent, '')
const put = (name, text) => { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755) }
put('gcloud', `#!/bin/sh
echo "$*" >> ${calls}
case "$*" in
  "config list"*) echo '{"core":{"account":"someone@example.com","project":"my-shop-1"}}' ;;
  "run deploy"*) echo "https://club.example.run.app" ;;
esac
`)
// Only the published app's address is played; everything else is the real curl. Requests that may
// hold a secret come in on standard input.
const curl = execFileSync('which', ['curl'], { encoding: 'utf8' }).trim()
put('curl', `#!/bin/sh
case "$*" in *club.example.run.app*) echo '<meta name="generator" content="lovablood">'; exit ;; *"-K -") ;; *) exec ${curl} "$@" ;; esac
config=$(cat)
case "$config" in *club.example.run.app/_manage*) ;; *) printf '%s\n' "$config" | ${curl} "$@"; exit ;; esac
cat "$(printf '%s\n' "$config" | sed -n 's/^data-binary = "@\\(.*\\)"$/\\1/p')" >> ${sent}
while [ $# -gt 0 ]; do [ "$1" = -o ] && echo '[]' > "$2"; shift; done
printf '200 application/json'
`)
const model = await fakeModel([{ text: 'It is a club page.' }])
const port = await freePort(), at = `http://localhost:${port}`
const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOVABLOOD_PORT: String(port), LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url }
const sleep = ms => new Promise(r => setTimeout(r, ms))

function connect(name) {
  const p = spawn(join(root, 'dist/lovablood'), ['mcp'], { env, stdio: ['pipe', 'pipe', 'inherit'] })
  const waiting = new Map()
  let rest = '', n = 0
  p.stdout.on('data', d => {
    rest += d
    const lines = rest.split('\n'); rest = lines.pop()
    // Anything on standard output that isn't the protocol would break a client.
    for (const l of lines) { const m = JSON.parse(l); waiting.get(m.id)?.(m); waiting.delete(m.id) }
  })
  const meta = version => ({ 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientInfo': { name, version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} })
  const ask = (method, params = {}, version = '2026-07-28') => new Promise(ok => {
    waiting.set(++n, ok)
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params: version ? { ...params, _meta: meta(version) } : params }) + '\n')
  })
  const use = async (tool, args = {}) => {
    const r = (await ask('tools/call', { name: tool, arguments: args })).result
    return { ok: !r.isError, text: r.content[0].text }
  }
  return { p, ask, use }
}
const agent = connect('claude-code')
const status = async app => JSON.parse((await agent.use('app_status', { app })).text)
const answer = async (app, id, text) => fetch(`${at}/api/p/${app}/answer`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ id, question: 'a made-up question', text }) })
const questions = async app => (await (await fetch(`${at}/api/p/${app}`)).json()).events.filter(e => e.kind === 'ask').map(e => JSON.parse(e.text))
const club = readFileSync(join(root, 'tests/club.blood'), 'utf8')
const gcloud = () => readFileSync(calls, 'utf8').split('\n').filter(c => c && !c.startsWith('config list'))
let browser

try {
  let r = await agent.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1' } }, '')
  assert.equal(r.result.protocolVersion, '2025-06-18')
  assert.match(r.result.instructions, /change_app/)
  r = await agent.ask('server/discover')
  assert.deepEqual([r.result.resultType, r.result.supportedVersions], ['complete', ['2026-07-28', '2025-11-25']])
  assert.equal((await agent.ask('tools/list', {}, '1900-01-01')).error.code, -32022)
  assert.equal((await agent.ask('tools/call', { name: 'rm' })).error.code, -32602)
  const tools = (await agent.ask('tools/list')).result.tools
  const listed = [...readFileSync(join(root, 'docs/agents.md'), 'utf8').matchAll(/^\| `(\w+)` \|/gm)].map(m => m[1])
  assert.deepEqual(listed, tools.map(t => t.name), 'docs/agents.md lists other tools')
  console.log('ok  both forms of the protocol, and the documented tools')

  assert.match((await agent.use('blood_guide')).text, /What an app is[\s\S]*Blood language reference/)
  assert.ok((await agent.use('blood_guide', { topic: 'testing' })).ok)
  for (const [topic, holds] of [['mistakes', /mut v => /], ['functions', /cmds\.insert\(/], ['examples', /tip-splitter/], ['studio', /Allow it once/], ['by-example', /test "sorting"/], ['notes', /app\/app_tests\.blood[\s\S]*app\/style\.css/]]) {
    const page = await agent.use('blood_guide', { topic })
    assert.ok(page.ok && holds.test(page.text), topic)
  }
  for (const topic of ['--help', '../guide', 'no-such-page', 'examples/notes']) assert.ok(!(await agent.use('blood_guide', { topic })).ok, topic)
  r = await agent.use('create_app', { name: 'Club' })
  assert.match(r.text, /"club"[\s\S]*app\/app\.blood/)
  assert.match((await agent.use('blood_lookup', { app: 'club', query: 'vein.View.button' })).text, /fn View\.button/)
  const starter = readFileSync(join(home, 'projects/club/app/app.blood'), 'utf8')
  const files = ['app.blood', 'app_tests.blood', 'style.css'].map(f => ({ path: 'app/' + f, content: f === 'app.blood' ? club.replace('m.draft = ""', 'm.missing = ""') : f === 'style.css' ? 'body { font: 16px system-ui }' : 'namespace app\n\ntest "it has a name" { assert TITLE == "Club" }\n' }))
  r = await agent.use('change_app', { app: 'club', summary: 'A page for a club', files })
  assert.ok(!r.ok && /missing/.test(r.text), r.text)
  let s = await status('club')
  assert.deepEqual([s.versions.length, s.unfinished_change, s.working], [1, true, false])
  assert.equal(readFileSync(join(home, 'projects/club/app/app.blood'), 'utf8'), starter, 'a change that failed stayed in the app')
  assert.match((await agent.use('read_app', { app: 'club', path: 'app/app.blood' })).text, /m\.missing/)
  r = await agent.use('change_app', { app: 'club', summary: 'A page for a club', files: [{ path: 'app/app.blood', old: 'm.missing = ""', new: 'm.draft = ""' }] })
  assert.ok(r.ok, r.text)
  const preview = r.text.match(/Preview: (\S+)/)[1]
  assert.match(await (await fetch(preview)).text(), /host\.js/)
  s = await status('club')
  assert.deepEqual([s.versions.length, s.unfinished_change, s.versions[0].title], [2, false, 'A page for a club'])
  assert.match(execFileSync('git', ['-C', join(home, 'projects/club'), 'log', '-1', '--format=%B'], { encoding: 'utf8' }), /Model: Claude Code, over MCP/)
  console.log('ok  an app from two calls: the first failed and changed nothing, the second sent only the fix')

  for (const path of ['../x.blood', 'web/web.blood', 'app/package.blood']) assert.ok(!(await agent.use('change_app', { app: 'club', summary: 'x', files: [{ path, content: 'x' }] })).ok)
  for (const path of ['../../config', '.lovablood/info.json', '.git/config']) assert.ok(!(await agent.use('read_app', { app: 'club', path })).ok)
  for (const app of ['../club', '', 'none']) assert.ok(!(await agent.use('read_app', { app })).ok)
  await agent.use('change_app', { app: 'club', summary: 'Broken', files: [{ path: 'app/app.blood', content: 'namespace app' }] })
  assert.ok((await agent.use('restore_version', { app: 'club', version: s.versions[1].sha })).ok)
  r = await agent.use('change_app', { app: 'club', summary: 'x', files: [{ path: 'app/style.css', content: 'p {}' }] })
  assert.match(r.text, /dropped/)
  assert.ok((await agent.use('restore_version', { app: 'club', version: s.versions[0].sha })).ok)
  assert.equal((await status('club')).versions.length, 4)
  console.log('ok  paths stay inside the app, versions can be restored, and an old draft never lands on a newer app')

  r = await agent.use('ask_lovablood', { app: 'club', text: 'What is it?', mode: 'chat', provider: 'local', model: 'scripted' })
  assert.ok(JSON.parse(r.text).last.some(e => e.text === 'It is a club page.'), r.text)
  assert.ok((await agent.use('app_data', { app: 'club', op: 'insert', table: 'posts', row: { text: 'Hello' } })).ok)
  assert.equal(JSON.parse((await agent.use('app_data', { app: 'club', op: 'rows', table: 'posts' })).text)[0].text, 'Hello')
  r = await agent.use('app_data', { app: 'club', where: 'secrets' })
  assert.deepEqual(JSON.parse(r.text).map(x => [x.name, x.is_set]), [['WEATHER_KEY', false]])
  assert.match((await agent.use('export_app', { app: 'club' })).text, /export/)
  assert.ok(existsSync(join(home, 'projects/club/.lovablood/export.tar.gz')))
  console.log("ok  Lovablood's own AI, preview data, names of secrets, and export")

  // Publishing: the person decides, in the studio.
  r = await agent.use('publish_app', { app: 'club' })
  assert.match(r.text, /waits for the person/)
  await agent.use('publish_app', { app: 'club' })
  assert.equal((await questions('club')).length, 1, 'the same step was asked for twice')
  assert.equal((await status('club')).waiting_for_the_person.length, 1)
  assert.deepEqual(gcloud(), [], 'something was sent before the person allowed it')
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
  page.setDefaultTimeout(20000)
  await page.goto(at)
  await page.getByText('Club', { exact: true }).first().click()
  await page.getByRole('heading', { name: /Claude Code wants to publish this app to your Google Cloud project my-shop-1/ }).waitFor()
  if (shots) await page.screenshot({ path: join(shots, 'approval.png') })
  assert.equal(await page.getByText("Lovablood's pick").count() + await page.getByPlaceholder("Write your own...").count(), 0)
  // Submitting without choosing must not publish.
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
  await page.locator('.answer', { hasText: "Don't allow it" }).waitFor()
  await sleep(500)
  assert.deepEqual(gcloud(), [])
  await agent.use('publish_app', { app: 'club' })
  await page.locator('.option', { hasText: 'Allow it once' }).click()
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
  for (let i = 0; i < 100 && !(s = await status('club')).live; i++) await sleep(200)
  assert.equal(s.live, 'https://club.example.run.app')
  assert.ok(s.live_is_latest && s.waiting_for_the_person.length === 0)
  const before = gcloud().length
  const old = (await questions('club')).at(-1).id
  await answer('club', old, 'Allow it once'); await answer('club', 'step-guess', 'Allow it once')
  await sleep(500)
  assert.equal(gcloud().length, before, 'an answer worked twice')
  console.log('ok  publishing waits for the person, "no" is the default, and one yes works once')

  r = await agent.use('app_data', { app: 'club', where: 'live', op: 'rows', table: 'posts' })
  assert.ok(r.ok, r.text)
  writeFileSync(sent, '')
  r = await agent.use('app_data', { app: 'club', where: 'live', op: 'delete', table: 'posts', id: 'abc' })
  assert.match(r.text, /waits for the person/)
  assert.ok(!(await agent.use('app_data', { app: 'club', where: 'live', op: 'new-password', id: 'abc' })).ok)
  assert.equal(readFileSync(sent, 'utf8'), '')
  assert.equal((await answer('club', (await questions('club')).at(-1).id, 'Allow it once')).status, 200)
  s = await status('club')
  assert.match(readFileSync(sent, 'utf8'), /"op":"delete"/)
  assert.ok(s.last.some(e => /data was changed/.test(e.text)), JSON.stringify(s.last))
  const plan = { op: 'add', app: 'club', text: 'Tidy up', every: 'day', provider: 'local', model: 'scripted' }
  assert.match((await agent.use('automations', plan)).text, /waits for the person/)
  assert.equal((await agent.use('automations', { op: 'list' })).text, '[]')
  await answer('club', (await questions('club')).at(-1).id, 'Allow it once')
  const planned = JSON.parse((await agent.use('automations', { op: 'list' })).text)
  assert.deepEqual([planned.length, planned[0].text], [1, 'Tidy up'])
  assert.equal((await agent.use('automations', { op: 'remove', id: planned[0].id })).text, '[]')
  const monday = { ...plan, every: 'week', at: '09:00', day: 'monday' }
  assert.match((await agent.use('automations', monday)).text, /time zone/)
  assert.ok((await agent.use('automations', { ...monday, zone: 'America/New_York' })).ok)
  const asked = (await questions('club')).at(-1)
  assert.ok(asked.question.includes('every Monday at 9:00 AM (America/New York)'), asked.question)
  await answer('club', asked.id, 'Allow it once')
  const [weekly] = JSON.parse((await agent.use('automations', { op: 'list' })).text)
  assert.equal(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long' }).format(weekly.next), 'Monday')
  assert.equal((await agent.use('automations', { op: 'remove', id: weekly.id })).text, '[]')
  console.log("ok  a published app's data and schedules wait for the person too")

  agent.p.stdin.end()
  let gone = false
  for (let i = 0; i < 40 && !gone; i++) { await sleep(200); gone = await fetch(at).then(() => false, () => true) }
  assert.ok(gone, 'the studio that the agent opened outlived it')
  console.log('ok  the studio closes with the agent that opened it')
} finally { await cleanUp(home, [agent.p], browser, model) }
