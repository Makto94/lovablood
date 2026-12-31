// landing/server/site.js over the built site: MCP in both forms, /ask, and Markdown for whoever asks for it.
// Run scripts/landing.sh first.
// In the Lab: never, because the website has to be built first, with a film that is not in the source
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { card, site } from '../landing/server/site.js'

const root = new URL('../dist/landing', import.meta.url).pathname
const TYPES = { '.html': 'text/html; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.json': 'application/json' }
const file = async (path) => {
  const p = join(root, path)
  const found = [p, `${p}.html`, join(p, 'index.html')].find((f) => existsSync(f) && statSync(f).isFile())
  return new Response(readFileSync(found ?? join(root, '404.html')), { status: found ? 200 : 404, headers: { 'content-type': TYPES[extname(found ?? '404.html')] ?? 'text/plain' } })
}
const answer = site(file)
const get = (path, headers = {}, more = {}) => answer(new Request(`https://lovablood.dev${path}`, { headers, ...more }))
const type = (r) => r.headers.get('content-type')

// Files, and Markdown for whoever asks.
let r = await get('/', { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' })
assert.match(type(r), /^text\/html/)
assert.match(r.headers.get('vary'), /Accept/)
assert.match(r.headers.get('link'), /rel="api-catalog"/)
for (const [path, headers] of [['/', { accept: 'text/markdown' }], ['/docs/', { accept: 'text/markdown, text/html;q=0.9' }], ['/pricing', { accept: '*/*', 'user-agent': 'Claude-User/1.0' }]]) {
  r = await get(path, headers)
  assert.match(type(r), /^text\/markdown/, path)
  assert.match(r.headers.get('vary'), /Accept/)
  assert.match(await r.text(), /^# /)
}
for (const headers of [{ accept: '*/*' }, { accept: 'text/html', 'user-agent': 'Claude-User/1.0' }, { accept: 'text/html, text/markdown;q=0.5' }, { accept: 'text/html, text/markdown;q=0' }]) assert.match(type(await get('/pricing', headers)), /^text\/html/, JSON.stringify(headers))
assert.equal(await (await get('/install.sh', { accept: 'text/markdown' })).text(), readFileSync(join(root, 'install.sh'), 'utf8'))
r = await get('/nope', { accept: 'text/markdown' })
assert.deepEqual([r.status, type(r)], [404, 'text/markdown; charset=utf-8'])
assert.match(await r.text(), /llms\.txt/)
r = await get('/nope', { accept: 'text/html' })
assert.deepEqual([r.status, type(r)], [404, 'text/html; charset=utf-8'])
r = await get('/api/v1/pages/nope.json')
assert.deepEqual([r.status, (await r.json()).error.code], [404, 'NOT_FOUND'])
assert.ok((await (await get('/openapi.json')).json()).components.schemas.Error)
for (const path of ['/.well-known/ai-catalog.json', '/.well-known/ard.json']) {
  const plain = JSON.parse(readFileSync(join(root, path), 'utf8')).entries
  const { entries } = await (await get(path)).json()
  assert.ok(entries.length === plain.length + 1 && !plain.some((e) => /mcp-server-card/.test(e.type)))
  assert.deepEqual(await (await get(new URL(entries.at(-1).url).pathname)).json(), card())
}
assert.match(type(await get('/.well-known/api-catalog')), /^application\/linkset\+json/)
assert.equal(await (await get('/', {}, { method: 'HEAD' })).text(), '')
assert.equal((await get('/', {}, { method: 'DELETE' })).status, 405)
console.log('ok  files, Markdown and errors')

// MCP
let n = 0
const post = (body, headers = {}) => get('/mcp', { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })
const old = async (method, params) => (await post({ jsonrpc: '2.0', id: ++n, method, params })).json()
const modern = (method, params = {}, headers = {}, version = '2026-07-28') => post({ jsonrpc: '2.0', id: ++n, method, params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': version } } }, { 'mcp-protocol-version': version, 'mcp-method': method, ...(params.name && { 'mcp-name': params.name }), ...headers })
assert.equal((await old('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18')
assert.equal((await old('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25')
assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202)
r = (await (await modern('server/discover')).json()).result
assert.deepEqual([r.resultType, r.supportedVersions[0], r.cacheScope], ['complete', '2026-07-28', 'public'])
for (const [answer, status, code] of [
  [await modern('tools/list', {}, {}, '1900-01-01'), 400, -32022],
  [await modern('tools/list', {}, { 'mcp-method': 'tools/call' }), 400, -32020],
  [await modern('tools/call', { name: 'search_docs' }, { 'mcp-name': 'x' }), 400, -32020],
  [await modern('nope'), 404, -32601],
  [await modern('tools/call', { name: 'rm' }), 400, -32602],
  [await post('{'), 400, -32700],
  [await post('[]'), 400, -32600],
  [await post('null'), 400, -32600],
  [await post(' '.repeat(70000)), 413, -32600],
]) assert.deepEqual([answer.status, (await answer.json()).error.code], [status, code])
const { tools } = (await old('tools/list')).result
const use = async (name, args) => (await old('tools/call', { name, arguments: args })).result
const pages = JSON.parse(readFileSync(join(root, 'api/v1/pages.json'), 'utf8')).pages
assert.deepEqual((await use('list_docs_pages')).structuredContent.pages.map((p) => p.id), pages.map((p) => p.id))
for (const p of pages) assert.match((await use('read_docs_page', { page: p.id })).content[0].text, /^# /)
assert.match((await use('get_setup_steps')).structuredContent.markdown, /install\.sh \| bash/)
for (const [name, args] of [['search_docs', {}], ['search_docs', { query: 'x', limit: 99 }], ['read_docs_page', { page: '__proto__' }], ['read_docs_page', {}]]) assert.equal((await use(name, args)).isError, true)
for (const t of tools) assert.ok(t.outputSchema && t.annotations.readOnlyHint && t.description.length > 40)
assert.equal((await get('/mcp', { accept: 'text/event-stream' })).status, 405)
assert.match(type(await get('/mcp', { accept: 'text/html' })), /^text\/html/)
assert.deepEqual(await (await get('/mcp/server-card')).json(), card())
assert.ok(card().description.length <= 100)

// The right page comes first for what people ask, and every address leads to a heading that exists.
for (const [query, page] of [['how do I upload pictures', /^docs-agents$/], ['how much does it cost', /pricing/], ['connect Codex', /mcp|docs-agents/], ['does it run on a Mac', /support|developers/], ['is my data private', /privacy|support/], ['uninstall', /cli|studio/], ['Docker Desktop license', /pricing/]]) {
  const { results } = (await use('search_docs', { query })).structuredContent
  assert.match(results[0].page, page, `${query}: ${results.map((x) => x.page)}`)
  for (const x of results) {
    const u = new URL(x.url)
    if (u.hash) assert.ok((await (await file(u.pathname)).text()).includes(`id="${u.hash.slice(1)}"`), x.url)
  }
}
assert.deepEqual((await use('search_docs', { query: 'zxqv' })).structuredContent.results, [])
console.log('ok  MCP, both forms')

// NLWeb
const ask = (body) => get('/ask', { 'content-type': 'application/json' }, { method: 'POST', body: JSON.stringify(body) })
r = await (await ask({ query: { text: 'how do I publish' } })).json()
assert.deepEqual([r._meta.response_type, r._meta.version], ['answer', '0.55'])
assert.ok(r.results[0].url && r.results[0].description)
assert.ok((await (await get('/ask?query=publish')).json()).results.length)
r = await ask({ query: {} })
assert.deepEqual([r.status, (await r.json())._meta.response_type], [400, 'failure'])
r = await ask({ query: { text: 'publish' }, prefer: { streaming: true } })
assert.equal(type(r), 'text/event-stream')
assert.match(await r.text(), /^event: start\ndata: .*"streaming":true.*\n\nevent: result\ndata: \{"index":0,"item"[\s\S]*event: complete\ndata: .*\n\n$/)
console.log('ok  /ask')

// Next to the site, at its own address: only what the site can't do.
const own = 'https://api.lovablood.dev'
const near = site(file, own)
const ask2 = (path, more) => near(new Request(own + path, more))
assert.deepEqual((await (await ask2('/openapi.json')).json()).servers, [{ url: `${own}/api/v1` }])
assert.equal((await (await ask2('/mcp/server-card')).json()).remotes[0].url, `${own}/mcp`)
assert.equal((await ask2('/api/v1/pages/docs-agents.json')).status, 200)
for (const path of ['/api/v1/pages/nope.json', '/pricing', '/install.sh', '/.well-known/ai-catalog.json']) {
  r = await ask2(path)
  assert.deepEqual([r.status, (await r.json()).error.code], [404, 'NOT_FOUND'], path)
}
assert.equal((await ask2('/mcp')).headers.get('location'), 'https://lovablood.dev/mcp')
r = await ask2('/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_docs', arguments: { query: 'connect Codex' } } }) })
assert.ok((await r.json()).result.structuredContent.results.length)
console.log('ok  next to the site')

// A failed read isn't remembered.
let broken = true
const shaky = site((p) => broken ? new Response('', { status: 500 }) : file(p))
const call = () => shaky(new Request('https://lovablood.dev/ask?query=publish'))
const quiet = console.error; console.error = () => {}
assert.equal((await call()).status, 500)
console.error = quiet; broken = false
assert.equal((await call()).status, 200)
console.log('ok  recovers')

// As a plain Node program. These answers need nothing from the live site.
const { freePort } = await import('./suite.mjs')
const { spawn } = await import('node:child_process')
const port = await freePort()
const node = spawn(process.execPath, [new URL('../landing/server/node.js', import.meta.url).pathname], { env: { ...process.env, PORT: String(port) } })
try {
  await new Promise((ok, no) => { node.stdout.once('data', ok); node.once('exit', () => no(new Error('node.js ended'))) })
  const at = `http://localhost:${port}`
  assert.deepEqual(await (await fetch(`${at}/mcp/server-card`)).json(), card(own))
  r = await fetch(`${at}/nope`)
  assert.deepEqual([r.status, (await r.json()).error.code], [404, 'NOT_FOUND'])
  r = await fetch(`${at}/mcp`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
  assert.equal((await r.json()).result.tools.length, tools.length)
  assert.equal((await fetch(`${at}/mcp`, { method: 'POST', body: ' '.repeat(70000) })).status, 413)
} finally { node.kill() }
console.log('ok  as a Node program')
