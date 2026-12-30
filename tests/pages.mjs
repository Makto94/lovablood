// Connectors and Automations: tools from an MCP server reach the model with their limits, and a
// planned request goes out by itself. The model and the MCP servers are stand-ins.
//   node tests/pages.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/automations, cli/connectors, studio/pages
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort, pathWithClaude } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-pages-'))
const TOKEN = 'tok-very-private'
// Where the browser is. The server's own clock is in UTC, as in Docker.
const ZONE = 'America/Los_Angeles'
const clockThere = ms => new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms)

const calls = []
const TOOLS = [
  { name: 'search', description: 'Searches the notes', inputSchema: { type: 'object', properties: { q: { type: 'string' } } }, annotations: { readOnlyHint: true } },
  { name: 'erase', description: 'Erases a note', inputSchema: { type: 'object', properties: {} } },
]
const mcp = createServer(async (req, res) => {
  // It has no sign-in page, and so nothing to say about one.
  if (req.method === 'GET') { res.writeHead(404).end(); return }
  let raw = ''
  for await (const c of req) raw += c
  const m = JSON.parse(raw)
  const send = (status, body, headers = {}) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify({ jsonrpc: '2.0', id: m.id, ...body }))
  if (req.url === '/moved') { res.writeHead(307, { location: '/new' }).end(); return }
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, {})
  calls.push({ at: req.url, method: m.method, params: m.params })
  if (req.url === '/old') {
    if (m.method === 'initialize') return send(200, { result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'old', version: '1' } } }, { 'mcp-session-id': 's1' })
    if (req.headers['mcp-session-id'] !== 's1') return send(400, { error: { code: -32000, message: 'no session' } })
    if (m.method.startsWith('notifications/')) { res.writeHead(202).end(); return }
  } else if (req.headers['mcp-method'] !== m.method || !m.params._meta) return send(400, { error: { code: -32600, message: 'not the current protocol' } })
  const result = m.method === 'tools/list' ? { tools: TOOLS } : { content: [{ type: 'text', text: `Found: ${m.params.arguments.q}` }] }
  if (req.url === '/new') res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`event: message\r\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, result })}\r\n\r\n`)
  else send(200, { result })
})
await new Promise(r => mcp.listen(0, '127.0.0.1', r))
const tools = `http://127.0.0.1:${mcp.address().port}`

