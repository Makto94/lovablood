// scripts/measure.mjs against a scripted model: the report it writes, the question before it spends anything, its budget,
// and how it ends. The checks of the finished apps have a suite of their own, tests/acceptance.mjs. When Claude Code is installed, one app is also built through the real one.
//   node tests/measure.mjs
// In the Lab: after a change to scripts/measure, scripts/report, scripts/acceptance, cli/spent
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { costOf, whereFrom } from '../scripts/report.mjs'
import { cleanUp, freePort } from './suite.mjs'

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-measure-'))
const KEY = 'sk-test-do-not-leak-4713'
const good = readFileSync(join(root, 'starter/app/app.blood'), 'utf8').replace('A blank page', 'Tips')
const bad = good.replace('m.started = true', 'm.missing = true')
const tips = readFileSync(join(root, 'tests/measured/tip-calculator.blood'), 'utf8')
const blank = { tool: 'write_file', input: { path: 'app/app_tests.blood', content: 'namespace app\n\ntest "it has a title" { assert TITLE.len() > 0 }\n' } }
const write = (content, name = 'write_file') => ({ tool: name, input: { path: 'app/app.blood', content } })
const model = await fakeModel([])
const port = await freePort()
// Playwright looks for its browsers in the home folder, and this suite has an empty one.
const { chromium } = createRequire(import.meta.url)('playwright')
const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? chromium.executablePath().replace(/\/chromium-\d+\/.*/, '')
const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsers, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_HOME: join(home, 'projects'), LOVABLOOD_PORT: String(port) }
const server = spawn(join(root, 'dist/lovablood'), [String(port)], {
  env: { ...env, LOVABLOOD_LOCAL_URL: model.url, LOVABLOOD_ANTHROPIC_URL: model.url, LOVABLOOD_GEMINI_URL: 'https://models.invalid/v1', GEMINI_API_KEY: KEY, ANTHROPIC_BASE_URL: model.url, CLAUDE_CODE_OAUTH_TOKEN: 'made-up', ANTHROPIC_API_KEY: KEY, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' },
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
  const head = lines.findIndex(l => l.startsWith('| Request ')), run = JSON.parse(readFileSync(file.replace(/md$/, 'json'), 'utf8'))
  const rows = lines.slice(head + 2, lines.indexOf('', head)).filter(l => l.startsWith('|')).map(l => Object.fromEntries(cells(lines[head]).map((k, i) => [k, cells(l)[i]])))
  return { code, text, all, rows, run, file }
}
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }

try {
  await until('the server', () => fetch(at).then(() => true, () => false))

  await step('it says that it uses tokens, and without a yes it starts nothing', async () => {
    for (const said of ['', 'no\n']) {
      const r = await measure(['local', 'scripted'], said).ended
      assert.equal(r.code, 1, r.text)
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
    assert.match(r.all, /^# \d{4}-\d\d-\d\d, scripted through Local model\n/)
    const [tip, quiz, guests] = r.rows, V = "A person's verdict", OWN = "Lovablood's own checks"
    assert.deepEqual([tip.Request, tip[OWN], tip.Repairs, tip['Tokens in'], tip['Tokens out'], tip[V], tip['What went wrong']], ['tip-calculator', 'passed', '1', '40', '20', 'not judged yet', ''])
    // It passed every check of its own and isn't a tip calculator. Nothing is claimed about it.
    assert.match(tip['Independent check'], /^couldn't be judged: No field for the bill/)
    assert.deepEqual([quiz.Request, quiz[OWN], quiz.Repairs, quiz['Tokens in'], quiz['Tokens out'], quiz[V], quiz['Independent check']], ['quiz', 'not passed', '6', '80', '40', 'no app', 'no app'])
    assert.match(quiz['What went wrong'], /never passed its checks/)
    assert.deepEqual([guests[OWN], guests.Repairs, guests['Tokens in']], ['not passed', '0', '10'])
    assert.match(guests['What went wrong'], /without a change/)
    assert.ok(r.run.rows[1].checks.some(c => !c.ok) && r.run.rows[1].checks.length >= 7, 'the compiler checks are not in the JSON')
    assert.deepEqual(r.run.models, [])
    for (const row of r.rows) assert.match(row.Time, /^\d+:\d\d$/)
    assert.match(r.all, /\*\*0 of 3 do what was asked\*\*, 2 don't, and 1 couldn't be judged\.[^]*\n1 of 3 passed Lovablood's own checks/)
    // Nobody had to say that this isn't real. Without prices there is no cost, and never one of 0.
    assert.match(r.all, /\*\*This is not a real run\.\*\*/)
    assert.ok(r.rows.every(x => x['Who answered'] === 'stand-in' && x.Cost === 'unknown') && r.run.rows.every(x => x.cost === null && x.kind === 'stand-in'))
    assert.match(r.all, /Cost: unknown\./)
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
    assert.match(r.run.ended, /^2 of the 3 requests were not measured\. .*quiz/)
    assert.equal(model.seen.length, seen + 3, 'it went on asking')
  })

  await step('an app takes no longer than its limit, and Ctrl-C stops the work too', async () => {
    const r = await table('slow.md', ['local', 'scripted', '--only', 'tip-calculator', '--minutes', '0.05'], write(good), { hang: true })
    assert.equal(r.code, 0, r.text)
    assert.deepEqual([r.rows[0]["Lovablood's own checks"], r.rows[0]['Tokens in']], ['not passed', 'at least 10'])
    assert.match(r.rows[0]['What went wrong'], /Stopped after 0\.05 minutes/)

    model.script.splice(0, Infinity, write(good), { hang: true })
    const seen = model.seen.length
    const { child, ended } = measure(['local', 'scripted', '--only', 'tip-calculator,quiz', '--out', join(home, 'ended.md'), '--yes'])
    await until('the model', () => model.seen.length === seen + 2)
    child.kill('SIGINT')
    assert.equal((await ended).code, 1)
    assert.match(readFileSync(join(home, 'ended.md'), 'utf8'), /0 of 0 do what was asked[^]*2 of the 2 requests were not measured/)
    for (const id of await projects()) assert.equal((await (await fetch(`${at}/api/p/${id}`)).json()).running, false, id)
    assert.equal(model.seen.length, seen + 2)
  })

  await step('a right app works, one that compiles and is wrong does not, and a person has the last word', async () => {
    const seen = model.seen.length
    const wrong = tips.replace('each_of(bill + tip, people)', 'each_of(bill, people)')
    const r = await table('right.md', ['local', 'scripted', '--only', 'tip-calculator', '--price-in', '2', '--price-out', '10'], blank, write(tips), { text: 'Ready.' })
    assert.equal(r.code, 0, r.text)
    assert.equal(r.rows[0]['Independent check'], 'works'); assert.ok(r.run.rows[0].check.did.length > 1)
    // 30 tokens in and 15 out.
    assert.ok(Math.abs(r.run.rows[0].cost - 0.00021) < 1e-9, String(r.run.rows[0].cost))
    const w = await table('wrong.md', ['local', 'scripted', '--only', 'tip-calculator'], blank, write(wrong), { text: 'Ready.' })
    assert.deepEqual([w.rows[0]["Lovablood's own checks"], w.rows[0].Repairs], ['passed', '0'])
    assert.match(w.rows[0]['Independent check'], /^doesn't work: .*each person pays should be 32\.20/)
    assert.match(w.text, /tip-calculator: doesn't do what was asked/)
    assert.match(w.all, /\*\*0 of 1 do what was asked\*\*/)
    writeFileSync(w.file, w.all.replace('not judged yet', 'yes, good enough \\| for me'))
    for (let i = 0; i < 2; i++) assert.match(spawnSync(process.execPath, [join(root, 'scripts/measure.mjs'), '--count', w.file], { encoding: 'utf8' }).stdout, /\*\*1 of 1 do what was asked\*\*.* A person judged 1/)
    assert.ok(readFileSync(w.file, 'utf8').includes('| yes, good enough \\| for me |'))
    assert.deepEqual(JSON.parse(readFileSync(w.file.replace(/md$/, 'json'), 'utf8')).rows[0].verdict, { works: true, words: 'good enough | for me' })
    // The model never hears of what the check does, and the check left nothing in the project.
    const sent = JSON.stringify(model.seen.slice(seen).map(s => s.body))
    for (const secret of ['96.60', '32.20', '68.88']) assert.ok(!sent.includes(secret), secret)
    const again = spawnSync(process.execPath, [join(root, 'scripts/measure.mjs'), '--check', 'tip-calculator', r.rows[0].Project], { env, encoding: 'utf8' })
    assert.match(again.stdout, /^works\n  right: /)
  })

  await step('a budget stops the running app, and the next one before it begins', async () => {
    // Each answer has 10 tokens in and 5 out.
    const slow = () => ({ ...write(good), wait: 1500 })
    let seen = model.seen.length
    const r = await table('running.md', ['local', 'scripted', '--only', 'tip-calculator,quiz', '--budget', '25'], slow(), slow(), slow(), slow(), slow(), { text: 'Ready.' })
    assert.equal(r.code, 1)
    assert.ok(model.seen.length - seen <= 3, 'it went on after the budget was used up')
    assert.match(r.rows[0]['What went wrong'], /budget of 25 tokens is used up/)
    assert.equal(r.rows[0]['Tokens in'], 'at least 20')
    assert.match(r.all, /0 of 0 do what was asked[^]*1 app had to stop because the budget was used up[^]*1 of the 2 requests was not measured\. The budget/)
    seen = model.seen.length
    const d = await table('next.md', ['local', 'scripted', '--only', 'tip-calculator,quiz', '--budget-dollars', '0.0001', '--price-in', '2', '--price-out', '10', '--price-cached', '0'], write(good), { text: 'Ready.' }, write(good))
    assert.equal(model.seen.length, seen + 2)
    assert.deepEqual([d.rows.length, d.code], [1, 1]); assert.match(d.run.ended, /budget of \$0\.0001 is used up/)
    // A repair costs like anything else.
    seen = model.seen.length
    const f = await table('repairs.md', ['local', 'scripted', '--only', 'quiz', '--budget', '40'], write(bad), { text: 'Done.' }, ...Array(6).fill({ text: 'Done.', wait: 1500 }))
    assert.ok(model.seen.length - seen <= 4); assert.match(f.rows[0]['What went wrong'], /budget of 40 tokens/)
  })

  await step('tokens that nobody counted are unknown, and then no budget can be kept', async () => {
    const quiet = x => ({ ...x, usage: undefined })
    const r = await table('uncounted.md', ['local', 'scripted', '--only', 'tip-calculator', '--price-in', '2', '--price-out', '10'], quiet(write(good)), quiet({ text: 'Ready.' }))
    assert.deepEqual([r.rows[0]['Tokens in'], r.rows[0]['Tokens out'], r.rows[0].Cost], ['unknown', 'unknown', 'unknown'])
    const b = await table('uncounted-budget.md', ['local', 'scripted', '--only', 'tip-calculator,quiz', '--budget', '1000000'], quiet(write(good)), quiet({ text: 'Ready.', wait: 1500 }), write(good))
    assert.match(b.run.ended, /doesn't say how many tokens/)
    // What the cache gave, and the thinking that only the sum has.
    const usage = { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 800 }, completion_tokens: 50, total_tokens: 1250 }
    const c = await table('cached.md', ['local', 'scripted', '--only', 'tip-calculator', '--price-in', '2', '--price-out', '10', '--price-cached', '0.2'], { ...write(good), usage }, { text: 'Ready.', usage })
    assert.deepEqual([c.rows[0]['Tokens in'], c.rows[0]['From the cache'], c.rows[0]['Tokens out']], ['2,000', '1,600', '500'])
    assert.ok(Math.abs(c.run.rows[0].cost - (400 * 2 + 1600 * 0.2 + 500 * 10) / 1e6) < 1e-9)
  })

  await step('a request that had to be sent again is counted', async () => {
    const r = await table('retries.md', ['local', 'scripted', '--only', 'tip-calculator'], { status: 503 }, write(good), { text: 'Ready.' })
    assert.deepEqual([r.rows[0].Retries, r.rows[0].Repairs, r.rows[0]['Tokens in']], ['1', '0', '20'])
  })

  await step('only the address says what is real', async () => {
    const kind = (...a) => whereFrom(...a).kind
    for (const [p, a] of [['anthropic', 'https://api.anthropic.com'], ['claude-code', 'https://api.anthropic.com'], ['openai', 'https://api.openai.com'], ['gemini', 'https://generativelanguage.googleapis.com'], ['openrouter', 'https://openrouter.ai']]) assert.equal(kind(p, a), 'real', a)
    for (const a of ['http://localhost:11434', 'http://host.docker.internal:11434', 'http://127.0.0.1:1234']) assert.equal(kind('local', a), 'here', a)
    for (const [p, a] of [['anthropic', model.url], ['anthropic', 'http://api.anthropic.com'], ['anthropic', 'https://api.anthropic.com:8443'], ['openai', 'https://api.openai.com.evil.example'], ['openai', 'http://localhost:11434'], ['local', model.url], ['claude-code', ''], ['gemini', 'https://models.invalid']]) assert.equal(kind(p, a), 'stand-in', a)
    assert.equal(costOf({ answers: 0, uncounted: 0, tokens_in: 0, cached: 0, written: 0, tokens_out: 0 }, { in: 1, out: 1 }), null)
    const used = { answers: 1, uncounted: 0, tokens_in: 1e6, cached: 5e5, written: 0, tokens_out: 0 }
    assert.deepEqual([costOf(used, { in: 2, out: 1 }), costOf(used, { in: 2, out: 1, cached: 0.2, written: 4 }), costOf({ ...used, written: 5e5 }, { in: 2, out: 1, cached: 0.2, written: 4 })], [2, 2.1, 2.1])
    const seen = model.seen.length
    for (const [args, why] of [
      [['gemini', 'x', '--yes'], /needs a limit/], [['local', 'x', '--yes', '--budget-dollars', '1'], /needs prices/], [['local', 'x', '--yes', '--price-in', '1'], /both --price-in and --price-out/],
      [['local', 'x', '--yes', '--out', join(root, 'docs/measurements/made-up.md')], /only for real runs/], [['local', 'x', '--yes', '--budget', '0'], /above 0/], [['local', 'x', '--yes', '--prices', join(root, 'docs/measurements/prices.json')], /no prices for x/],
    ]) { const r = await measure(args).ended; assert.equal(r.code, 2, r.text); assert.match(r.text, why) }
    assert.equal(model.seen.length, seen)
    // Nothing that was made up stands among the real reports.
    for (const f of readdirSync(join(root, 'docs/measurements'))) if (f.endsWith('.json') && f !== 'prices.json') assert.notEqual(JSON.parse(readFileSync(join(root, 'docs/measurements', f), 'utf8')).kind, 'stand-in', f)
  })

  await step('the three steps of a first try: an app, a change, and a picture', async () => {
    const edit = (old, next) => ({ tool: 'edit_file', input: { path: 'app/app.blood', old, new: next } })
    const seen = model.seen.length
    const r = await table('steps.md', ['local', 'scripted', '--first-steps'], blank, write(tips), { text: 'Ready.' },
      edit('[10u64, 15, 20]', '[10u64, 15, 20, 25]'), { text: 'There is 25 now.' },
      edit('v.text("h1", "title", "", "Tip calculator")', 'v.text("h1", "title", "", "Tip calculator")\n        v.text("p", "notice", "", "Kitchen closes at 21:45. Cash only on Sundays.")'), { text: 'Done.' })
    assert.equal(r.code, 0, r.text)
    assert.deepEqual(r.rows.map(x => [x.Request, x['Independent check'], x['Tokens in']]), [['first-app', 'works', '30'], ['one-change', 'works', '20'], ['with-picture', 'works', '20']])
    assert.equal(new Set(r.rows.map(x => x.Project)).size, 1)
    assert.ok(JSON.stringify(model.seen.at(-1).body.messages).includes('data:image/png;base64,') && !JSON.stringify(model.seen.slice(seen, seen + 6).map(s => s.body.messages)).includes('21:45'), 'the picture, or its words')
    const no = await table('no-steps.md', ['local', 'scripted', '--first-steps'], { text: 'I would rather not.' })
    assert.equal(no.rows.length, 1); assert.match(no.run.ended, /need an app to change/)
  })

  if (spawnSync('sh', ['-c', 'command -v claude']).status !== 0) console.log('skipped: Claude Code is not installed')
  else await step('it works with a Claude Code sign-in instead of a key', async () => {
    const seen = model.seen.length
    const r = await table('claude.md', ['claude-code', '--only', 'tip-calculator'], write(bad, 'mcp__lovablood__write_file'), { text: 'Done.' }, write(good, 'mcp__lovablood__write_file'), { text: 'Ready.' })
    assert.equal(r.code, 0, r.text)
    assert.match(r.all, /opus through Claude Code/)
    assert.deepEqual([r.rows[0]["Lovablood's own checks"], r.rows[0].Repairs], ['passed', '1'])
    assert.match(r.rows[0]['Tokens in'], /^\d+$/)
    assert.equal(r.rows[0]['Who answered'], 'stand-in')
    assert.ok(r.run.models.length > 0 && r.run.rows[0].spent.answers >= 4, JSON.stringify(r.run.rows[0].spent))
    // While it works the same numbers are there, or the budget would come too late.
    const cut = await table('claude-budget.md', ['claude-code', '--only', 'tip-calculator', '--budget', '12'], { ...write(good, 'mcp__lovablood__write_file') }, { text: 'Ready.', wait: 20000 })
    assert.match(cut.rows[0]['What went wrong'], /budget of 12 tokens/, cut.text)
    assert.ok(cut.run.rows[0].ms < 18000, 'the numbers came only with the end')
    assert.match(r.rows[0]['Tokens out'], /^\d+$/)
    assert.ok(model.seen.slice(seen).every(s => s.headers.authorization === 'Bearer made-up' && !s.headers['x-api-key']))
  })
} finally { await cleanUp(home, started, model) }
