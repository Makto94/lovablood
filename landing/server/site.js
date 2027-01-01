// What lovablood.dev needs beyond plain files: an MCP server with the documentation, NLWeb's /ask, and
// Markdown for agents that ask for it. It is one function from a Request to a Response, and gets the built
// site through `file`, so it runs wherever that standard does. There are three ways to run it:
//   api/index.js  next to the site, at an address of its own. The site stays where it is.
//   node.js       the same as a program of its own, with a Dockerfile, for Cloud Run or any computer.
//   worker.js     in front of the site, on Cloudflare. Only this way do its pages come as Markdown too.
//
// It keeps nothing and has no keys. Everything it says is in dist/landing.
const SITE = 'https://lovablood.dev'
const NEW = '2026-07-28'
const OLD = ['2025-11-25', '2025-06-18', '2025-03-26']
const ME = { name: 'dev.lovablood/docs', title: 'Lovablood docs', version: '1.0.0' }
const WELCOME = "Lovablood's documentation, read-only. Search with search_docs and read a page with read_docs_page; list_docs_pages has every page. This server can't build apps: that takes Lovablood on the person's own computer, which has an MCP server of its own. The page docs/agents explains how to connect it, and get_setup_steps how to install it."
const LINKS = '</llms.txt>; rel="describedby"; type="text/markdown", </sitemap.xml>; rel="sitemap", </.well-known/api-catalog>; rel="api-catalog", </openapi.json>; rel="service-desc", </.well-known/ai-catalog.json>; rel="ai-catalog"'
const AGENTS = /ChatGPT-User|Claude-User|Perplexity-User/i
const OPEN = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, accept, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id', 'access-control-allow-methods': 'GET, HEAD, POST, OPTIONS' }

const page = { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, url: { type: 'string' } }, required: ['id', 'title', 'description', 'url'] }
const none = { type: 'object', properties: {}, additionalProperties: false }
const TOOLS = [
  {
    name: 'search_docs', title: 'Search the documentation',
    description: "Finds the sections of Lovablood's documentation that fit a question or a few words, best first. Use it when you don't know which page has the answer.",
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'A question or a few words, such as "how do I upload pictures"', maxLength: 500 }, limit: { type: 'integer', minimum: 1, maximum: 10, description: 'How many sections to return. 5 when left out' } }, required: ['query'], additionalProperties: false },
    outputSchema: { type: 'object', properties: { results: { type: 'array', items: { type: 'object', properties: { page: { type: 'string' }, heading: { type: 'string' }, url: { type: 'string' }, text: { type: 'string' } }, required: ['page', 'heading', 'url', 'text'] } } }, required: ['results'] },
  },
  {
    name: 'read_docs_page', title: 'Read a documentation page',
    description: 'Returns the whole text of one page as Markdown, by the id that search_docs and list_docs_pages give.',
    inputSchema: { type: 'object', properties: { page: { type: 'string', description: 'The id of a page, such as docs-agents' } }, required: ['page'], additionalProperties: false },
    outputSchema: { ...page, properties: { ...page.properties, markdown: { type: 'string' } }, required: [...page.required, 'markdown'] },
  },
  {
    name: 'list_docs_pages', title: 'List the documentation pages',
    description: 'Lists all pages with their ids and what each is about, in reading order. Use it for an overview.',
    inputSchema: none,
    outputSchema: { type: 'object', properties: { pages: { type: 'array', items: page } }, required: ['pages'] },
  },
  {
    name: 'get_setup_steps', title: 'Get setup steps',
    description: "Returns the steps to install Lovablood on a person's computer, connect an agent to its local MCP server and build a first app. It only returns text: running the steps needs a terminal.",
    inputSchema: none,
    outputSchema: { type: 'object', properties: { markdown: { type: 'string' } }, required: ['markdown'] },
  },
].map((t) => ({ ...t, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }))

/** What MCP clients read before they connect. `at` is where the server runs. */
export const card = (at = SITE) => ({
  $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
  name: ME.name, title: ME.title, version: ME.version,
  description: "Search and read Lovablood's documentation. Read-only, no sign-in.",
  websiteUrl: `${SITE}/mcp`,
  repository: { url: 'https://github.com/adirbenyossef/lovablood', source: 'github' },
  remotes: [{ type: 'streamable-http', url: `${at}/mcp`, supportedProtocolVersions: [NEW, ...OLD] }],
})

const json = (body, status = 200, more = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...OPEN, ...more } })

