// A model on this computer, played by a stand-in that answers as Ollama 0.40.26 did: what Lovablood says when
// Ollama isn't there, has another model, or gives it too little room, and a tool call that comes as text.
//   node tests/local.mjs
// In the Lab: after a change to cli/agent, cli/local, cli/provider
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-local-'))
const counter = readFileSync(join(root, 'starter/app/app.blood'), 'utf8').replace('"Untitled"', '"Counter"').replace('A blank page', 'Counter')
const ollama = {
  context: 4096, calls: [],
  models: {
    'coder:3b': { capabilities: ['completion', 'tools', 'insert'] },
    'seer:2b': { capabilities: ['completion', 'vision', 'tools'], most: 262144 },
    'talker:1b': { capabilities: ['completion'] },
    'short:1b': { capabilities: ['completion', 'tools'], most: 8192 },
  },
}
const script = []
const model = await fakeModel(script, ollama)
const port = await freePort(), nobody = await freePort()
const at = `http://localhost:${port}`
const start = url => spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, LOVABLOOD_LOCAL_URL: url }, stdio: ['ignore', 'ignore', 'inherit'] })
const up = async () => { for (let i = 0; i < 80; i++) { try { await fetch(at + '/api/home'); return } catch { await new Promise(r => setTimeout(r, 100)) } } }
const post = async (path, body, raw) => { const r = await fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: raw ? body : JSON.stringify(body) }); const t = await r.text(); assert.equal(r.status, 200, t); return t }
async function finished(id) {
  for (let i = 0; i < 600; i++) { const p = await (await fetch(`${at}/api/p/${id}`)).json(); if (!p.running) return p; await new Promise(r => setTimeout(r, 150)) }
  throw new Error('the turn never finished')
}
const ask = async (name, more = {}) => finished(await post('/api/projects', { mode: 'build', text: 'A counter', provider: 'local', model: name, ...more }))
const failure = p => p.events.findLast(e => e.kind === 'fail')?.text ?? ''
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }
const started = [start(`http://127.0.0.1:${nobody}/v1`)]

