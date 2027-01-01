// Runs a real, installed Codex through `codex exec`, connected to `lovablood mcp` as docs/agents.md says,
// against a scripted API on this computer. No real model takes part: the script decides what "the model"
// does, so this proves that the two programs understand each other, not that a model does.
// The whole way: an app, an edit that one of its own tests refuses, the fix, and an export that is then
// built and started without Lovablood.
// Its home folder is a new one, it has no sign-in, and its way to the internet is closed.
//   node tests/codex.mjs
// In the Lab: never, because it needs Codex itself
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { blood, cleanUp, freePort, toolchain } from './suite.mjs'

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-codex-'))
const put = (path, text) => { writeFileSync(join(home, path), text); chmodSync(join(home, path), 0o755) }
for (const d of ['.codex', '.local', '.local/bin', 'bin', 'work']) mkdirSync(join(home, d))
put('.local/bin/lovablood', `#!/bin/sh\nexec ${join(root, 'dist/lovablood')} "$@"\n`)
put('bin/gcloud', '#!/bin/sh\ncase "$*" in "config list"*) echo \'{"core":{"account":"someone@example.com","project":"my-shop-1"}}\' ;; *) echo "$*" >> "$HOME/deployed" ;; esac\n')
const env = {
  PATH: `${join(home, 'bin')}:${process.env.PATH}`, HOME: home, OPENAI_API_KEY: 'must-not-be-used',
  HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost',
}
const port = await freePort(), at = `http://localhost:${port}`

/// The part for Codex, word for word but for the person's folder and what this test has to set.
const documented = readFileSync(join(root, 'docs/agents.md'), 'utf8').match(/```toml\n(\[mcp_servers\.lovablood\][\s\S]*?)```/)[1].replaceAll('/Users/you', home)
const model = await fakeModel([])
writeFileSync(join(home, '.codex/config.toml'), `model_provider = "stand-in"
check_for_update_on_startup = false

[analytics]
enabled = false

[model_providers.stand-in]
name = "A stand-in on this computer"
base_url = "${model.url}/v1"
wire_api = "responses"

${documented}
[mcp_servers.lovablood.env]
LOVABLOOD_PORT = "${port}"
LOVABLOOD_TOOLCHAIN = "${toolchain}"
`)

