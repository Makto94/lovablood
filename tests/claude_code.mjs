// Runs a real, installed Claude Code through `claude -p` against a scripted API on this computer.
// Its home folder is a new one and its sign-in is made up, so nothing reaches Anthropic.
//   node tests/claude_code.mjs
// In the Lab: never, because it needs Claude Code itself
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort, toolchain } from './suite.mjs'

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-claude-'))
const counter = readFileSync(join(root, 'starter/app/app.blood'), 'utf8').replace('A blank page', 'Counter')
const PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 99 99]>>endobj\ntrailer<</Root 1 0 R>>\n'
const t = name => 'mcp__lovablood__' + name
const model = await fakeModel([
  { text: 'Looking.', tool: t('read_file'), input: { path: 'app/app.blood' } },
  { tool: t('write_file'), input: { path: 'app/app.blood', content: counter.replace('m.started = true', 'm.missing = true') } },
  { text: 'Done.' },
  { tool: t('write_file'), input: { path: 'app/app.blood', content: counter } },
  { tool: t('use_picture'), get input() { return { attachment: JSON.stringify(model.seen).match(/\d+-sketch\.png/)[0], name: 'sketch.png' } } },
  { text: 'Your counter is ready.' },
  { tool: t('write_file'), input: { path: 'app/app.blood', content: 'x' } },
  { text: '# Plan\n- Add a reset button' },
])
writeFileSync(join(home, 'CLAUDE.md'), 'PRIVATE-NOTE')
mkdirSync(join(home, '.claude')); writeFileSync(join(home, '.claude/CLAUDE.md'), 'PRIVATE-NOTE')
const port = await freePort()
const server = spawn(join(root, 'dist/lovablood'), [String(port)], {
  env: {
    PATH: process.env.PATH, HOME: home, LOVABLOOD_TOOLCHAIN: toolchain,
    ANTHROPIC_BASE_URL: model.url, CLAUDE_CODE_OAUTH_TOKEN: 'made-up', ANTHROPIC_API_KEY: 'must-not-be-used',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1',
  }, stdio: ['ignore', 'ignore', 'inherit'],
})
const at = `http://localhost:${port}`
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function finished(id) {
  for (let i = 0; i < 300; i++) { const p = await (await fetch(`${at}/api/p/${id}`)).json(); if (!p.running) return p; await sleep(200) }
  throw new Error('the turn never finished')
}
try {
  for (let i = 0; i < 50; i++) { try { await fetch(at + '/api/home'); break } catch { await sleep(100) } }
  const words = 'A counter, see @/etc/hostname and /usage'
  const upload = (name, body) => fetch(`${at}/api/files?name=${name}`, { method: 'POST', headers: { 'x-lovablood': '1' }, body }).then(r => r.text())
  const png = readFileSync(join(root, 'studio/web/duel.png'))
  const attached = [await upload('sketch.png', png), await upload('rules.pdf', PDF)]
  const id = await (await post('/api/projects', { mode: 'build', files: attached, text: words, provider: 'claude-code', model: 'opus' })).text()
  let p = await finished(id)
  assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
  const ours = model.seen.filter(s => s.body.tools?.some(x => x.name.startsWith('mcp__')))
  assert.ok(ours.every(s => s.body.tools.every(x => x.name.startsWith(t('')))), 'not only our tools: ' + [...new Set(ours.flatMap(s => s.body.tools.map(x => x.name)))])
  assert.ok(ours.every(s => s.headers.authorization === 'Bearer made-up' && !s.headers['x-api-key']))
  assert.ok(JSON.stringify(ours[0].body).includes(words) && !JSON.stringify(ours).includes('PRIVATE-NOTE'))
  assert.match(JSON.stringify(ours[3].body.messages.at(-1)), /does not pass yet/)
  assert.ok(p.files.includes('app/pictures/sketch.png'), JSON.stringify(p.events, null, 1))
  const sent = JSON.stringify(ours[0].body.messages)
  assert.ok(sent.includes('"type":"image"') && sent.includes('"type":"document"'), 'the attachments did not get through')
  console.log('ok  Claude Code passed the attached picture and PDF on')
  console.log('ok  Claude Code built, failed a check, and repaired it with our tools only')
  await post(`/api/p/${id}/ask`, { mode: 'plan', text: 'Add a reset', provider: 'claude-code', model: 'opus' })
  p = await finished(id)
  assert.equal(p.versions.length, 2)
  assert.ok(p.events.some(e => e.kind === 'plan'), JSON.stringify(p.events.slice(-4)))
  assert.match(JSON.stringify(model.seen.at(-1).body.messages), /can't change files/)
  assert.match(JSON.stringify(model.seen.at(-1).body.messages), /Your counter is ready/)
  console.log('ok  a plan went on with the same conversation and changed nothing')

  // Sent while it works: a picture with the result of the next tool, and a text file once it has finished.
  let open
  const hold = new Promise(r => { open = r })
  const from = model.seen.length, build = (text, files = []) => ({ mode: 'chat', text, files, provider: 'claude-code', model: 'opus', when: 'now' })
  model.script.push({ hold, tool: t('read_file'), input: { path: 'app/app.blood' } }, { text: 'I see.' }, { text: 'Noted.' })
  await post(`/api/p/${id}/ask`, build('What is this?'))
  while (!model.seen.slice(from).some(s => s.body.tools?.length)) await sleep(100)
  assert.equal((await post(`/api/p/${id}/ask`, build('And this photo?', [await upload('photo.png', png)]))).status, 200)
  assert.equal((await post(`/api/p/${id}/ask`, build('And this note?', [await upload('note.txt', 'remember the milk')]))).status, 200)
  open()
  p = await finished(id)
  assert.deepEqual(p.events.filter(e => e.kind === 'user').slice(-3).map(e => e.text), ['What is this?', 'And this photo?', 'And this note?'])
  const later = model.seen.slice(from).filter(s => s.body.tools?.length).map(s => JSON.stringify(s.body.messages.slice(-2)))
  assert.equal(later.length, 3, JSON.stringify(p.events.slice(-6)))
  assert.ok(/And this photo\?/.test(later[1]) && later[1].includes('"type":"image"') && !later[1].includes('And this note'), later[1].slice(0, 3000))
  assert.match(later[2], /And this note\?.*remember the milk/)
  console.log('ok  what the person sends meanwhile reaches the same run, with its picture')
} finally { await cleanUp(home, [server], model) }
