// Runs the real program against a scripted model: building, repairing, planning, stopping, restoring
// and exporting, and the limits that keep other sites, project code and the model where they belong.
//   node tests/harness.mjs
// In the Lab: after every change
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync, existsSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { blood, cleanUp, freePort } from './suite.mjs'

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-test-'))
const KEY = 'sk-test-do-not-leak-4711'
const counter = readFileSync(join(root, 'starter/app/app.blood'), 'utf8')
  .replace('"Untitled"', '"Counter"').replace('A blank page', 'Counter')
const steps = [
  // 1. A build that breaks first, tries to leave app/, and is repaired after the proof fails.
  { tool: 'write_file', input: { path: 'web/web.blood', content: 'namespace web' } },
  { tool: 'write_file', input: { path: 'app/app.blood', content: counter.replace('m.started = true', 'm.missing = true') } },
  { text: 'Done.' },
  { tool: 'write_file', input: { path: 'app/app.blood', content: counter } },
  { text: 'Your counter is ready.' },
  // 2. A plan, in which a write is refused.
  { tool: 'write_file', input: { path: 'app/app.blood', content: 'x' } },
  { text: '# Plan\n- Add a reset button' },
]
const model = await fakeModel(steps)
const port = await freePort()
const server = spawn(join(root, 'dist/lovablood'), [String(port)], {
  env: { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url, LOVABLOOD_ANTHROPIC_URL: model.url, ANTHROPIC_API_KEY: KEY },
  stdio: ['ignore', 'ignore', 'inherit'],
})
const at = `http://localhost:${port}`
const post = (path, body = '', headers = { 'x-lovablood': '1' }) => fetch(at + path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
const project = async id => (await fetch(`${at}/api/p/${id}`)).json()
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function finished(id, limit = 90) {
  for (let i = 0; i < limit * 5; i++) { const p = await project(id); if (!p.running) return p; await sleep(200) }
  throw new Error('the turn never finished')
}
const withHost = host => new Promise((ok, no) => request({ port, host: '127.0.0.1', path: '/api/home', headers: { host } }, r => { r.resume(); ok(r.statusCode) }).on('error', no).end())
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }

try {
  for (let i = 0; i < 50; i++) { try { await fetch(at + '/api/home'); break } catch { await sleep(100) } }
  let id, first

  await step('other sites and other hosts are refused', async () => {
    assert.equal(await withHost('evil.example'), 403)
    assert.equal((await post('/api/projects', { text: 'x' }, {})).status, 403)
    assert.equal((await fetch(at + '/preview/guess/seed/index.html')).status, 404)
    assert.ok(!(await (await fetch(at + '/api/home')).text()).includes(KEY))
  })

  await step('doctor tries the walls of a build, and says what is wrong with them', async () => {
    const bin = join(home, 'few-tools')
    mkdirSync(bin)
    for (const tool of ['git', 'curl', 'cp', 'perl', 'pgrep', 'which']) symlinkSync(execFileSync('which', [tool], { encoding: 'utf8' }).trim(), join(bin, tool))
    const doctor = PATH => { try { return [0, execFileSync(join(root, 'dist/lovablood'), ['doctor'], { env: { ...process.env, PATH }, encoding: 'utf8' })] } catch (e) { return [e.status, e.stdout] } }
    assert.deepEqual(doctor(process.env.PATH), [0, 'Everything is ready.\n'])
    assert.deepEqual(doctor(bin), [1, 'Lovablood needs bubblewrap (bwrap) to run app code safely. Install it with your package manager.\n'])
    // As in a container that covers parts of /proc: a sandbox starts there, but not with a /proc of its own.
    writeFileSync(join(bin, 'bwrap'), `#!/bin/sh
case " $* " in *" --proc "*) echo "bwrap: something before" >&2; echo "bwrap: Can't mount proc on /newroot/proc: Operation not permitted" >&2; exit 1 ;; esac
`)
    chmodSync(join(bin, 'bwrap'), 0o755)
    const [status, says] = doctor(bin)
    assert.equal(status, 1, says)
    assert.match(says, /is installed, but .*seccomp=unconfined.*systempaths=unconfined.* The error was: bwrap: Can't mount proc on \/newroot\/proc: Operation not permitted\n$/)
    assert.ok(!says.includes('something before'))
  })

  await step('a broken build is repaired before it becomes a version', async () => {
    const environments = new Set()
    const watch = setInterval(() => {
      for (const pid of readdirSync('/proc')) try {
        // Only this suite's own sandboxes. A process that is just starting still shows no environment.
        const command = /^\d+$/.test(pid) ? readFileSync(`/proc/${pid}/cmdline`, 'utf8') : ''
        if (!/^bwrap.*\/work/.test(command) || !command.includes(home)) continue
        const environment = readFileSync(`/proc/${pid}/environ`, 'utf8')
        if (environment) environments.add(environment)
      } catch {}
    }, 5)
    const made = await post('/api/projects', { mode: 'build', text: 'A counter', provider: 'local', model: 'scripted' })
    assert.equal(made.status, 200)
    id = await made.text()
    const p = await finished(id)
    clearInterval(watch)
    assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
    first = p.versions[1].sha
    assert.ok(p.events.some(e => e.kind === 'check' && !e.ok) && p.events.at(-2).kind === 'version')
    assert.match(model.seen[1].body.messages.at(-1).content, /Only .*app\//)
    assert.match(model.seen[3].body.messages.at(-1).content, /missing/)
    assert.ok(environments.size > 0 && [...environments].every(e => !e.includes(KEY) && e.includes('HOME=/tmp')))
    assert.match(execFileSync('git', ['-C', join(home, 'projects', id), 'log', '-1', '--format=%B'], { encoding: 'utf8' }), /Model: scripted/)
  })

  await step('a plan changes nothing', async () => {
    await post(`/api/p/${id}/ask`, { mode: 'plan', text: 'Add a reset', provider: 'local', model: 'scripted' })
    const p = await finished(id)
    assert.equal(p.versions.length, 2)
    assert.ok(p.events.some(e => e.kind === 'plan'))
    assert.match(model.seen.at(-1).body.messages.at(-1).content, /can't change files/)
    // Each request starts with everything the last one had: providers refuse edited histories.
    const all = model.seen.map(s => JSON.stringify(s.body.messages.slice(1)).slice(1, -1))
    for (let i = 1; i < all.length; i++) assert.ok(all[i].startsWith(all[i - 1]), 'history changed at request ' + i)
  })

  await step('the Anthropic format works, and a rate limit is waited out', async () => {
    model.script.push({ status: 429 }, { text: 'Looking.', tool: 'read_file', input: { path: 'app/app.blood' } }, { text: 'It counts.' })
    const from = model.seen.length
    await post(`/api/p/${id}/ask`, { mode: 'chat', text: 'What does it do?', provider: 'anthropic', model: 'claude-opus-5-6' })
    const p = await finished(id)
    assert.ok(p.events.some(e => e.text === 'It counts.'), JSON.stringify(p.events.slice(-4)))
    const last = model.seen.at(-1)
    assert.equal(model.seen.length - from, 3)
    assert.equal(last.headers['x-api-key'], KEY)
    assert.equal(last.body.messages[1].content[0].signature, 'sig-' + (from + 2))
    assert.equal(last.body.messages[2].content[0].type, 'tool_result')
    // grep answers 1 when nothing matches.
    assert.throws(() => execFileSync('grep', ['-rlF', KEY, join(home, 'projects')]), { status: 1 })
  })

  await step('stopping ends the work and keeps the last version', async () => {
    model.script.length = 0
    model.script.push({ tool: 'write_file', input: { path: 'app/app.blood', content: 'half' } }, { hang: true })
    await post(`/api/p/${id}/ask`, { mode: 'build', text: 'Something long', provider: 'local', model: 'scripted' })
    while (!(await project(id)).events.some(e => e.text === 'Wrote app/app.blood' && e.at > Date.now() - 5000)) await sleep(100)
    await post(`/api/p/${id}/stop`)
    assert.equal((await project(id)).running, false)
    assert.equal(readFileSync(join(home, 'projects', id, 'app/app.blood'), 'utf8'), counter)
  })

  await step('a number that another process has now is not taken for the work', async () => {
    writeFileSync(join(home, 'projects', id, '.lovablood/run'), String(process.pid))
    assert.equal((await project(id)).running, false)
    await post(`/api/p/${id}/stop`)
  })

  await step('a text edit needs no model, and a bad file is taken back', async () => {
    await post(`/api/p/${id}/ask`, { mode: 'text', old: 'Wake it up', new: 'Say "hi" for $5' })
    let p = await finished(id)
    assert.equal(p.versions.length, 3, JSON.stringify(p.events.slice(-4)))
    await post(`/api/p/${id}/ask`, { mode: 'file', pick: 'app/app.blood', new: 'namespace app' })
    p = await finished(id)
    assert.equal(p.versions.length, 3)
    assert.match(readFileSync(join(home, 'projects', id, 'app/app.blood'), 'utf8'), /Say \\"hi\\" for \$\$5/)
    assert.equal((await post(`/api/p/${id}/ask`, { mode: 'file', pick: 'web/web.blood', new: 'x' })).status, 409)
  })

  await step('an old version can be restored', async () => {
    assert.equal((await post(`/api/p/${id}/restore/${first}`)).status, 200)
    const p = await finished(id)
    assert.equal(p.versions.length, 4)
    assert.match(readFileSync(join(home, 'projects', id, 'app/app.blood'), 'utf8'), /"Untitled"/)
  })

  await step('the export builds and runs without Lovablood', async () => {
    const local = await freePort(), web = await freePort()
    const out = mkdtempSync(join(home, 'export-'))
    writeFileSync(join(out, 'app.tar.gz'), Buffer.from(await (await fetch(`${at}/api/p/${id}/export`)).arrayBuffer()))
    execFileSync('tar', ['xzf', 'app.tar.gz'], { cwd: out })
    const app = join(out, id)
    assert.ok(!existsSync(join(app, '.lovablood')))
    execFileSync('./build.sh', { cwd: app, env: { PATH: process.env.PATH, HOME: process.env.HOME, BLOOD: blood }, stdio: ['ignore', 'ignore', 'inherit'] })
    const run = spawn('./server', [String(local)], { cwd: join(app, 'dist'), stdio: 'ignore' })
    try {
      const own = `http://localhost:${local}`
      for (let i = 0; i < 50; i++) { try { await fetch(own); break } catch { await sleep(100) } }
      assert.match(await (await fetch(own)).text(), /A blank page/)
      assert.equal((await fetch(own + '/app.wasm')).headers.get('content-type'), 'application/wasm')
    } finally { run.kill() }
    const open = spawn('./server', ['--public'], { cwd: join(app, 'dist'), stdio: 'ignore', env: { PORT: String(web) } })
    try {
      const own = `http://localhost:${web}`
      for (let i = 0; i < 50; i++) { try { await fetch(own); break } catch { await sleep(100) } }
      assert.match(await (await fetch(own)).text(), /content="lovablood"/)
      const ask = (path, body) => fetch(own + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body })
      assert.equal((await ask('/_data/insert', '{"table":"a","row":"{}"}')).status, 404, 'an app that declares nothing kept something')
      assert.equal((await ask('/_files?name=a', 'x')).status, 401)
      assert.equal((await ask('/_manage', '{"op":"overview"}')).status, 403)
    } finally { open.kill() }
  })
  console.log('all passed')
} finally {
  await cleanUp(home, [server], model)
}