/** `file(path)` answers with a Response for a file of the built site: 404 when there is none. */
export function site(file, at = SITE) {
  const beside = at !== SITE
  const text = async (path) => {
    const r = await file(path)
    if (!r.ok) throw new Error(`${path} is missing from the site`)
    return r.text()
  }
  // Read once and kept for ten minutes, because next to the site they can change under a running copy.
  // A failed read is tried again.
  let kept, until = 0
  const library = () => {
    if (kept && Date.now() < until) return kept
    until = Date.now() + 600_000
    return kept = (async () => {
      const { pages } = JSON.parse(await text('/api/v1/pages.json'))
      const all = await Promise.all(pages.map(async (p) => JSON.parse(await text(new URL(p.json).pathname))))
      return { all, parts: all.flatMap(split) }
    })().catch((e) => { kept = undefined; throw e })
  }

  async function search(query, limit = 5) {
    const words = [...new Set(terms(query))].filter((w) => !COMMON.has(w))
    if (!words.length) return []
    const { parts } = await library()
    // Rare words say more than common ones, and a word in the heading more than one in the text.
    const weight = words.map((w) => Math.log(1 + parts.length / (1 + parts.filter((p) => p.count.has(w)).length)))
    return parts.map((p) => {
      let score = 0
      words.forEach((w, i) => {
        if (p.head.has(w)) score += 3 * weight[i]
        if (p.about.has(w)) score += 1.5 * weight[i]
        const times = p.count.get(w) ?? 0
        score += weight[i] * times / (times + 1 + p.text.length / 1500)
      })
      return { p, score }
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map(({ p }) => ({ page: p.page, heading: p.heading, url: p.url, text: p.text.slice(0, 1500) }))
  }

  async function use(name, args) {
    if (name === 'search_docs') {
      if (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 500) throw new Refused('query must be text of 1 to 500 letters')
      const limit = args.limit ?? 5
      if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new Refused('limit must be a whole number from 1 to 10')
      return { results: await search(args.query, limit) }
    }
    const { all } = await library()
    const short = ({ id, title, description, url }) => ({ id, title, description, url })
    if (name === 'list_docs_pages') return { pages: all.map(short) }
    if (name === 'read_docs_page') {
      const found = all.find((p) => p.id === args.page)
      if (!found) throw new Refused(`There is no page ${JSON.stringify(String(args.page)).slice(0, 80)}. Pages: ${all.map((p) => p.id).join(', ')}`)
      return { ...short(found), markdown: found.markdown }
    }
    return { markdown: (await text('/llms.txt')).split(/^## Docs$/m)[0].trim() }
  }

  async function mcp(request) {
    let m
    try { m = JSON.parse(await limited(request)) } catch (e) { return e instanceof TooLong ? json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'The request is longer than 64 KB' } }, 413) : json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: "That isn't JSON" } }, 400) }
    const wrong = (code, message, status, data) => json({ jsonrpc: '2.0', id: m?.id ?? null, error: { code, message, ...(data && { data }) } }, status)
    if (!m || typeof m !== 'object' || Array.isArray(m) || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return wrong(-32600, 'Send one JSON-RPC 2.0 request', 400)
    if (m.id === undefined) return new Response(null, { status: 202, headers: OPEN })
    const params = m.params ?? {}
    const inBody = params._meta?.['io.modelcontextprotocol/protocolVersion']
    const inHead = request.headers.get('mcp-protocol-version')
    const version = inBody ?? inHead
    if (version && version !== NEW && !OLD.includes(version)) return wrong(-32022, 'Unsupported protocol version', 400, { supported: [NEW, ...OLD], requested: version })
    const modern = version === NEW
    if (modern) {
      // Proxies trust these headers, so they have to say what the body says.
      const name = params.name ?? params.uri
      if (inHead !== inBody || request.headers.get('mcp-method') !== m.method || (m.method === 'tools/call' && request.headers.get('mcp-name') !== name)) return wrong(-32020, "The MCP headers don't match the request", 400)
    }
    const done = (result) => json({ jsonrpc: '2.0', id: m.id, result: modern ? { resultType: 'complete', ...result, _meta: { 'io.modelcontextprotocol/serverInfo': ME } } : result })
    const fresh = modern ? { ttlMs: 3600000, cacheScope: 'public' } : {}
    if (m.method === 'initialize' && !modern) return done({ protocolVersion: OLD.includes(params.protocolVersion) ? params.protocolVersion : OLD[0], capabilities: { tools: {} }, serverInfo: ME, instructions: WELCOME })
    if (m.method === 'ping' && !modern) return done({})
    if (m.method === 'server/discover') return done({ ...fresh, supportedVersions: [NEW, ...OLD], capabilities: { tools: {} }, instructions: WELCOME })
    if (m.method === 'tools/list') return done({ ...fresh, tools: TOOLS })
    if (m.method === 'tools/call') {
      if (!TOOLS.some((t) => t.name === params.name)) return wrong(-32602, `Unknown tool. Tools: ${TOOLS.map((t) => t.name).join(', ')}`, modern ? 400 : 200)
      try {
        const out = await use(params.name, params.arguments ?? {})
        return done({ content: [{ type: 'text', text: out.markdown ?? JSON.stringify(out) }], structuredContent: out, isError: false })
      } catch (e) {
        if (!(e instanceof Refused)) throw e
        return done({ content: [{ type: 'text', text: e.message }], isError: true })
      }
    }
    return wrong(-32601, 'Unknown method', modern ? 404 : 200)
  }

  async function ask(request, url) {
    const version = '0.55'
    const failed = (code, message, status) => json({ _meta: { response_type: 'failure', version }, error: { code, message } }, status)
    let query, stream = false
    if (request.method === 'POST') {
      let body
      try { body = JSON.parse(await limited(request)) } catch { return failed('INVALID_QUERY', 'Send JSON such as {"query":{"text":"How do I publish?"}}', 400) }
      query = body?.query?.text
      stream = body?.prefer?.streaming === true
    } else query = url.searchParams.get('query')
    if (typeof query !== 'string' || !query.trim() || query.length > 500) return failed('INVALID_QUERY', 'query.text must be text of 1 to 500 letters', 400)
    // It finds passages. It has no model, so it doesn't write an answer.
    const results = (await search(query)).map((r) => ({ '@type': 'TechArticle', name: r.heading, url: r.url, description: r.text, grounding: { source_urls: [r.url] } }))
    const meta = { response_type: 'answer', response_format: 'conversational_search', version }
    if (!stream) return json({ _meta: meta, results })
    const event = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
    return new Response(event('start', { _meta: { ...meta, streaming: true } }) + results.map((r, index) => event('result', { index, item: r })).join('') + event('complete', { _meta: meta }), { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', ...OPEN } })
  }

  /** A file of the site, or its Markdown copy for whoever prefers that. */
  async function read(request, url) {
    const accept = request.headers.get('accept') ?? ''
    const path = url.pathname
    const isPage = !/\.[a-z0-9]+$/i.test(path) && !path.startsWith('/.well-known/')
    const markdown = isPage && (prefers(accept) || (AGENTS.test(request.headers.get('user-agent') ?? '') && !/text\/html/i.test(accept)))
    if (markdown) {
      const copy = await file(path.endsWith('/') ? `${path}index.md` : `${path}.md`)
      if (copy.ok) return given(copy, request, { 'content-type': 'text/markdown; charset=utf-8', link: LINKS, vary: 'Accept, User-Agent' })
    }
    const found = await file(path)
    if (found.status === 404) {
      if (path.startsWith('/api/')) return json({ error: { code: 'NOT_FOUND', message: 'There is nothing at this address.', hint: `Take the ids from ${at}/api/v1/pages.json` } }, 404)
      if (prefers(accept) || markdown) return new Response(request.method === 'HEAD' ? null : `# There is no page here\n\nThe address may be old or mistyped. All pages are listed in [llms.txt](${SITE}/llms.txt), and the [documentation](${SITE}/docs/index.md) has an overview.\n`, { status: 404, headers: { 'content-type': 'text/markdown; charset=utf-8', vary: 'Accept, User-Agent' } })
    }
    if (path === '/openapi.json' && found.ok) return json(withErrors(await found.json(), at))
    if ((path === '/.well-known/ai-catalog.json' || path === '/.well-known/ard.json') && found.ok) return json(withServer(await found.json()))
    const more = {}
    if (isPage) { more.vary = 'Accept, User-Agent'; if (found.ok) more.link = LINKS }
    if (path === '/.well-known/api-catalog') more['content-type'] = 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"'
    if (path.startsWith('/api/v1/') || path.startsWith('/.well-known/')) Object.assign(more, OPEN)
    return given(found, request, more)
  }

  return async function answer(request) {
    const url = new URL(request.url)
    const path = url.pathname
    try {
      if (path === '/mcp/server-card' || path === '/.well-known/mcp/server-card.json') return json(card(at))
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: OPEN })
      // There is nothing here to protect from another website: it is public text, without cookies or accounts.
      if (path === '/mcp' && request.method === 'POST') return await mcp(request)
      if (path === '/mcp' && /text\/event-stream/i.test(request.headers.get('accept') ?? '') && !/text\/html/i.test(request.headers.get('accept'))) return json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Send MCP requests with POST' } }, 405, { allow: 'POST' })
      if (path === '/ask' && ['GET', 'HEAD', 'POST'].includes(request.method)) return await ask(request, url)
      if (!['GET', 'HEAD'].includes(request.method)) return json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET works here', hint: `${at}/openapi.json lists what does` } }, 405, { allow: 'GET, HEAD' })
      if (beside && path !== '/openapi.json' && !path.startsWith('/api/v1/')) {
        // The pages are the site's. Here is only what the site can't do.
        if (path === '/' || path === '/mcp') return new Response(null, { status: 302, headers: { location: `${SITE}${path === '/' ? '/api/' : path}`, ...OPEN } })
        return json({ error: { code: 'NOT_FOUND', message: 'There is nothing at this address.', hint: `${at}/openapi.json describes the API, and the MCP server is at ${at}/mcp` } }, 404)
      }
      return await read(request, url)
    } catch (e) {
      console.error(e)
      return json({ error: { code: 'INTERNAL', message: 'Something broke on our side. Try again.' } }, 500)
    }
  }
}

