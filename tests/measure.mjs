// scripts/measure.mjs against a scripted model: the table it writes, the question before it spends
// anything, and how it ends. When Claude Code is installed, one app is also built through the real one.
//   node tests/measure.mjs
// In the Lab: after a change to scripts/measure.mjs
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-measure-'))
const KEY = 'sk-test-do-not-leak-4713'
const good = readFileSync(join(root, 'starter/app/app.blood'), 'utf8').replace('A blank page', 'Tips')
const bad = good.replace('m.started = true', 'm.missing = true')
const write = (content, name = 'write_file') => ({ tool: name, input: { path: 'app/app.blood', content } })
const model = await fakeModel([])
const port = await freePort()
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_HOME: join(home, 'projects'), LOVABLOOD_PORT: String(port) }
const server = spawn(join(root, 'dist/lovablood'), [String(port)], {
  env: { ...env, LOVABLOOD_LOCAL_URL: model.url, ANTHROPIC_BASE_URL: model.url, CLAUDE_CODE_OAUTH_TOKEN: 'made-up', ANTHROPIC_API_KEY: KEY, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' },
  stdio: ['ignore', 'ignore', 'inherit'],
})
const started = [server]
const at = `http://localhost:${port}`
const sleep = ms => new Promise(r => setTimeout(r, ms))
const until = async (what, test) => { for (let i = 0; i < 300; i++) { if (await test()) return; await sleep(200) } assert.fail('waited too long: ' + what) }
const projects = async () => (await (await fetch(at + '/api/home')).json()).projects.map(p => p.id)

function measure(args, said = '') {
  const child = spawn(process.execPath, [join(root, 'scripts/measure.mjs'), ...args], { env, cwd: home })
  started.push(child)
  let text = ''
  for (const s of [child.stdout, child.stderr]) s.on('data', d => { text += d })
  child.stdin.end(said)
  return { child, ended: new Promise(r => child.on('close', code => r({ code, text }))) }
}
/// Runs it to its end and reads the file: one object for each row, and the last line.
async function table(name, args, ...script) {
  model.script.splice(0, Infinity, ...script)
  const file = join(home, name)
  const { code, text } = await measure([...args, '--out', file, '--yes']).ended
  assert.ok(existsSync(file), text)
  const all = readFileSync(file, 'utf8')
  const lines = all.trim().split('\n'), cells = l => l.slice(2, -2).split(' | ')
  const head = lines.findIndex(l => l.startsWith('| Request '))
  const rows = lines.slice(head + 2).filter(l => l.startsWith('|')).map(l => Object.fromEntries(cells(lines[head]).map((k, i) => [k, cells(l)[i]])))
  return { code, text, all, rows, last: lines.at(-1) }
}
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }

