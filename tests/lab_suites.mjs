// The longer tests in the Lab: the suites that fit a change run when the person presses for them, in a sandbox
// without a network, keys or the person's files, and the screen says which ran, how each ended and which were left
// out. A small source stands in for Lovablood's own, with small suites. The model is a script.
//   node tests/lab_suites.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/lab, cli/machine, cli/suites, cli/trial, studio/aloud, studio/lab, studio/suites
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-suites-')), person = join(home, 'person'), share = join(home, 'share'), source = join(home, 'source'), bin = join(home, 'bin')
for (const d of [person, share, source, bin]) mkdirSync(d)
const KEY = 'sk-test-do-not-leak-4712', projects = join(home, 'projects')
writeFileSync(join(person, 'secret'), KEY)
const model = await fakeModel([])
const port = await freePort(), at = `http://localhost:${port}`

const starts = '// It starts dist/' + 'lovablood\n', page = `const { chromium } = createRequire(import.meta.url)(${"'play" + "wright'"})\n`
const files = {
  'workspace.blood': 'Workspace { members: ["small"], toolchain: "0.0.29" }\n', 'package.lock': '// pack-one\nLock { deps: [] }\n', '.gitignore': '/dist/\n/studio/web/web.blood\n/studio/web/smoke_tests.blood\n',
  'scripts/build.sh': 'set -eu\nmkdir -p dist/share/studio\necho x >dist/lovablood; chmod +x dist/lovablood; echo wasm >dist/share/studio/app.wasm\n',
  'small/package.blood': 'Package { name: "small" }\n', 'small/small.blood': 'namespace small\n\npub fn hello() -> str { "Hello" }\n', 'small/small_tests.blood': 'namespace small\n\ntest "it says something" { assert hello().len() > 0 }\n', 'starter/web/web.blood': '// app.\n', 'starter/web/smoke_tests.blood': '// app.\n', 'studio/web/style.css': 'a {}\n',
  'docs/a.md': 'A\n', 'docs/b.md': 'B\n', 'docs/slow.md': 'Slow\n', 'AGENTS.md': 'Small.\n', 'docs/architecture.md': 'Small.\n',
  // What a suite can reach. It asks for the ways out itself, with a server of its own to prove that localhost works.
  'tests/walls.mjs': `// In the Lab: after every change
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
const saw = [], tries = f => { try { return f() } catch (e) { return e.code } }
const own = createServer((_, r) => r.end('own')).listen(0, '127.0.0.1')
await new Promise(r => own.on('listening', r))
saw.push('local ' + await (await fetch('http://localhost:' + own.address().port)).text())
const reach = (port, host) => new Promise(r => { const s = connect({ port, host, timeout: 2000 }, () => r('reached')).on('error', e => r(e.code)).on('timeout', () => r('timeout')) })
saw.push('model ' + await reach(${new URL(model.url).port}, '127.0.0.1'), 'studio ' + await reach(${port}, '127.0.0.1'), 'net ' + await reach(443, '1.1.1.1'))
saw.push('links ' + readFileSync('/proc/net/dev', 'utf8').match(/^ *\\S+:/gm).map(l => l.trim()).join())
saw.push('secret ' + tries(() => readFileSync('${join(person, 'secret')}', 'utf8')), 'env ' + readdirSync('/proc').filter(p => /^\\d+$/.test(p)).map(p => tries(() => readFileSync('/proc/' + p + '/environ', 'utf8'))).join().includes('${KEY.slice(0, 12)}'))
for (const f of ['/work/x', '/pkgs/x', '/seed/x', '/toolchain/x', process.execPath, '/usr/x']) saw.push('write ' + tries(() => { writeFileSync(f, 'x', { flag: 'a' }); return 'wrote ' + f }))
saw.push('history ' + tries(() => readdirSync('/work/.git').length) + tries(() => readdirSync('/work/.lovablood').length))
writeFileSync('dist/mine', 'x'); saw.push('source ' + readFileSync('docs/a.md', 'utf8').trim())
own.close()
console.log(saw.join('\\n'))
process.exitCode = 1
`,
  'tests/page.mjs': `// In the Lab: after a change to docs/a
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
${page}const server = createServer((_, r) => r.end('<h1>Here</h1>')).listen(0, '127.0.0.1')
await new Promise(r => server.on('listening', r))
const browser = await chromium.launch(), page = await browser.newPage()
await page.goto('http://localhost:' + server.address().port)
if (await page.innerText('h1') !== 'Here') throw new Error('no page')
await browser.close(); server.close()
console.log('skipped: nothing much')
`,
  'tests/loud.mjs': `// In the Lab: after a change to docs/a
import { writeSync } from 'node:fs'
for (let i = 0; i < 60000; i++) writeSync(1, 'line ' + i + '\\n')
writeSync(1, '\\x1b[31mred <b>\\x1b[0m \\u05d0 \\x07\\n'); writeSync(1, Buffer.from([0xff, 0x0a]))
throw new Error('the reason it failed')
`,
  'tests/apps.mjs': `// In the Lab: after a change to docs/a\n${starts}console.log('ran')\n`,
  'tests/slow.mjs': `// In the Lab: after a change to docs/slow
import { spawn } from 'node:child_process'
spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'left-${port}'], { detached: true, stdio: 'ignore' }).unref()
setInterval(() => {}, 1000)
`,
  'tests/last.mjs': '// In the Lab: after a change to docs/slow\n', 'tests/other.mjs': '// In the Lab: after a change to small/\nthrow new Error()\n',
  'tests/never.mjs': '// In the Lab: never, because it needs the moon\nthrow new Error()\n', 'tests/bare.mjs': 'throw new Error()\n',
}
for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(source, f)), { recursive: true }); writeFileSync(join(source, f), text) }
for (const f of readdirSync(join(root, 'dist/share'))) if (!['source.tar.gz', 'COMMIT', 'pkgs'].includes(f)) symlinkSync(join(root, 'dist/share', f), join(share, f))
mkdirSync(join(share, 'pkgs/pack-one'), { recursive: true })
writeFileSync(join(share, 'pkgs/package.lock'), files['package.lock']); writeFileSync(join(share, 'COMMIT'), 'small\n')
execFileSync('tar', ['-czf', join(share, 'source.tar.gz'), '-C', source, '.gitignore', ...readdirSync(source).filter(f => f[0] !== '.')])

