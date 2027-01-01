// A stand-in for a model provider: it plays scripted answers in three wire formats and records what
// it was sent. It proves the harness, not the quality of any model.
// In the Lab: never, because it is a part of other suites
import { createServer } from 'node:http'

// With `ollama`, it also answers at Ollama's own addresses, as 0.40.26 did on 2026-12-30, and cuts a long
// request as silently: { models: { name: { capabilities, most } }, context, calls: [] }.
export function fakeModel(script, ollama) {
  const seen = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    if (ollama && req.url.startsWith('/api/')) { ollamaSays(ollama, req.url, raw ? JSON.parse(raw) : {}, res); return }
    // What the picker in the studio asks for.
    if (!raw && /\/models(\?|$)/.test(req.url)) { res.end(JSON.stringify({ data: (ollama ? Object.keys(ollama.models) : ['claude-opus-5-6', 'scripted']).map(id => ({ id })) })); return }
    if (!raw) { res.writeHead(404).end('{}'); return }
    const body = JSON.parse(raw)
    const anthropic = /\/messages(\?|$)/.test(req.url)
    if (req.url.includes('count_tokens')) { res.end('{"input_tokens":10}'); return }
    seen.push({ url: req.url, headers: req.headers, body })
    // Claude Code asks small things of its own, without our tools; they aren't part of the script.
    const aside = anthropic && body.stream && !body.tools?.some(t => t.name.startsWith('mcp__'))
    const next = aside ? { text: 'ok' } : script.shift()
    if (!next) { res.writeHead(400).end(JSON.stringify({ error: { message: 'the script is over' } })); return }
    if (next.hang) return
    if (next.hold) await next.hold
    if (next.wait) await new Promise(r => setTimeout(r, next.wait))
    if (next.status) { res.writeHead(next.status).end(JSON.stringify({ error: { message: next.message ?? '' } })); return }
    const card = ollama?.models[body.model]
    if (ollama && !card) { res.writeHead(404).end(JSON.stringify({ error: { message: `model '${body.model}' not found`, type: 'not_found_error' } })); return }
    if (card && !card.capabilities.includes('vision') && raw.includes('"image_url"')) { res.writeHead(400).end(JSON.stringify({ error: { message: 'Multimodal data provided, but model does not support multimodal requests.' } })); return }
    const tokens = !ollama ? 10 : raw.length / 3.25 > ollama.context ? ollama.context / 2 + 2 : Math.round(raw.length / 3.25)
    const id = 'call_' + seen.length
    res.setHeader('content-type', 'application/json')
    if (anthropic) {
      const content = [{ type: 'thinking', thinking: '', signature: 'sig-' + seen.length }]
      if (next.text) content.push({ type: 'text', text: next.text })
      if (next.tool) content.push({ type: 'tool_use', id, name: next.tool, input: next.input ?? {} })
      if (body.stream) { stream(res, body.model, content, next.tool ? 'tool_use' : 'end_turn'); return }
      res.end(JSON.stringify({ role: 'assistant', content, stop_reason: next.tool ? 'tool_use' : 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }))
    } else if (req.url.endsWith('/responses')) {
      responses(res, 'resp_' + seen.length, id, next)
    } else {
      const message = { role: 'assistant', content: next.text ?? null }
      if (next.tool) message.tool_calls = [{ id, type: 'function', function: { name: next.tool, arguments: JSON.stringify(next.input ?? {}) } }]
      res.end(JSON.stringify({ choices: [{ finish_reason: next.cut ? 'length' : next.tool ? 'tool_calls' : 'stop', message }], usage: 'usage' in next ? next.usage : { prompt_tokens: tokens, completion_tokens: 5 } }))
    }
  })
  return new Promise(done => server.listen(0, '127.0.0.1', () => done({ url: `http://127.0.0.1:${server.address().port}`, seen, script, close: () => { server.closeAllConnections(); server.close() } })))
}

function ollamaSays(o, url, body, res) {
  o.calls?.push(url)
  const say = (status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
  const card = o.models[body.model]
  if (url === '/api/version') return say(200, { version: '0.40.26' })
  if (url === '/api/tags') return say(200, { models: Object.keys(o.models).map(name => ({ name, model: name })) })
  if (url === '/api/ps') return say(200, { models: o.loaded ? [{ name: o.loaded, model: o.loaded, context_length: o.context }] : [] })
  if (!card) return say(404, { error: `model '${body.model}' not found` })
  if (url === '/api/show') return say(200, { capabilities: card.capabilities, model_info: { 'general.architecture': 'qwen2', 'qwen2.context_length': card.most ?? 32768 } })
  o.loaded = body.model
  say(200, { model: body.model, response: '', done: true, done_reason: 'load' })
}

function stream(res, model, content, stop) {
  res.setHeader('content-type', 'text/event-stream')
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
  send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } })
  content.filter(b => b.type !== 'thinking').forEach((b, index) => {
    send('content_block_start', { index, content_block: b.type === 'text' ? { type: 'text', text: '' } : { ...b, input: {} } })
    send('content_block_delta', { index, delta: b.type === 'text' ? { type: 'text_delta', text: b.text } : { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } })
    send('content_block_stop', { index })
  })
  send('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } })
  send('message_stop', {})
  res.end()
}

// OpenAI's Responses format, which Codex speaks. `code` is a script for its own tool `exec`.
function responses(res, response, call_id, { text, tool, namespace, input, code }) {
  const item = code ? { type: 'custom_tool_call', id: 'ctc_' + call_id, call_id, name: 'exec', input: code }
    : tool ? { type: 'function_call', id: 'fc_' + call_id, call_id, name: tool, namespace, arguments: JSON.stringify(input ?? {}) }
    : { type: 'message', id: 'msg_' + call_id, role: 'assistant', content: [{ type: 'output_text', text }] }
  res.setHeader('content-type', 'text/event-stream')
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
  send('response.created', { response: { id: response } })
  send('response.output_item.done', { output_index: 0, item })
  send('response.completed', { response: { id: response, usage: { input_tokens: 10, input_tokens_details: null, output_tokens: 5, output_tokens_details: null, total_tokens: 15 } } })
  res.end()
}