try {
  await until('the server', () => fetch(at).then(() => true, () => false))

  await step('it says that it uses tokens, and without a yes it starts nothing', async () => {
    for (const said of ['', 'no\n']) {
      const r = await measure(['local', 'scripted'], said).ended
      assert.equal(r.code, 1)
      assert.match(r.text, /builds 10 apps with scripted through Local model[^]*uses your own tokens[^]*Nothing was started/)
    }
    assert.deepEqual([model.seen.length, await projects()], [0, []])
    for (const [args, why] of [[['nobody'], /no provider nobody/], [['local'], /Name the Local model/], [['openai', 'x'], /needs a key/], [['local', 'x', '--only', 'tips'], /no request called tips/], [['local', 'x', '--minutes', 'soon'], /above 0/], [['local', 'x', '--key', 'y'], /Unknown option/]]) {
      const r = await measure([...args, '--yes']).ended
      assert.equal(r.code, 2, r.text); assert.match(r.text, why)
    }
    assert.deepEqual([model.seen.length, await projects()], [0, []])
  })

  await step('the list is fixed, and the ordinary checks never run it', async () => {
    const list = spawnSync(process.execPath, [join(root, 'scripts/measure.mjs'), '--list'], { encoding: 'utf8' }).stdout
    assert.equal(list.match(/^\S+$/gm).length, 10)
    assert.match(list, /^tip-calculator\n[^]*\nrecipe-club\n.*sign up.*table of their own/)
    for (const f of ['check.sh', 'build.sh', 'compile.sh', 'pack.sh']) assert.ok(!readFileSync(join(root, 'scripts', f), 'utf8').includes('scripts/measure'), f + ' would spend tokens')
  })

  await step('one app is repaired and passes, one never passes, one changes nothing', async () => {
    const r = await table('three.md', ['local', 'scripted', '--only', 'tip-calculator,quiz,guest-book'],
      write(bad), { text: 'Done.' }, write(good), { text: 'Ready.' },
      write(bad), ...Array(7).fill({ text: 'Done.' }),
      { text: 'I would rather not.' })
    assert.equal(r.code, 0, r.text)
    assert.match(r.all, /^### \d{4}-\d\d-\d\d, scripted through Local model\n/)
    const [tip, quiz, guests] = r.rows
    assert.deepEqual([tip.Request, tip['Passed the checks'], tip.Repairs, tip['Tokens in'], tip['Tokens out'], tip['Does what was asked'], tip['What went wrong']], ['tip-calculator', 'yes', '1', '40', '20', 'not judged yet', ''])
    assert.deepEqual([quiz.Request, quiz['Passed the checks'], quiz.Repairs, quiz['Tokens in'], quiz['Tokens out'], quiz['Does what was asked']], ['quiz', 'no', '6', '80', '40', 'no app'])
    assert.match(quiz['What went wrong'], /never passed its checks/)
    assert.deepEqual([guests['Passed the checks'], guests.Repairs, guests['Tokens in']], ['no', '0', '10'])
    assert.match(guests['What went wrong'], /without a change/)
    for (const row of r.rows) assert.match(row.Time, /^\d+:\d\d$/)
    assert.equal(r.last, '1 of 3 passed the checks.')
    // Each began from nothing, with the words of the list, and is still there to look at.
    const kept = await projects()
    assert.deepEqual(r.rows.map(x => x.Project).sort(), kept.sort())
    assert.match(JSON.stringify(model.seen[0].body.messages.at(-1)), /Make a tip calculator/)
    assert.match(readFileSync(join(home, 'projects', quiz.Project, '.lovablood/last-attempt.patch'), 'utf8'), /missing/)
    assert.ok(!(r.all + r.text).includes(KEY))
    // The verdict that someone wrote into a table is never lost to a second run.
    const again = await measure(['local', 'scripted', '--out', join(home, 'three.md'), '--yes']).ended
    assert.equal(again.code, 2); assert.match(again.text, /is there already/)
    assert.equal(readFileSync(join(home, 'three.md'), 'utf8'), r.all)
  })

  await step('a model that never answers ends the run, and does not count as a failed app', async () => {
    const seen = model.seen.length
    const r = await table('refused.md', ['local', 'scripted', '--only', 'tip-calculator,quiz,guest-book'], write(good), { text: 'Ready.' }, { status: 401, message: 'no such key' })
    assert.equal(r.code, 1)
    assert.match(r.text, /refused the key/)
    assert.equal(r.rows.length, 1)
    assert.match(r.last, /^1 of 1 passed the checks\. 2 of the 3 requests were not measured\. .*quiz/)
    assert.equal(model.seen.length, seen + 3, 'it went on asking')
  })

  await step('an app takes no longer than its limit, and Ctrl-C stops the work too', async () => {
    const r = await table('slow.md', ['local', 'scripted', '--only', 'tip-calculator', '--minutes', '0.05'], write(good), { hang: true })
    assert.equal(r.code, 0, r.text)
    assert.deepEqual([r.rows[0]['Passed the checks'], r.rows[0]['Tokens in']], ['no', 'unknown'])
    assert.match(r.rows[0]['What went wrong'], /Stopped after 0\.05 minutes/)

    model.script.splice(0, Infinity, write(good), { hang: true })
    const seen = model.seen.length
    const { child, ended } = measure(['local', 'scripted', '--only', 'tip-calculator,quiz', '--out', join(home, 'ended.md'), '--yes'])
    await until('the model', () => model.seen.length === seen + 2)
    child.kill('SIGINT')
    assert.equal((await ended).code, 1)
    assert.match(readFileSync(join(home, 'ended.md'), 'utf8'), /0 of 0 passed the checks\. 2 of the 2 requests were not measured/)
    for (const id of await projects()) assert.equal((await (await fetch(`${at}/api/p/${id}`)).json()).running, false, id)
    assert.equal(model.seen.length, seen + 2)
  })

  if (spawnSync('sh', ['-c', 'command -v claude']).status !== 0) console.log('skipped: Claude Code is not installed')
  else await step('it works with a Claude Code sign-in instead of a key', async () => {
    const seen = model.seen.length
    const r = await table('claude.md', ['claude-code', '--only', 'tip-calculator'], write(bad, 'mcp__lovablood__write_file'), { text: 'Done.' }, write(good, 'mcp__lovablood__write_file'), { text: 'Ready.' })
    assert.equal(r.code, 0, r.text)
    assert.match(r.all, /opus through Claude Code/)
    assert.deepEqual([r.rows[0]['Passed the checks'], r.rows[0].Repairs], ['yes', '1'])
    assert.match(r.rows[0]['Tokens in'], /^\d+ \(\d+ of them from the cache\)$/)
    assert.match(r.rows[0]['Tokens out'], /^\d+$/)
    assert.ok(model.seen.slice(seen).every(s => s.headers.authorization === 'Bearer made-up' && !s.headers['x-api-key']))
  })
} finally { await cleanUp(home, started, model) }