// Playwright looks for its browsers in the home folder, and the person of this suite has an empty one.
const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? chromium.executablePath().replace(/\/chromium-\d+\/.*/, '')
const env = { ...process.env, HOME: person, PLAYWRIGHT_BROWSERS_PATH: browsers, LOVABLOOD_HOME: projects, XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url, LOVABLOOD_SHARE: share, ANTHROPIC_API_KEY: KEY }
let server = spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] })
const started = [server]
const until = async (what, test, limit = 1200) => { for (let i = 0; i < limit; i++) { if (await test()) return; await new Promise(r => setTimeout(r, 100)) } assert.fail('waited too long: ' + what) }
const post = (path, body = '', headers = { 'x-lovablood': '1' }) => fetch(at + path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
const project = async () => (await fetch(`${at}/api/p/lovablood`)).json()
const finished = async () => { await until('the work', async () => !(await project()).running); return project() }
const dir = join(projects, 'lovablood'), own = f => join(dir, '.lovablood', f)
const head = () => execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const save = async (path, content) => { assert.equal((await post('/api/p/lovablood/ask', { mode: 'file', pick: path, new: content })).status, 200); const p = await finished(); assert.equal(p.events.at(-1).kind, 'version', JSON.stringify(p.events.slice(-4))); return p }
const ran = p => Object.fromEntries(p.lab.suites.ran.map(r => [r.name, r]))
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }

const browser = await chromium.launch()
const view = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
view.setDefaultTimeout(60000)
await view.addInitScript(() => { try { localStorage.setItem('vein:choice', 'local scripted') } catch {} })
const shot = async name => shots && view.screenshot({ path: join(shots, name + '.png'), fullPage: true })
const box = view.locator('.suites'), said = () => view.locator('[data-key=aloud]').innerText()
/// Whatever has the keyboard is pressed with it.
const press = async button => { await button.focus(); await view.keyboard.press('Enter') }
try {
  await until('the server', () => fetch(at).then(() => true, () => false))
  await step('a change names the longer tests that fit, and none has run', async () => {
    assert.equal((await post('/api/lab')).status, 200)
    { const p = await finished(); assert.equal(p.lab.ready, true, JSON.stringify(p.events)) }
    assert.equal((await post('/api/p/lovablood/lab/suites', { pick: head() })).status, 409, 'without a change something ran')
    const p = await save('docs/a.md', 'A and more\n')
    assert.deepEqual([p.lab.fit, p.lab.suites.of], [['apps', 'loud', 'page', 'walls'], ''])
    assert.equal((await post('/api/p/lovablood/lab/suites', { pick: head() }, {})).status, 403, 'it takes orders from other sites')
    assert.equal((await post('/api/p/lovablood/lab/suites', { pick: 'a'.repeat(40) })).status, 409, 'it tested a version that was not on screen')
    await view.goto(at)
    await view.locator('main').getByRole('button', { name: 'Lovablood', exact: true }).click()
    await box.getByText('4 of the tests with a server and a browser fit this change: apps, loud, page, walls.', { exact: false }).waitFor()
    await shot('suites-offer')
  })

  let first
  await step('a press runs them, and the screen says how each ended and what was left out', async () => {
    await press(box.getByRole('button', { name: 'Run these 4 tests' }))
    await box.getByText('running').waitFor()
    assert.equal(await said(), 'Lovablood is working on it.')
    assert.equal((await post('/api/p/lovablood/lab/suites', { pick: head() })).status, 409, 'a second run began')
    first = await finished()
    const s = first.lab.suites, all = ran(first)
    assert.ok(s.done && s.of === head())
    assert.deepEqual([all.page.end, all.page.words], ['passed', 'skipped: nothing much'], JSON.stringify(all.page))
    // Whether apps can be built depends on the system, and the suites that need it are named.
    const nests = all.apps?.end === 'passed'
    assert.deepEqual(s.left.map(l => [l.why, l.names]), [...nests ? [] : [['This system allows no sandbox inside another one, for example to root', ['apps']]],
      ['Without a line that says which changes it is for', ['bare']], ['For other changes', ['last', 'other', 'slow']], ['Never here, because it needs the moon', ['never']]])
    const end = `2 of ${nests ? 4 : 3} longer tests failed. The Lab shows their last lines.`
    await view.waitForFunction(t => document.querySelector('[data-key=aloud]').innerText === t, end)
    for (const t of ['passed in part', 'skipped: nothing much', 'Never here, because it needs the moon: never', 'Error: the reason it failed']) await box.getByText(t, { exact: false }).first().waitFor()
    assert.deepEqual([first.versions[0].sha, first.lab.ready, execFileSync('git', ['-C', dir, 'status', '--porcelain'], { encoding: 'utf8' })], [s.of, true, ''])
    assert.ok(!existsSync(own('suite')), 'its files are still there')
    // The box of a long output opens at its end.
    assert.ok(await box.locator('.diff').first().evaluate(d => { const r = document.createRange(); r.selectNodeContents(d); return d.scrollHeight > d.clientHeight && r.getBoundingClientRect().bottom <= d.getBoundingClientRect().bottom + 1 }))
    await shot('suites-ran')
  })

  await step('a suite reaches localhost and its own folder, and no network, key, file or other program', async () => {
    const saw = ran(first).walls.words.split('\n')
    assert.deepEqual(saw.slice(0, 3), ['local own', 'model ECONNREFUSED', 'studio ECONNREFUSED'])
    assert.match(saw[3], /ENETUNREACH|EHOSTUNREACH/)
    assert.deepEqual(saw.slice(4, 7), ['links lo:', 'secret ENOENT', 'env false'])
    for (const w of saw.slice(7, 13)) assert.match(w, /^write (EROFS|ETXTBSY|EACCES)$/)
    assert.deepEqual(saw.slice(13), ['history ENOENTENOENT', 'source A and more'])
  })

  await step('only the end of a long output is kept, as plain text', async () => {
    const w = ran(first).loud.words
    assert.ok(Buffer.byteLength(w) <= 4000 && w.includes('line 59999') && !w.includes('line 50000') && !/[\x00-\x08\x1b]/.test(w), w.slice(0, 200))
    assert.match(w, /red <b>/); assert.match(w, /Error: the reason it failed/)
  })

  await step('the patch says which ran', async () => {
    const patch = await (await fetch(`${at}/api/p/lovablood/export`)).text()
    assert.match(patch, /\nThe suites in tests\/ that ran there: (apps \(passed\), )?loud \(failed\), page \(passed in part\), walls \(failed\)\nDid not run: the other suites in tests\/\*\.mjs, tests\/lob\.sh/)
  })

  await step('a model hears of a failed one only after a press, with its last lines', async () => {
    assert.equal(model.seen.length, 0, 'a model was asked')
    model.script.push({ tool: 'write_file', input: { path: 'docs/a.md', content: 'A, mended\n' } }, { text: 'Mended.' })
    await press(box.getByRole('button', { name: 'Ask a model to fix loud' }))
    await until('the model', () => model.seen.length > 0)
    const p = await finished(), asked = model.seen[0].body.messages.at(-1).content
    assert.ok(asked.includes("tests/loud.mjs doesn't pass with this change: it failed.") && asked.includes('Error: the reason it failed') && !asked.includes('secret ENOENT'))
    // What ran before says nothing about the new version.
    assert.deepEqual([p.versions.length, p.lab.suites.of, p.lab.fit.length], [3, '', 4], JSON.stringify(p.events.slice(-4)))
    await box.getByRole('button', { name: 'Run these 4 tests' }).waitFor()
  })

  const alive = () => spawnSync('ps', ['-A', '-ww', '-o', 'args='], { encoding: 'utf8' }).stdout.includes(`left-${port}`)
  await step('Stop ends a suite with everything it started, and the rest does not run', async () => {
    await save('docs/a.md', files['docs/a.md'])
    await save('docs/slow.md', 'Slower\n')
    const p = await project()
    assert.deepEqual(p.lab.fit, ['last', 'slow', 'walls'])
    await press(box.getByRole('button', { name: 'Run these 3 tests' }))
    await until('the slow one', alive)
    await press(view.getByRole('button', { name: 'Stop', exact: true }))
    await box.getByText('This run was stopped before its end.').waitFor()
    await until('the end', () => !alive(), 100)
    const s = (await project()).lab.suites
    assert.deepEqual([s.ran.map(r => r.name), s.going, s.waiting, s.done], [['last'], 'slow', ['walls'], false])
    await box.getByText('not run', { exact: true }).waitFor()
    await shot('suites-stopped')
  })

  await step('limits on time and memory end a suite with everything in it', async () => {
    // The program that watches, taken from the source, with smaller limits than anyone wants to wait for.
    const watch = readFileSync(join(root, 'cli/suites.blood'), 'utf8').match(/SUITE_WATCH: str = r#"([^]*?)"#/)[1]
    const under = (seconds, megabytes, code) => { const t = Date.now(), r = spawnSync('perl', ['-e', watch, '--', String(seconds), String(megabytes), '100', process.execPath, '-e', code], { encoding: 'utf8' }); return [r.stdout.split('\n')[0], r.stdout.split('\n').slice(1).join('\n'), Date.now() - t] }
    const late = under(2, 4000, 'console.log("begun"); setInterval(() => {}, 1000)')
    assert.deepEqual(late.slice(0, 2), ['time', 'begun\n']); assert.ok(late[2] < 8000, late[2] + ' ms')
    // It is the sum that counts, also of a child's.
    const big = 'const all = []; setInterval(() => all.length < 40 && all.push(Buffer.alloc(1e7, 1)), 20)'
    assert.equal(under(30, 300, `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(big + '; setTimeout(() => process.exit(), 9000)')}]); setInterval(() => {}, 1000)`)[0], 'memory')
    assert.deepEqual(under(30, 4000, 'console.log("x".repeat(1000))')[1].length, 100)
    assert.equal(under(30, 4000, 'process.exit(3)')[0], 'failed')
  })

  await step('without Node nothing runs, and the screen says why', async () => {
    writeFileSync(join(bin, 'node'), '#!/bin/sh\nexit 127\n'); chmodSync(join(bin, 'node'), 0o755)
    const gone = new Promise(r => server.once('exit', r))
    server.kill('SIGKILL'); await gone
    server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...env, PATH: `${bin}:${env.PATH}` }, stdio: ['ignore', 'ignore', 'inherit'] })
    started.push(server)
    await until('the server', () => fetch(at).then(() => true, () => false))
    assert.equal((await post('/api/p/lovablood/lab/suites', { pick: head() })).status, 200)
    const p = await finished()
    assert.deepEqual([p.lab.suites.ran, p.lab.suites.left[0]], [[], { why: "Node isn't installed here", names: ['last', 'slow', 'walls'] }])
    assert.equal(p.events.at(-1).text, 'None of the longer tests could run here. The Lab says why.')
    assert.match(p.lab.not_run, /^tests\/\*\.mjs, /)
    await box.getByText("Node isn't installed here: last, slow, walls").waitFor()
  })
  console.log('all passed')
} catch (error) { await view.screenshot({ path: join(tmpdir(), 'lab-suites-failed.png') }).catch(() => {}); throw error } finally { await cleanUp(home, started, browser, model) }