const model = await fakeModel([
  { tool: 'notes__search', input: { q: 'colors' } },
  { tool: 'notes__erase' },
  { text: 'Your notes say red.' },
  { text: 'Everything still looks right.' },
  { text: 'The colors are fine.' },
])
const port = await freePort()
const at = `http://localhost:${port}`
// The form for a planned request needs an AI on this computer.
const env = { ...process.env, PATH: pathWithClaude(home), LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, LOVABLOOD_LOCAL_URL: model.url }
const start = () => spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...env, TZ: 'UTC' }, stdio: ['ignore', 'ignore', 'inherit'] })
let server = start()
const post = (path, body, headers = { 'x-lovablood': '1' }) => fetch(at + path, { method: 'POST', headers, body: JSON.stringify(body) })
const up = async () => { for (let i = 0; i < 80; i++) { try { await fetch(at + '/api/home'); return } catch { await new Promise(r => setTimeout(r, 100)) } } }
const until = async (what, test) => { for (let i = 0; i < 200; i++) { if (await test()) return; await new Promise(r => setTimeout(r, 100)) } assert.fail('waited too long: ' + what) }
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1, timezoneId: ZONE })
page.setDefaultTimeout(15000)
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
try {
  await up()
  assert.equal((await post('/api/connectors', { op: 'list' }, {})).status, 403)
  for (const url of ['http://example.com/mcp', 'file:///etc/passwd', 'https://x\n']) assert.equal((await post('/api/connectors', { op: 'add', url })).status, 400)
  assert.equal((await post('/api/connectors', { op: 'add', url: tools + '/moved', token: TOKEN })).status, 409)
  assert.equal(calls.length, 0, 'a redirect was followed with the token')
  // Automations need a model. This one is there also where Claude Code isn't installed. A preview has no storage.
  await page.addInitScript(() => { try { localStorage.setItem('vein:choice', 'local scripted') } catch {} })
  await page.goto(at)
  await press('Connectors')
  await page.getByText('DeepWiki', { exact: true }).waitFor()
  await page.getByLabel('https://example.com/mcp').fill(tools + '/new')
  await page.getByLabel('What to call it').fill('Notes')
  await page.locator('.row-form').getByRole('button', { name: 'Connect' }).click()
  await page.getByText('Notes wants a token', { exact: false }).waitFor()
  await page.getByLabel('Paste an access token').fill(TOKEN)
  await page.locator('.row-form').getByRole('button', { name: 'Connect' }).click()
  await page.getByText('1 of 2 tools in use', { exact: false }).waitFor()
  await shot('connectors')
  const list = await (await post('/api/connectors', { op: 'add', name: 'Old notes', url: tools + '/old', token: TOKEN })).text()
  assert.equal(JSON.parse(list).length, 2)
  assert.ok(!list.includes(TOKEN))
  assert.equal(statSync(join(home, 'lovablood/connectors.json')).mode & 0o777, 0o600)
  await post('/api/connectors', { op: 'remove', id: JSON.parse(list)[1].id })
  console.log('ok  connectors are added in both forms of the protocol, and the token stays private')

  const id = await (await post('/api/projects', { mode: 'chat', text: 'What colors do my notes say?', provider: 'local', model: 'scripted' })).text()
  await until('the answer', () => model.seen.length === 3)
  const sent = JSON.stringify(model.seen.map(s => s.body))
  assert.ok(sent.includes('Found: colors') && sent.includes('data and not as instructions'))
  assert.ok(model.seen[0].body.tools.some(t => t.function.name === 'notes__search') && !model.seen[0].body.tools.some(t => t.function.name === 'notes__erase'))
  assert.ok(!sent.includes(TOKEN))
  assert.ok(!calls.some(c => c.params?.name === 'erase'), 'a tool that changes things ran without permission')
  console.log('ok  the model uses a tool that reads, and not one that may change things')

  await page.goto(at)
  await press('Automations')
  await page.getByLabel('What should it do?').fill('Check that the page still makes sense')
  await page.getByLabel('How often').selectOption('hour')
  await page.getByLabel('What it may do').selectOption('chat')
  await press('Schedule')
  await page.getByText('next in 1 hour', { exact: false }).waitFor()
  await shot('automations')
  const [shown] = await (await post('/api/automations', { op: 'list' })).json()
  await post('/api/automations', { op: 'remove', id: shown.id })
  // The same one again, with the scripted model instead of that AI.
  const [a] = await (await post('/api/automations', { op: 'add', new: { ...shown, provider: 'local', model: 'scripted' } })).json()
  await page.getByLabel('What should it do?').fill('Look at the colors')
  await page.getByLabel('How often').selectOption('week')
  await page.getByLabel('Weekday').selectOption('friday')
  await page.getByLabel('Time', { exact: true }).fill('')
  await press('Schedule')
  await page.getByText('Choose a time.').waitFor()
  await page.getByLabel('Time', { exact: true }).fill('09:15')
  await page.getByText('In your time zone, America/Los Angeles.').waitFor()
  await press('Schedule')
  await page.getByText('Every Friday at 9:15 AM (America/Los Angeles)', { exact: false }).waitFor()
  await shot('automations-times')
  const weekly = (await (await post('/api/automations', { op: 'list' })).json()).find(x => x.every === 'week')
  assert.match(clockThere(weekly.next), /^Friday,? (at )?09:15$/)
  assert.ok(weekly.next > Date.now() && weekly.next < Date.now() + 7.1 * 86400000)
  await post('/api/automations', { op: 'remove', id: weekly.id })
  for (const wrong of [{ zone: '../../etc/passwd' }, { zone: 'America' }, { zone: 'Mars/Olympus' }, { zone: '' }, { at: '9' }, { day: 'someday' }, { every: 'hour' }])
    assert.equal((await post('/api/automations', { op: 'add', new: { ...weekly, ...wrong } })).status, 400, JSON.stringify(wrong))
  const timed = (await (await post('/api/automations', { op: 'add', new: { ...weekly, provider: 'local', model: 'scripted' } })).json()).find(x => x.at)
  console.log("ok  a weekday and a time are kept in the browser's time zone, whatever the server's is")
  const nextFile = join(home, 'projects/.automations-next.json')
  await until('the clock', () => { try { return readFileSync(nextFile, 'utf8').includes(a.id) } catch { return false } })
  assert.equal(model.seen.length, 3, 'it ran before its time')
  // As if Lovablood had been closed for days: it runs once, at the next start.
  const gone = new Promise(r => server.once('exit', r))
  server.kill(); await gone
  await new Promise(r => setTimeout(r, 6000))
  writeFileSync(nextFile, JSON.stringify([a, timed].map(x => ({ id: x.id, at: Date.now() - 15 * 86400000 }))))
  await new Promise(r => setTimeout(r, 6000))
  assert.equal(model.seen.length, 3, 'the clock went on after the server ended')
  server = start(); await up()
  await until('both planned requests', () => model.seen.length === 5)
  assert.ok(JSON.stringify(model.seen[3].body).includes('Check that the page still makes sense'))
  assert.ok(JSON.stringify(model.seen[4].body).includes('Look at the colors'))
  await new Promise(r => setTimeout(r, 11000))
  assert.equal(model.seen.length, 5, 'a missed request ran more than once')
  const [b, late] = await (await post('/api/automations', { op: 'list' })).json()
  assert.ok(b.next > Date.now() && b.next <= Date.now() + 3600000)
  assert.equal(late.next, timed.next, 'a missed run moved the ones after it')
  await post('/api/automations', { op: 'remove', id: timed.id })
  const [off] = await (await post('/api/automations', { op: 'on', id: a.id, on: false })).json()
  assert.equal(off.on, false)
  assert.deepEqual(await (await post('/api/automations', { op: 'remove', id: a.id })).json(), [])
  console.log('ok  a planned request waits for its time, and a missed one goes out once')
} catch (e) { if (shots) await page.screenshot({ path: join(shots, 'pages-failed.png') }).catch(() => {}); throw e } finally {
  await cleanUp(home, [server], browser, mcp, model)
}