let running, server
/// The studio that opened with Codex closes with it, a moment later.
async function closed() {
  for (let i = 0; i < 100; i++) { try { await fetch(at + '/api/home') } catch { return true } await new Promise(r => setTimeout(r, 100)) }
  return false
}
/// One `codex exec` that plays `script`. The answer has what "the model" was sent, call by call.
async function codex(name, script) {
  const from = model.seen.length
  model.script.push(...script)
  running = spawn('codex', ['exec', '--json', '--skip-git-repo-check', '--strict-config', '-m', name, 'Make me a counter with Lovablood'], { cwd: join(home, 'work'), env, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  running.stdout.on('data', d => out += d); running.stderr.on('data', d => out += d)
  const code = await new Promise(done => running.on('close', done))
  assert.ok(code === 0 && !model.script.length, out.slice(-6000))
  return { out, sent: model.seen.slice(from).map(s => s.body) }
}
/// What a tool answered to the call before request `n`: MCP's own result, as Codex hands it on.
function answered(sent, n) {
  const parts = sent[n].input.at(-1).output.map(p => p.text)
  assert.match(parts[0], /^Script completed/, parts.join('\n'))
  assert.ok(!parts[1].includes('truncated output'), 'Codex cut the answer: ' + parts[1].slice(0, 200))
  const r = JSON.parse(parts[1])
  return { ok: !r.isError, text: r.content[0].text }
}

try {
  const version = execFileSync('codex', ['--version'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  const direct = join(root, 'dist/lovablood')
  const listed = JSON.parse(execFileSync(direct, ['mcp'], { env, encoding: 'utf8', input: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n' })).result.tools

  // A model that Codex doesn't know gets every tool in full.
  let { sent } = await codex('unknown-model', [{ text: 'Hello.' }])
  const ours = sent[0].tools.find(t => t.name === 'mcp__lovablood')
  assert.ok(ours, 'no tools: ' + JSON.stringify(sent[0].tools.map(t => t.name)))
  const byName = (a, b) => a.name < b.name ? -1 : 1
  // Codex sorts the fields and gives an open object an empty list of them. Nothing else may differ.
  const plain = x => Array.isArray(x) ? x.map(plain) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k, v]) => k !== 'properties' || Object.keys(v).length).sort().map(([k, v]) => [k, plain(v)])) : x
  assert.deepEqual(ours.tools.map(t => [t.name, t.description, plain(t.parameters)]).sort(), listed.sort(byName).map(t => [t.name, t.description, plain(t.inputSchema)]))
  assert.match(ours.description, /call blood_guide[\s\S]*only start after the person allows them/)
  console.log(`ok  ${version} took the setup in docs/agents.md, with every tool, its description and its input`)

  // Codex's own models call tools from a script instead.
  const name = JSON.parse(execFileSync('codex', ['debug', 'models', '--bundled'], { env, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] })).models.find(m => m.visibility === 'list' && m.tool_mode === 'code_mode_only')?.slug
  assert.ok(name, 'this Codex has no model that calls tools from a script')
  const use = (tool, input = {}) => ({ code: `// @exec: {"yield_time_ms": 60000}\ntext(await tools.mcp__lovablood__${tool}(${JSON.stringify(input)}))` })
  const app = 'counter', path = 'app/app.blood'
  const counter = readFileSync(join(root, 'starter/app/app.blood'), 'utf8').replace('A blank page', 'Counter')
  const picture = { path: 'app/pictures/logo.png', base64: readFileSync(join(root, 'studio/web/duel.png')).toString('base64') }
  ;({ sent } = await codex(name, [
    use('blood_guide'),
    use('blood_guide', { topic: 'mistakes' }),
    use('create_app', { name: 'Counter' }),
    use('change_app', { app, summary: 'A counter', files: [{ path, content: counter.replace('m.started = true', 'm.missing = true') + 'fn wrong() -> u64 { "no" }\n' }, picture] }),
    use('change_app', { app, summary: 'A counter', files: [{ path, content: counter }] }),
    use('read_app', { app }),
    // An edit that compiles and does the wrong thing: only the app's own test can tell.
    use('change_app', { app, summary: 'Count the taps', files: [
      { path, old: 'started: bool = false', new: 'started: bool = false, taps: u64 = 0' },
      { path, old: 'm.started = true', new: '{ m.started = true; m.taps += 2 }' },
      { path, old: `if m.started { "It's alive." }`, new: 'if m.started { "Tapped ${m.taps} times." }' },
      { path: 'app/app_tests.blood', old: 'assert m.started', new: 'assert m.started\n    assert m.taps == 1' },
    ] }),
    use('change_app', { app, summary: 'Count the taps', files: [{ path, old: 'm.taps += 2', new: 'm.taps += 1' }] }),
    use('export_app', { app }),
    use('publish_app', { app, region: 'europe-west1' }),
    use('app_status', { app }),
    use('app_data', { app, op: 'delete-user', id: 'x' }),
    { text: 'Your counter is ready.' },
  ]))
  assert.match(JSON.stringify(sent[0].input), /mcp__lovablood: Lovablood builds web apps[^\n]*call blood_guide/)
  assert.match(answered(sent, 1).text, /What an app is[\s\S]*Blood language reference/)
  assert.ok(answered(sent, 2).ok)
  console.log(`ok  the whole guide fits into one answer for ${name}`)
  let r = answered(sent, 3)
  assert.ok(r.ok && /"counter"/.test(r.text), r.text)
  r = answered(sent, 4)
  assert.ok(!r.ok && /doesn't pass yet[\s\S]*app\.blood/.test(r.text), r.text)
  r = answered(sent, 5)
  assert.ok(r.ok && r.text.includes(`${at}/app/counter`), r.text)
  assert.match(answered(sent, 6).text, /app\/pictures\/logo\.png/)
  assert.match(execFileSync('git', ['-C', join(home, 'Lovablood/counter'), 'log', '-1', '--format=%B'], { encoding: 'utf8' }), /Model: Codex/)
  console.log('ok  it made an app with a picture, read a failure and sent only the fix')
  r = answered(sent, 7)
  assert.ok(!r.ok && /doesn't pass yet[\s\S]*Tests failed[\s\S]*app_tests\.blood:8[\s\S]*2 != 1/.test(r.text), r.text)
  r = answered(sent, 8)
  assert.ok(r.ok && /Passed types, tests and build/.test(r.text), r.text)
  console.log('ok  it edited the app, and a wrong number was caught by the app\'s own test and fixed')
  r = answered(sent, 9)
  const file = r.text.match(/the file (\S+\.tar\.gz)\./)?.[1]
  assert.ok(r.ok && file && r.text.includes(`${at}/api/p/counter/export`), r.text)
  const out = join(home, 'elsewhere'), own = join(out, 'counter')
  mkdirSync(out)
  // Codex has ended, and Lovablood with it. What is left is the file, the compiler and the system.
  assert.ok(await closed(), 'the studio outlived Codex')
  execFileSync('tar', ['xzf', file, '-C', out])
  assert.ok(!existsSync(join(own, '.lovablood')))
  const alone = { PATH: process.env.PATH, HOME: process.env.HOME, BLOOD: blood, BLOOD_TOOLCHAIN: 'local' }
  const said = execFileSync('./build.sh', { cwd: own, env: alone, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  assert.match(said, /Start it with/)
  const own_port = await freePort(), own_at = `http://localhost:${own_port}`
  server = spawn('./server', [String(own_port)], { cwd: join(own, 'dist'), env: { PATH: process.env.PATH }, stdio: 'ignore' })
  let page = ''
  for (let i = 0; i < 50 && !page; i++) { try { page = await (await fetch(own_at)).text() } catch { await new Promise(r => setTimeout(r, 100)) } }
  assert.match(page, /Counter/)
  const wasm = Buffer.from(await (await fetch(own_at + '/app.wasm')).arrayBuffer())
  assert.ok(WebAssembly.validate(wasm) && wasm.includes('Tapped '), 'the exported app is not the edited one')
  assert.equal((await fetch(own_at + '/pictures/logo.png')).status, 200)
  console.log('ok  the export, unpacked elsewhere, passes its tests, builds and starts without Lovablood')
  r = answered(sent, 10)
  assert.ok(r.ok && /waits for the person/.test(r.text), r.text)
  const s = JSON.parse(answered(sent, 11).text)
  assert.match(s.waiting_for_the_person.join(), /^Codex wants to publish this app/)
  assert.deepEqual([s.live, s.working, s.versions.length], ['', false, 3])
  assert.throws(() => readFileSync(join(home, 'deployed')), /ENOENT/)
  console.log('ok  Publish came back as waiting for the person, not as an error, and nothing was published')
  r = answered(sent, 12)
  assert.ok(!r.ok && /approval/.test(r.text), r.text)
  console.log('ok  Codex keeps app_data for a person to allow, and says so')
} finally { running?.kill('SIGKILL'); await closed(); await cleanUp(home, [running, server], model) }
