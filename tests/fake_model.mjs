// A stand-in for a model provider: it plays scripted answers in three wire formats and records what
// it was sent. It proves the harness, not the quality of any model.
// In the Lab: never, because it is a part of other suites
import { createServer } from 'node:http'

export function fakeModel(script) {
  const seen = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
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
    if (next.wait) await new Promise(r => setTimeout(r, next.wait))
    if (next.status) { res.writeHead(next.status).end(JSON.stringify({ error: { message: next.message ?? '' } })); return }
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
      res.end(JSON.stringify({ choices: [{ finish_reason: next.tool ? 'tool_calls' : 'stop', message }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
    }
  })
  return new Promise(done => server.listen(0, '127.0.0.1', () => done({ url: `http://127.0.0.1:${server.address().port}`, seen, script, close: () => { server.closeAllConnections(); server.close() } })))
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
