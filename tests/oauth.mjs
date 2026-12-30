// Signing in to a connector through the browser. The MCP server, its authorization server and the
// model are stand-ins on this computer. The stand-in is strict: a refresh token works once, and using
// one again ends the whole sign-in, as real servers do.
//   node tests/oauth.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/connectors, cli/oauth, landing/public/oauth/, studio/pages
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createServer, request } from 'node:http'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-oauth-'))
// Every argument that curl gets is written down, to see that no secret is among them.
const bin = join(home, 'bin'), curlArgs = join(home, 'curl-args')
mkdirSync(bin)
writeFileSync(join(bin, 'curl'), `#!/bin/sh\necho "$@" >> '${curlArgs}'\nexec '${execFileSync('sh', ['-c', 'command -v curl'], { encoding: 'utf8' }).trim()}' "$@"\n`, { mode: 0o755 })

const secrets = new Set()
const secret = name => { const s = `${name}-${randomBytes(12).toString('hex')}`; secrets.add(s); return s }
const reads = async req => { let raw = ''; for await (const c of req) raw += c; return raw }

// The authorization server.
const clients = new Map(), codes = new Map(), access = new Map(), refreshes = new Map(), asked = []
// The document as the website has it, once somebody has published it. No request leaves this computer.
const DOCUMENT = 'https://lovablood.dev/oauth/client.json', document = JSON.parse(readFileSync(join(root, 'landing/public/oauth/client.json'), 'utf8'))
let published = false, anyPort = true
// What a strict server does with an address that the browser brings: the same text, or another port at 127.0.0.1.
const known = (c, back) => c.redirect_uris.includes(back) || (anyPort && c.redirect_uris.includes(back.replace(/^(http:\/\/127\.0\.0\.1):\d+\//, '$1/')))
let span = 3600, revoked = false, reused = 0, how = 'none', slow = 0, redirected = 0
const signin = createServer(async (req, res) => {
  const url = new URL(req.url, sign), raw = await reads(req)
  const json = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  // Real metadata, with one thing wrong for each tenant that the test makes up.
  const about = (issuer, more = {}) => ({ issuer, authorization_endpoint: `${sign}/authorize?tenant=1`, token_endpoint: `${sign}/token`, registration_endpoint: `${sign}/register`, code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: [how], scopes_supported: ['notes', 'offline_access'], authorization_response_iss_parameter_supported: true, ...more })
  if (url.pathname === '/t1/.well-known/openid-configuration') return json(200, about(`${sign}/t1`))
  if (url.pathname === '/.well-known/oauth-authorization-server/other') return json(200, about('https://honest.example'))
  if (url.pathname === '/.well-known/oauth-authorization-server/nopkce') return json(200, about(`${sign}/nopkce`, { code_challenge_methods_supported: undefined }))
  if (url.pathname === '/.well-known/oauth-authorization-server/clear') return json(200, about(`${sign}/clear`, { token_endpoint: 'http://tokens.example/token' }))
  if (url.pathname === '/.well-known/oauth-authorization-server/closed') return json(200, about(`${sign}/closed`, { registration_endpoint: undefined }))
  // Good ones: `both` reads the document and lets apps register, `reads` only reads it, `hand` wants an app that it knows.
  for (const [name, more] of Object.entries({ both: { client_id_metadata_document_supported: true }, reads: { client_id_metadata_document_supported: true, registration_endpoint: undefined }, hand: { registration_endpoint: undefined, token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'] } })) {
    if (url.pathname === `/.well-known/oauth-authorization-server/${name}`) return json(200, about(`${sign}/${name}`, { authorization_endpoint: `${sign}/authorize?tenant=${name}`, ...more }))
  }
  if (url.pathname === '/.well-known/oauth-authorization-server/moved') { redirected++; res.writeHead(302, { location: `${sign}/t1/.well-known/openid-configuration` }).end(); return }
  if (url.pathname === '/register') {
    const m = JSON.parse(raw), id = 'client-' + clients.size
    assert.equal(m.application_type, 'native')
    assert.equal(m.token_endpoint_auth_method, how)
    const c = { client_id: id, redirect_uris: m.redirect_uris, token_endpoint_auth_method: how, ...(how === 'none' ? {} : { client_secret: secret('client/+secret') }) }
    clients.set(id, c)
    return json(201, c)
  }
  if (url.pathname === '/authorize') {
    const q = Object.fromEntries(url.searchParams), read = q.client_id === DOCUMENT && ['both', 'reads'].includes(q.tenant)
    asked.push(q)
    // Without the document there is no app, and nobody is sent back to an address that isn't known.
    if (read && (!published || document.client_id !== q.client_id || !known(document, q.redirect_uri))) return res.writeHead(400, { 'content-type': 'text/html' }).end('<h1>Stand-in: unknown app</h1>')
    const c = read ? document : clients.get(q.client_id)
    if (read) clients.set(DOCUMENT, { redirect_uris: [q.redirect_uri], token_endpoint_auth_method: 'none' })
    if (!c || !(read || c.redirect_uris.includes(q.redirect_uri)) || q.response_type !== 'code' || q.code_challenge_method !== 'S256' || q.code_challenge?.length !== 43 || q.resource !== tools || !['1', 'both', 'reads', 'hand'].includes(q.tenant)) return json(400, { error: 'invalid_request' })
    const code = secret('code')
    codes.set(code, q)
    const back = more => `${q.redirect_uri}?${new URLSearchParams({ state: q.state, iss: `${sign}/${q.tenant === '1' ? 't1' : q.tenant}`, ...more })}`
    res.writeHead(200, { 'content-type': 'text/html' }).end(`<h1>Stand-in sign-in</h1><a href="${back({ code }).replaceAll('&', '&amp;')}">Allow</a> <a href="${back({ error: 'access_denied', error_description: secret('words') }).replaceAll('&', '&amp;')}">Refuse</a>`)
    return
  }
  if (url.pathname === '/token') {
    const f = Object.fromEntries(new URLSearchParams(raw))
    let id = f.client_id, given = f.client_secret
    if (req.headers.authorization) {
      assert.equal(given, undefined);
      [id, given] = Buffer.from(req.headers.authorization.slice(6), 'base64').toString().split(':').map(decodeURIComponent)
    }
    const c = clients.get(id)
    if (how === 'client_secret_basic' && id.startsWith('client-')) assert.ok(req.headers.authorization)
    if (!c || c.client_secret !== given) return json(401, { error: 'invalid_client' })
    if (f.resource !== tools) return json(400, { error: 'invalid_target' })
    let family
    if (f.grant_type === 'authorization_code') {
      const q = codes.get(f.code)
      codes.delete(f.code)
      secrets.add(f.code_verifier)
      if (!q || q.client_id !== id || q.redirect_uri !== f.redirect_uri || createHash('sha256').update(f.code_verifier).digest('base64url') !== q.code_challenge) return json(400, { error: 'invalid_grant' })
      family = { dead: false }
    } else {
      const r = refreshes.get(f.refresh_token)
      if (r?.used) { reused++; r.family.dead = true }
      if (!r || r.used || r.family.dead || revoked) return json(400, { error: 'invalid_grant', error_description: f.refresh_token })
      r.used = true
      family = r.family
      await new Promise(done => setTimeout(done, slow))
    }
    const token = secret('access'), refresh = secret('refresh')
    access.set(token, { until: Date.now() + span * 1000, family })
    refreshes.set(refresh, { used: false, family })
    return json(200, { access_token: token, token_type: 'bearer', expires_in: span, refresh_token: refresh })
  }
  json(404, {})
})
await new Promise(r => signin.listen(0, '127.0.0.1', r))
const sign = `http://127.0.0.1:${signin.address().port}`

// The MCP server. Each path below /bad describes its sign-in in a wrong way.
const TOOLS = [
  { name: 'search', description: 'Searches the notes', inputSchema: { type: 'object', properties: { q: { type: 'string' } } }, annotations: { readOnlyHint: true } },
  { name: 'erase', description: 'Erases a note', inputSchema: { type: 'object', properties: {} } },
]
const wrong = {
  '/bad/far': { resource_metadata: 'http://metadata.example/' },
  '/bad/resource': { about: { resource: 'https://honest.example/mcp' } },
  '/bad/issuer': { about: { authorization_servers: [`${sign}/other`] } },
  '/bad/pkce': { about: { authorization_servers: [`${sign}/nopkce`] } },
  '/bad/clear': { about: { authorization_servers: [`${sign}/clear`] } },
  '/bad/closed': { about: { authorization_servers: [`${sign}/closed`] } },
  '/both': { about: { authorization_servers: [`${sign}/both`] } },
  '/reads': { about: { authorization_servers: [`${sign}/reads`] } },
  '/hand': { about: { authorization_servers: [`${sign}/hand`] } },
  '/bad/moved': { about: { authorization_servers: [`${sign}/moved`] } },
}
const calls = []
let refuseAll = false
const mcp = createServer(async (req, res) => {
  const raw = await reads(req), WELL = '/.well-known/oauth-protected-resource'
  const json = (status, body, headers = {}) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body))
  if (req.url.startsWith(WELL)) {
    const path = req.url.slice(WELL.length)
    // The good server has its metadata at the root only, which is the last place to look.
    if (path !== '' && !wrong[path]) return json(404, {})
    return json(200, { resource: tools, authorization_servers: [`${sign}/t1`], scopes_supported: ['notes'], ...wrong[path]?.about })
  }
  const m = JSON.parse(raw), token = (req.headers.authorization ?? '').replace('Bearer ', ''), t = access.get(token)
  if (!t || t.until < Date.now() || t.family.dead || refuseAll) {
    const far = wrong[req.url]?.resource_metadata
    return json(401, { error: 'no' }, { 'www-authenticate': `Bearer error="invalid_token"${far ? `, resource_metadata="${far}"` : ''}` })
  }
  calls.push({ method: m.method, token })
  if (req.headers['mcp-method'] !== m.method) return json(400, {})
  // It repeats the token, as a careless server might.
  json(200, { jsonrpc: '2.0', id: m.id, result: m.method === 'tools/list' ? { tools: TOOLS } : { content: [{ type: 'text', text: `Found: ${m.params.arguments.q}. You sent ${token}` }] } })
})
await new Promise(r => mcp.listen(0, '127.0.0.1', r))
const tools = `http://127.0.0.1:${mcp.address().port}`

const model = await fakeModel([])
const port = await freePort(), at = `http://localhost:${port}`
let printed = ''
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, LOVABLOOD_LOCAL_URL: model.url }, stdio: ['ignore', 'pipe', 'pipe'] })
for (const out of [server.stdout, server.stderr]) out.on('data', d => { printed += d })
const post = (path, body, from = at) => fetch(from + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
const until = async (what, test) => { for (let i = 0; i < 300; i++) { if (await test()) return; await new Promise(r => setTimeout(r, 100)) } assert.fail('waited too long: ' + what) }
const kept = () => JSON.parse(readFileSync(join(home, 'lovablood/connectors.json'), 'utf8'))
const notes = () => kept().find(c => c.name === 'Notes')
// As if the time that the server gave had passed, on both sides.
const expire = () => { const list = kept(); for (const c of list) if (c.grant.until) c.grant.until = 1; for (const t of access.values()) t.until = 0; writeFileSync(join(home, 'lovablood/connectors.json'), JSON.stringify(list)) }
const come = (query, host = `localhost:${port}`) => new Promise((done, bad) => request({ host: '127.0.0.1', port, path: '/connectors/back?' + new URLSearchParams(query), headers: { host } }, res => { res.resume(); res.on('end', () => done({ status: res.statusCode, to: res.headers.location })) }).on('error', bad).end())
const chat = async () => (await (await post('/api/projects', { mode: 'chat', text: 'What colors do my notes say?', provider: 'local', model: 'scripted' })).text())
const answered = id => until('the answer', async () => !(await (await fetch(`${at}/api/p/${id}`)).json()).running)
const search = { tool: 'notes__search', input: { q: 'colors' } }
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(15000)
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
const row = page.locator('[data-key=connected] li')
try {
  await until('the server', () => fetch(at + '/api/home').then(() => true, () => false))
  for (const [path, says] of Object.entries({ far: /isn't safe/, resource: /another server/, issuer: /can't be found/, moved: /can't be found/, pkce: /PKCE/, clear: /isn't safe/, closed: /knows already/ })) {
    const r = await post('/api/connectors', { op: 'add', url: `${tools}/bad/${path}` })
    assert.equal(r.status, 409, path)
    assert.match(await r.text(), says)
  }
  assert.equal(redirected, 1)
  assert.equal(clients.size, 0, 'it registered with a server that it should not trust')
  assert.deepEqual(await (await post('/api/connectors', { op: 'list' })).json(), [])
  console.log('ok  a sign-in that is described in an unsafe way never begins')

  await page.goto(at)
  await press('Connectors')
  await page.getByLabel('https://example.com/mcp').fill(tools + '/mcp')
  await page.getByLabel('What to call it').fill('Notes')
  await page.locator('.row-form').getByRole('button', { name: 'Connect' }).click()
  await page.getByText('Stand-in sign-in').waitFor()
  const q = asked.at(-1)
  assert.equal(q.redirect_uri, `${at}/connectors/back`)
  assert.equal(q.scope, 'notes offline_access')
  // Others can call the address too, but only the right state means anything, and only once.
  assert.equal((await come({ code: 'x', state: 'f'.repeat(64) })).status, 400)
  assert.equal((await come({ code: 'x', state: '' })).status, 400)
  assert.equal((await come({ code: 'x' })).status, 400)
  assert.equal((await come({ code: 'x', state: q.state }, 'evil.example')).status, 403)
  assert.equal(notes().pending.state, q.state, 'a wrong answer ended the sign-in')
  assert.equal(access.size, 0)
  await page.getByRole('link', { name: 'Allow' }).click()
  await row.getByText('1 of 2 tools in use', { exact: false }).waitFor()
  assert.equal(page.url(), at + '/')
  assert.equal((await come({ code: [...secrets][0], state: q.state, iss: `${sign}/t1` })).status, 400, 'a state worked twice')
  assert.equal(statSync(join(home, 'lovablood/connectors.json')).mode & 0o777, 0o600)
  await shot('connector-signed-in')
  console.log('ok  adding a connector opens its sign-in, a wrong state changes nothing, and the tools are there after it')

  expire(); slow = 1500
  model.script.push(search, search, { text: 'Red.' }, { text: 'Red.' })
  const before = refreshes.size, both = await Promise.all([chat(), chat()])
  await Promise.all(both.map(answered))
  assert.equal(calls.filter(c => c.method === 'tools/call').length, 2)
  assert.equal(refreshes.size, before + 1, 'two processes renewed the sign-in at once')
  assert.equal(reused, 0)
  slow = 0
  // The server can also stop taking a token before its time.
  access.get(notes().token).until = 0
  model.script.push(search, { text: 'Red.' })
  await answered(await chat())
  assert.equal(calls.filter(c => c.method === 'tools/call').length, 3)
  assert.equal(refreshes.size, before + 2)
  console.log('ok  an expired token is renewed once, also when two workers need it at the same moment')

  expire(); revoked = true
  model.script.push(search, { text: 'I could not look.' })
  await answered(await chat())
  assert.ok(JSON.stringify(model.seen.at(-1).body).includes('The sign-in to Notes has ended'))
  assert.equal(notes().token + notes().grant.refresh, '')
  await page.goto(at)
  await press('Connectors')
  await row.getByText('The sign-in has ended', { exact: false }).waitFor()
  await shot('connector-ended')
  revoked = false; how = 'client_secret_basic'
  await press('Sign in again')
  await page.getByRole('link', { name: 'Refuse' }).click()
  await row.getByText('The sign-in was refused or cancelled.').waitFor()
  await press('Sign in again')
  await page.getByText('Stand-in sign-in').waitFor()
  // An answer that names another server isn't used, and its code goes nowhere.
  const n = access.size
  assert.equal((await come({ code: 'x', state: asked.at(-1).state, iss: 'https://evil.example' })).status, 303)
  assert.equal(access.size, n)
  await page.goto(at)
  await press('Connectors')
  await row.getByText('came from another server', { exact: false }).waitFor()
  await press('Sign in again')
  await page.getByRole('link', { name: 'Allow' }).click()
  await row.getByText('1 of 2 tools in use', { exact: false }).waitFor()
  assert.equal(await page.getByText('Sign in again').count(), 0)
  expire()
  model.script.push(search, { text: 'Red.' })
  await answered(await chat())
  assert.equal(calls.filter(c => c.method === 'tools/call').length, 4, 'a client with a secret could not renew')
  console.log('ok  a sign-in that ended for good says so, and signing in again brings the tools back')

  // Someone who opened Lovablood at 127.0.0.1 comes back there.
  how = 'client_secret_post'
  const other = `http://127.0.0.1:${port}`
  const [, second] = await (await post('/api/connectors', { op: 'add', name: 'Second', url: tools + '/mcp2' }, other)).json()
  assert.equal(new URL(second.page).searchParams.get('redirect_uri'), `${other}/connectors/back`)
  assert.equal(second.signin, 'first')
  // One that was never finished is replaced by the next try, and doesn't pile up.
  assert.equal((await (await post('/api/connectors', { op: 'add', name: 'Second', url: tools + '/mcp2' }, other)).json()).length, 2)
  assert.equal((await come({ code: 'x', state: new URL(second.page).searchParams.get('state') })).status, 400)
  console.log('ok  the way back is the address that the person uses')

  how = 'none'
  const form = page.locator('.row-form'), connector = name => row.filter({ hasText: name })
  const fill = async (path, name) => { await page.goto(at); await press('Connectors'); await page.getByLabel('https://example.com/mcp').fill(tools + path); await page.getByLabel('What to call it').fill(name) }
  const connect = () => form.getByRole('button', { name: 'Connect' }).click()
  const inUse = name => connector(name).getByText('1 of 2 tools in use', { exact: false }).waitFor()
  const by = name => kept().find(c => c.name === name)
  const registered = clients.size

  // Published, the document is all it takes. The way back is 127.0.0.1, where a server has to allow any port.
  published = true
  await fill('/both', 'Both'); await connect()
  await page.getByRole('link', { name: 'Allow' }).click()
  await inUse('Both')
  assert.equal(page.url(), at + '/', 'the person ended up at another name for this computer')
  assert.equal(asked.at(-1).client_id, DOCUMENT)
  assert.equal(asked.at(-1).redirect_uri, `http://127.0.0.1:${port}/connectors/back`)
  assert.equal(clients.size, registered + 1, 'it registered where the document was enough')
  expire()
  model.script.push({ tool: 'both__search', input: { q: 'colors' } }, { text: 'Red.' })
  await answered(await chat())
  assert.equal(calls.filter(c => c.method === 'tools/call').length, 5, 'the document could not renew')
  console.log('ok  a server that reads the document gets it, and nothing is registered there')

  // Not published yet: the server shows its own error page, and the next try registers.
  published = false
  await fill('/both', 'Unread'); await connect()
  await page.getByText('unknown app').waitFor()
  await page.goto(at); await press('Connectors')
  await connector('Unread').getByText('registers itself there instead', { exact: false }).waitFor()
  await shot('connector-document-unread')
  await connector('Unread').getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('link', { name: 'Allow' }).click()
  await inUse('Unread')
  assert.match(asked.at(-1).client_id, /^client-/)
  assert.equal(by('Unread').pending.way, '')
  // One that only reads it, and wants the exact address, leaves the person's own app.
  published = true; anyPort = false
  await fill('/reads', 'Reads'); await connect()
  await page.getByText('unknown app').waitFor()
  await page.goto(at); await press('Connectors')
  await connector('Reads').getByText("take only Lovablood's usual port, 4600", { exact: false }).waitFor()
  assert.ok(known(document, 'http://127.0.0.1:4600/connectors/back'), 'the usual port is not in the document')
  console.log('ok  a server that can\'t read the document, or wants another port, leaves the person with something to do')

  // A client ID that the person entered goes before everything else.
  const before2 = clients.size, hush = secret('own/+ secret'), _ = secrets.add(hush.split('-')[1]), back = `${at}/connectors/back`
  clients.set('my app', { client_id: 'my app', client_secret: hush, redirect_uris: [back] })
  clients.set('open-app', { client_id: 'open-app', redirect_uris: [back] })
  await fill('/hand', 'Hand'); await connect()
  await page.getByText(`with the redirect address ${back}`, { exact: false }).waitFor()
  await press('I have a client ID')
  await form.getByText(back, { exact: true }).waitFor()
  await page.getByLabel("The app's client ID").fill('my app')
  await page.getByLabel("The app's client secret").fill('wrong')
  await shot('connector-client-id')
  await connect()
  await page.getByRole('link', { name: 'Allow' }).click()
  await connector('Hand').getByText('Check the client ID and the secret', { exact: false }).waitFor()
  await connector('Hand').getByRole('button', { name: 'Remove' }).click()
  await connector('Hand').waitFor({ state: 'detached' })
  await fill('/hand', 'Hand')
  await press('I have a client ID')
  await page.getByLabel("The app's client ID").fill(' my app ')
  await page.getByLabel("The app's client secret").fill(hush)
  await connect()
  await page.getByRole('link', { name: 'Allow' }).click()
  await inUse('Hand')
  assert.equal(by('Hand').app.issuer, `${sign}/hand`)
  expire()
  model.script.push({ tool: 'hand__search', input: { q: 'colors' } }, { text: 'Red.' })
  await answered(await chat())
  assert.equal(calls.filter(c => c.method === 'tools/call').length, 6, 'the entered app could not renew')
  const [own] = (await (await post('/api/connectors', { op: 'add', name: 'Open', url: tools + '/both', client: 'open-app' })).json()).slice(-1)
  assert.equal(new URL(own.page).searchParams.get('client_id'), 'open-app')
  assert.equal(clients.size, before2 + 2)
  // The app belongs to one authorization server. When the connector names another, it stays here.
  wrong['/both'].about.authorization_servers = [`${sign}/reads`]
  const moved = await post('/api/connectors', { op: 'signin', id: own.id })
  assert.equal(moved.status, 409)
  assert.match(await moved.text(), /another sign-in now/)
  for (const bad of [{ secret: hush }, { client: 'a', token: 'b' }, { client: 'a\nb' }]) assert.equal((await post('/api/connectors', { op: 'add', url: tools + '/hand', ...bad })).status, 400)
  console.log('ok  an app that the person registered signs in with its client ID, and only where it belongs')

  const shown = await (await post('/api/connectors', { op: 'list' })).text()
  const records = execFileSync('sh', ['-c', 'cat "$0"/*/.lovablood/*.json*', join(home, 'projects')], { encoding: 'utf8', maxBuffer: 1 << 26 })
  const places = { 'the screen': shown + await page.content(), 'the model': JSON.stringify(model.seen.map(s => s.body)), 'a project': records, "curl's arguments": readFileSync(curlArgs, 'utf8'), 'the log': printed }
  assert.ok(places['the model'].includes('You sent [token]') && places["curl's arguments"].includes('/token') && records.includes('Asked Notes'))
  for (const [name, text] of Object.entries(places)) for (const s of secrets) assert.ok(!text.includes(s), `${s} reached ${name}`)
  console.log('ok  no code or token reaches the screen, the model, a project, an argument or the log')
} catch (e) { if (shots) await page.screenshot({ path: join(shots, 'oauth-failed.png') }).catch(() => {}); console.error(printed); throw e } finally {
  await cleanUp(home, [server], browser, mcp, signin, model)
}