/** The API's description says what plain files do. Here a missing page is JSON, so the description changes with it. */
function withErrors(api, at) {
  api.servers = [{ url: `${at}/api/v1` }]
  api.components.schemas.Error = { type: 'object', required: ['error'], properties: { error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string', examples: ['NOT_FOUND'] }, message: { type: 'string' }, hint: { type: 'string', description: 'What to do instead' } } } } }
  api.paths['/pages/{id}.json'].get.responses[404] = { description: 'There is no such page', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }
  return api
}

/** The catalog names this server only where the server runs. */
function withServer(catalog) {
  catalog.entries.push({
    identifier: 'urn:air:lovablood.dev:mcp:docs', displayName: card().title, type: 'application/mcp-server-card+json', url: `${SITE}/mcp/server-card`, description: card().description,
    representativeQueries: ['how do I build an app with Lovablood', 'connect a coding agent to Lovablood'], trustManifests: catalog.entries[0].trustManifests,
  })
  return catalog
}

class Refused extends Error {}
class TooLong extends Error {}
/** The words of a text without their endings, so that "pictures" finds "picture". Whole words: "Mac" isn't in "machine". "Private" finds the privacy page. */
const terms = (text) => (text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).map((w) => w.length > 4 ? w.replace(/(ing|ed|es|s|e|(?<=^priva)cy|(?<=^priva)te)$/, '') : w)
const COMMON = new Set(terms('a an and are as at be by can do does for from how i in is it its my me of on or that the this to what when where which who why will with you your much many work works lovablood'))

async function limited(request) {
  const most = 65536
  if (Number(request.headers.get('content-length') ?? 0) > most) throw new TooLong()
  const reader = request.body?.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader?.read() ?? { done: true }
    if (done) break
    size += value.length
    if (size > most) { await reader.cancel(); throw new TooLong() }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const c of chunks) { all.set(c, at); at += c.length }
  return new TextDecoder().decode(all)
}

/** Whether an Accept header wants Markdown at least as much as HTML, and names it. */
function prefers(accept) {
  const q = (type) => {
    for (const part of accept.toLowerCase().split(',')) {
      const [name, ...rest] = part.split(';').map((s) => s.trim())
      if (name === type) return Number(rest.find((r) => r.startsWith('q='))?.slice(2) ?? 1)
    }
    return 0
  }
  return q('text/markdown') > 0 && q('text/markdown') >= q('text/html')
}

function given(response, request, more) {
  const headers = new Headers(response.headers)
  for (const [k, v] of Object.entries(more)) headers.set(k, v)
  return new Response(request.method === 'HEAD' || response.status === 304 ? null : response.body, { status: response.status, headers })
}

/** A page as its sections, each with the address of its heading. Code blocks can hold lines that look like headings. */
function split(p) {
  const out = []
  const about = new Set(terms(p.description))
  let heading = p.title, lines = [], anchor = '', code = false
  const end = () => {
    const text = lines.join('\n').trim()
    if (!text) return
    const count = new Map()
    for (const w of terms(text)) count.set(w, (count.get(w) ?? 0) + 1)
    out.push({ page: p.id, heading: heading === p.title ? heading : `${p.title}: ${heading}`, head: new Set(terms(`${heading} ${p.title}`)), about, url: p.url + (anchor && `#${anchor}`), text, count })
    lines = []
  }
  for (const line of p.markdown.split('\n')) {
    if (line.startsWith('```')) code = !code
    const h = !code && line.match(/^(#{1,3}) (.+)$/)
    if (h) {
      end()
      heading = h[1] === '#' ? p.title : h[2].replaceAll('`', '')
      anchor = h[1] === '#' ? '' : h[2].toLowerCase().replace(/[^a-z0-9_ -]/g, '').replaceAll(' ', '-')
    }
    lines.push(line)
  }
  end()
  return out
}