try {
  await up()
  await step('without Ollama, the person hears at once what to start', async () => {
    const t = Date.now(), said = failure(await ask('coder:3b'))
    assert.match(said, new RegExp(`Nothing answers at http://127.0.0.1:${nobody}/v1. Start Ollama`))
    assert.ok(Date.now() - t < 15000)
  })
  started[0].kill()
  await new Promise(r => started[0].once('exit', r))
  started.push(start(model.url + '/v1'))
  await up()

  await step('a missing name and an unknown one list what is there', async () => {
    assert.match(failure(await ask('')), /Name the model to use.*\nIt has: coder:3b, seer:2b/)
    assert.match(failure(await ask('nope:1b')), /doesn't have nope:1b.*ollama pull nope:1b\nIt has: coder:3b/)
  })
  await step('a model without tools or without eyes is refused with a way on', async () => {
    assert.match(failure(await ask('talker:1b')), /talker:1b can't use tools/)
    const picture = await post('/api/files?name=logo.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), true)
    assert.match(failure(await ask('coder:3b', { files: [picture] })), /coder:3b can't see pictures/)
  })
  await step('a request that Ollama would cut is not sent, and the setting is named', async () => {
    assert.match(failure(await ask('coder:3b')), /only 4,096 tokens.*\n.*OLLAMA_CONTEXT_LENGTH=32768 ollama serve/)
    assert.match(failure(await ask('short:1b')), /at most 8,192 tokens.*Choose another model/)
    assert.equal(model.seen.length, 0)
  })

  ollama.context = 32768
  let id
  await step('a tool call that comes as text is made', async () => {
    script.push(
      { text: '```json\n' + JSON.stringify({ name: 'blood_lookup', arguments: { query: 'vein.Data' } }, null, 2) + '\n```' },
      { text: `Let me write it.\n\n\`\`\`json\n${JSON.stringify({ name: 'write_file', arguments: { path: 'app/app.blood', content: counter } })}\n\`\`\`` },
      { text: '{"name": "read_file", "arguments": {}}\n\n{"name": "check", "arguments": {}}' },
      { text: 'Your counter is ready.' })
    const p = await ask('coder:3b')
    id = p.id ?? (await (await fetch(at + '/api/home')).json()).projects[0].id
    assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
    assert.ok(!p.events.some(e => e.text.includes('blood_lookup')))
    const [call, result] = model.seen[1].body.messages.slice(-2)
    assert.equal(call.tool_calls[0].function.name, 'blood_lookup')
    assert.equal(result.tool_call_id, call.tool_calls[0].id)
    assert.match(result.content, /Data/)
    assert.ok(p.events.some(e => e.kind === 'say' && e.text === 'Let me write it.'))
    assert.deepEqual(model.seen[3].body.messages.slice(-2).map(m => m.tool_call_id), model.seen[3].body.messages.at(-3).tool_calls.map(c => c.id))
  })
  await step('a written call that is broken goes back to the model, and ends by itself', async () => {
    const broken = { text: '```json\n{"name": "write_file", "arguments": {"path": "app/app.blood", "content": "Bill (\\$)"}}\n```' }
    script.push(broken, { text: JSON.stringify({ name: 'write_file', arguments: { path: 'app/app.blood', content: counter } }) }, { text: 'Ready.' })
    const p = await ask('coder:3b')
    assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
    assert.ok(!p.events.some(e => e.text.includes('"arguments"')))
    assert.match(model.seen.at(-2).body.messages.at(-1).content, /write_file did not run/)
    for (let i = 0; i < 7; i++) script.push(broken)
    assert.match(failure(await ask('coder:3b')), /kept writing steps that can't be read/)
    assert.equal(script.length, 0)
  })
  await step('a model that only talks has built nothing, and the person hears so', async () => {
    script.push({ text: 'The app is ready for the next steps.' })
    assert.match(failure(await ask('coder:3b')), /coder:3b ended without a change to the app/)
    script.push({ text: 'I would add a button.' })
    await post(`/api/p/${id}/ask`, { mode: 'build', text: 'Add a button', provider: 'local', model: 'coder:3b' })
    const p = await finished(id)
    assert.ok(p.events.some(e => e.text === 'Nothing in the app changed this time.') && p.versions.length === 2)
  })
  await step('a model that writes on without an end has a limit, and is stopped', async () => {
    script.push({ text: '1 2 3', cut: true }, { text: '1 2 3', cut: true }, { text: '1 2 3', cut: true })
    assert.match(failure(await ask('coder:3b')), /wrote on without coming to an end/)
    assert.equal(script.length, 0)
    assert.ok(model.seen.every(s => s.body.max_tokens >= 2000 && s.body.max_tokens <= 8000))
  })
  await step('a conversation that fills the context begins again', async () => {
    // The steps above may have filled most of it already, and then this one begins again.
    script.push({ text: 'Hello.' })
    await post(`/api/p/${id}/ask`, { mode: 'chat', text: 'Hi', provider: 'local', model: 'coder:3b' })
    assert.equal(failure(await finished(id)), '')
    const before = model.seen.length
    script.push({ tool: 'read_file', input: { path: 'prompts/none' } }, { text: 'x'.repeat(40000) })
    await post(`/api/p/${id}/ask`, { mode: 'chat', text: 'Say a lot', provider: 'local', model: 'coder:3b' })
    await finished(id)
    script.push({ text: 'Fresh.' })
    await post(`/api/p/${id}/ask`, { mode: 'chat', text: 'And now?', provider: 'local', model: 'coder:3b' })
    assert.equal(failure(await finished(id)), '')
    assert.ok(model.seen[before].body.messages.length > 2)
    assert.equal(model.seen.at(-1).body.messages.length, 2)
  })
  await step('one request that outgrows the context ends before Ollama would cut it', async () => {
    for (let i = 0; i < 9; i++) script.push({ tool: 'blood_guide', input: { topic: 'mistakes' } })
    const said = failure(await ask('seer:2b'))
    assert.match(said, /more steps than seer:2b can read at once, which is 32,768 tokens.*\n.*OLLAMA_CONTEXT_LENGTH=65536/)
    assert.ok(script.length > 0)
  })
} finally { await cleanUp(home, started, model) }
