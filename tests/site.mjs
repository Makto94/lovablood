// The website in dist/landing, served the way GitHub Pages serves it: its links, its copies for machines,
// its catalogs and the tools it offers to agents in the browser. Run scripts/landing.sh first.
// In the Lab: never, because the website has to be built first, with a film that is not in the source
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join } from 'node:path'

const { chromium } = createRequire(import.meta.url)('playwright')
const root = new URL('../dist/landing', import.meta.url).pathname
const SITE = 'https://lovablood.dev'
const TYPES = { '.html': 'text/html', '.md': 'text/markdown', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.xml': 'application/xml' }
const isFile = (p) => existsSync(p) && statSync(p).isFile()

/** The file for an address: as it is, with .html, or a folder's index.html. */
function find(path) {
  const p = join(root, decodeURIComponent(path))
  return [p, `${p}.html`, join(p, 'index.html')].find(isFile)
}
const server = createServer((req, res) => {
  const file = find(new URL(req.url, 'http://x').pathname)
  res.writeHead(file ? 200 : 404, { 'content-type': TYPES[extname(file ?? '404.html')] ?? 'text/plain' })
  res.end(readFileSync(file ?? join(root, '404.html')))
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${server.address().port}`
const read = (p) => readFileSync(join(root, p), 'utf8')
const local = (url) => { const u = new URL(url, SITE + '/'); return u.origin === SITE ? u : null }

const pages = readFileSync(new URL('../landing/pages.txt', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('|') && !l.startsWith('#')).map((l) => l.split('|')[0])
const browser = await chromium.launch()
try {
  // Every page: a title of its own, one h1, a Markdown copy, and links that lead somewhere.
  const titles = new Set()
  for (const at of ['index', ...pages, '404']) {
    const html = read(`${at}.html`)
    const body = html.split('<body>')[1]
    titles.add(html.match(/<title>(.*?)<\/title>/)[1])
    assert.equal(html.match(/<h1/g)?.length, 1, `${at}: one h1`)
    assert.ok(!body.includes('awesome'), `${at}: the surprise stays out of sight`)
    if (at !== '404') {
      const copy = local(html.match(/rel="alternate" type="text\/markdown"[^>]*href="([^"]+)"/)[1])
      assert.match(read(copy.pathname), /^# /, `${at}: the copy is Markdown`)
      assert.ok(find(local(html.match(/rel="canonical" href="([^"]+)"/)[1]).pathname), `${at}: canonical address`)
      JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])
    }
    for (const [, href] of body.matchAll(/href="([^"]+)"/g)) {
      if (/^https?:/.test(href) && !href.startsWith(SITE)) continue
      const to = new URL(href.replaceAll('&amp;', '&'), `${SITE}/${at}`)
      const file = find(to.pathname)
      assert.ok(file, `${at} links to ${href}, which isn't there`)
      if (to.hash) assert.ok(readFileSync(file, 'utf8').includes(`id="${to.hash.slice(1)}"`), `${at} links to ${href}, which has no such part`)
    }
  }
  // The film is on gh-pages, not in main, so a build could lose it.
  for (const [, src] of read('index.html').matchAll(/(?:src|poster)="(\/film\/[^"]+)"/g)) assert.ok(isFile(join(root, src)), `${src} isn't there`)
  assert.equal(titles.size, pages.length + 2, 'titles differ')

  // What machines are sent to exists.
  const listed = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])
  assert.equal(listed.length, pages.length + 1)
  const fromText = (p) => [...read(p).matchAll(/\]\((https:\/\/lovablood\.dev[^)]*)\)/g)].map((m) => m[1])
  const catalog = JSON.parse(read('.well-known/ard.json'))
  for (const url of [...listed, ...fromText('llms.txt'), ...fromText('docs/llms.txt'), ...fromText('api/llms.txt'), ...fromText('index.md'), ...catalog.entries.map((e) => e.url), ...[...read('robots.txt').matchAll(/^\w+: (https.*)$/gm)].map((m) => m[1])]) {
    assert.ok(find(local(url).pathname), `${url} isn't there`)
  }
  for (const e of catalog.entries) assert.equal(e.trustManifests[0].contributor, SITE)
  for (const e of catalog.entries) assert.match(e.identifier, /^urn:air:lovablood\.dev:[a-z-]+:[a-z]+$/)
  for (const s of JSON.parse(read('.well-known/agent-skills/index.json')).skills) {
    const text = read(s.url)
    assert.equal(s.digest, `sha256:${createHash('sha256').update(text).digest('hex')}`)
    assert.ok(text.startsWith(`---\nname: ${s.name}\n`))
  }
  for (const l of read('facts.jsonl').trim().split('\n')) assert.ok(JSON.parse(l)['@type'])

  // The docs API answers what its description says.
  const api = JSON.parse(read('openapi.json'))
  const { Page, PageText } = api.components.schemas
  const has = (thing, schema) => { for (const k of schema.required) assert.equal(typeof thing[k], schema.properties[k].type, `the docs API: ${k}`) }
  const all = JSON.parse(read('api/v1/pages.json')).pages
  assert.equal(all.length, pages.length)
  for (const p of all) {
    has(p, Page)
    const { markdown, ...rest } = JSON.parse(read(new URL(p.json).pathname))
    assert.deepEqual(rest, p)
    has({ markdown }, PageText.allOf[1])
    assert.ok(find(new URL(p.url).pathname))
  }
  const set = JSON.parse(read('.well-known/api-catalog')).linkset[0]
  for (const l of [...set.item, ...set['service-desc'], ...set['service-doc']]) assert.ok(find(new URL(l.href).pathname), l.href)
  // Who Lovablood is, for a connector's sign-in. Servers compare these texts exactly.
  const at = readFileSync(new URL('../cli/oauth.blood', import.meta.url), 'utf8').match(/const DOCUMENT: str = "(.*)"/)[1]
  const known = JSON.parse(read(new URL(at).pathname))
  assert.equal(known.client_id, at)
  assert.equal(new URL(at).origin, SITE)
  assert.equal(known.client_name, 'Lovablood')
  assert.deepEqual(known.redirect_uris, ['http://127.0.0.1/connectors/back', 'http://127.0.0.1:4600/connectors/back'])
  assert.deepEqual([known.token_endpoint_auth_method, known.token_endpoint_auth_methods_supported], ['none', ['none']])
  assert.ok(!Object.keys(known).some((k) => k.startsWith('client_secret')))

  // The tools for agents in the browser, with each of the three names the API has had.
  const wrong = []
  for (const name of ['document.modelContext', 'navigator.modelContext', 'window.toolManager']) {
    const page = await browser.newPage()
    page.on('pageerror', (e) => wrong.push(String(e)))
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && wrong.push(m.text()))
    await page.addInitScript((name) => {
      const [on, key] = name.split('.')
      window.tools = {}
      Object.defineProperty(window[on], key, { value: { registerTool: async (t) => { window.tools[t.name] = t } }, configurable: true })
    }, name)
    await page.goto(`${base}/`)
    await page.waitForFunction(() => Object.keys(window.tools).length === 5)
    const call = (tool, input) => page.evaluate(([tool, input]) => window.tools[tool].execute(input).catch((e) => `ERROR ${e.message}`), [tool, input])
    assert.match(await call('get_setup_steps', {}), /install\.sh \| bash/)
    assert.match(await call('search_docs', { query: 'upload pictures' }), /^Page: /)
    assert.match(await call('search_docs', { query: 'zebra' }), /^Nothing/)
    assert.match(await call('search_docs', {}), /^ERROR query is empty/)
    assert.match(await call('read_docs_page', { page: 'pricing' }), /^# Lovablood pricing/)
    assert.match(await call('read_docs_page', { page: '../install.sh' }), /^ERROR There is no page/)
    assert.match(await call('list_docs_pages', {}), /^docs\/index: Lovablood documentation.*\/docs\/\n[\s\S]*\nauth: Signing in/)
    const known = await page.evaluate(() => { const t = window.tools.read_docs_page; return (t.inputSchema ?? t.naturalLanguageProperties.inputSchema).properties.page.enum })
    assert.deepEqual(known, pages, 'tools.js names the pages in landing/pages.txt')
    assert.equal(await call('open_docs_page', { page: 'docs/index' }), `Opening ${SITE}/docs/`)
    await page.waitForURL(`${base}/docs/`)
    await page.close()
  }

  // No page is wider than a phone.
  const phone = await browser.newPage({ viewport: { width: 375, height: 800 } })
  phone.on('pageerror', (e) => wrong.push(String(e)))
  for (const at of ['', ...pages, 'no/such/page']) {
    await phone.goto(`${base}/${at}`)
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `/${at} is wider than a phone`)
  }
  assert.deepEqual(wrong, [])
  console.log(`site: ${pages.length + 2} pages, their links, copies, catalogs and tools`)
} finally {
  await browser.close()
  server.close()
}
