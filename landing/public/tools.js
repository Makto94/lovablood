// Offers this site's documentation as tools to an AI agent that works in the browser, through WebMCP:
// https://webmachinelearning.github.io/webmcp/. Browsers without it do nothing here.
// Blood can't reach this API from WebAssembly, which is why it is JavaScript.
const PAGES = ['docs/index', 'docs/agents', 'docs/guide', 'docs/reference', 'docs/examples', 'docs/mistakes', 'docs/studio', 'docs/project', 'docs/support', 'docs/architecture', 'developers', 'mcp', 'api/index', 'cli', 'auth', 'pricing', 'about', 'privacy']

async function text(address) {
  const answer = await fetch(address)
  if (!answer.ok) throw new Error(`${address} answered ${answer.status}. Try again later.`)
  return answer.text()
}

const tools = [
  {
    name: 'get_setup_steps',
    title: 'Get setup steps',
    description: 'Returns the steps that install Lovablood on a Mac or Linux computer, connect an AI agent to it and build a first app. Installing needs a terminal: this page cannot do it.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    execute: async () => (await text('/llms.txt')).split(/^## Docs$/m)[0],
  },
  {
    name: 'list_docs_pages',
    title: 'List the documentation pages',
    description: 'Lists every page of lovablood.dev with its title, address and what it is about, in reading order. Use it to find your way before read_docs_page.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    execute: async () => {
      const { pages } = JSON.parse(await text('/api/v1/pages.json'))
      return PAGES.map((page, i) => `${page}: ${pages[i].title}. ${pages[i].description} ${pages[i].url}`).join('\n')
    },
  },
  {
    name: 'open_docs_page',
    title: 'Open a documentation page',
    description: 'Takes the browser to one page of lovablood.dev, so that the person sees it. To only read a page yourself, use read_docs_page.',
    inputSchema: {
      type: 'object',
      properties: { page: { type: 'string', enum: PAGES, description: 'Which page to open. list_docs_pages says what each is about.' } },
      required: ['page'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false },
    execute: async ({ page }) => {
      if (!PAGES.includes(page)) throw new Error(`There is no page "${page}". Pages: ${PAGES.join(', ')}.`)
      // A moment later, so that the answer arrives before this page is gone.
      setTimeout(() => location.assign(`/${page.replace(/index$/, '')}`), 50)
      return `Opening https://lovablood.dev/${page.replace(/index$/, '')}`
    },
  },
  {
    name: 'search_docs',
    title: 'Search the documentation',
    description: "Finds sections of Lovablood's documentation that contain all the given words, and returns up to five with the page each is on. Use read_docs_page to read a whole page.",
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', minLength: 2, description: 'One or more words to look for, such as "publish" or "upload pictures".' } },
      required: ['query'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    execute: async ({ query }) => {
      const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      if (!words.length) throw new Error('query is empty. Give at least one word.')
      const found = []
      await Promise.all(PAGES.map(async (page) => {
        for (const part of (await text(`/${page}.md`)).split(/^(?=#{1,3} )/m)) {
          const low = part.toLowerCase()
          if (!words.every((w) => low.includes(w))) continue
          const title = low.split('\n')[0]
          found.push({ page, part, score: words.filter((w) => title.includes(w)).length + 1 / part.length })
        }
      }))
      found.sort((a, b) => b.score - a.score)
      if (!found.length) return `Nothing in the documentation has all of: ${words.join(', ')}. Try fewer words.`
      return found.slice(0, 5).map((f) => `Page: ${f.page}\n\n${f.part.trim().slice(0, 1500)}`).join('\n\n---\n\n')
    },
  },
  {
    name: 'read_docs_page',
    title: 'Read a documentation page',
    description: 'Returns one page of lovablood.dev as Markdown: the documentation, the MCP server, the CLI, pricing or privacy.',
    inputSchema: {
      type: 'object',
      properties: { page: { type: 'string', enum: PAGES, description: 'Which page to read. docs/index lists what the others are about.' } },
      required: ['page'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    execute: async ({ page }) => {
      if (!PAGES.includes(page)) throw new Error(`There is no page "${page}". Pages: ${PAGES.join(', ')}.`)
      return text(`/${page}.md`)
    },
  },
]

// Browsers that have WebMCP today call it document.modelContext, and earlier navigator.modelContext.
// The newest draft has window.toolManager, where the words for the model are in an object of their own.
const context = document.modelContext ?? navigator.modelContext
for (const tool of tools) {
  try {
    if (context) await context.registerTool(tool)
    else if (window.toolManager) {
      const { name, title, description, inputSchema, annotations, execute } = tool
      await window.toolManager.registerTool({
        name, execute,
        naturalLanguageProperties: { title, description, inputSchema, outputSchema: { type: 'string' }, annotations: { effectHint: annotations.readOnlyHint ? 'none' : 'modifies', outputTrustHint: 'trusted' } },
      })
    }
  } catch (error) { console.warn(`WebMCP refused ${tool.name}:`, error) }
}
