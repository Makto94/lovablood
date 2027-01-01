// The Lab: Lovablood's own source as a project. A change that passes becomes a patch that git applies to
// a clean checkout, one that fails leaves nothing behind, a second copy runs beside the first without
// its keys, the change moves to a newer source, and the installation stays as it was. The model is a script.
// It builds Lovablood three times.
//   node tests/lab.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: never, because it builds Lovablood itself three times, with sandboxes inside one another
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-lab-'))
const projects = join(home, 'projects'), person = join(home, 'person')
for (const d of [projects, person]) mkdirSync(d)
const KEY = 'sk-test-do-not-leak-4712'
writeFileSync(join(person, 'secret'), KEY)
// The person's own git settings must not reach the patch.
writeFileSync(join(person, '.gitconfig'), '[diff]\n noprefix = true\n external = false\n renames = copies\n[color]\n ui = always\n[core]\n autocrlf = true\n excludesFile = ~/.ignore\n')
writeFileSync(join(person, '.ignore'), '*.md\n')

const model = await fakeModel([])
const port = await freePort()
const at = `http://localhost:${port}`
const env = { ...process.env, HOME: person, LOVABLOOD_HOME: projects, XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url, ANTHROPIC_API_KEY: KEY }
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] })
const started = [server]
let running = server
const post = (path, body = '', headers = { 'x-lovablood': '1' }) => fetch(at + path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
const project = async () => (await fetch(`${at}/api/p/lovablood`)).json()
const until = async (what, test, limit = 600) => { for (let i = 0; i < limit * 5; i++) { if (await test()) return; await new Promise(r => setTimeout(r, 200)) } assert.fail('waited too long: ' + what) }
const finished = async () => { await until('the work', async () => !(await project()).running); return project() }
const build = (text, ...steps) => { model.script.length = 0; model.script.push(...steps); return post('/api/p/lovablood/ask', { mode: 'build', text, provider: 'local', model: 'scripted' }) }
const dir = join(projects, 'lovablood'), own = (...p) => join(dir, '.lovablood', ...p)
const git = (where, ...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', ...a], { cwd: where, env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null' }, encoding: 'utf8', maxBuffer: 1 << 26 }).trim()
/// Everything Lovablood runs from. The compiler's first cache is only large.
function installation() {
  const hash = createHash('sha256')
  const walk = d => { for (const f of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) { const p = join(d, f.name); if (f.name === 'seed-db') continue; if (f.isDirectory()) walk(p); else hash.update(p).update(readFileSync(p)) } }
  walk(join(root, 'dist')); for (const d of ['cli', 'studio', 'vein', 'scripts', 'starter']) walk(join(root, d))
  return hash.digest('hex')
}
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }
const reaches = p => new Promise(r => { const s = connect(p, '127.0.0.1', () => { s.destroy(); r(true) }).on('error', () => r(false)) })
/// The programs of the second copy, as [arguments, environment, network].
const trialOf = p => readdirSync('/proc').filter(n => /^\d+$/.test(n)).flatMap(n => { try {
  const args = readFileSync(`/proc/${n}/cmdline`, 'utf8').split('\0').join(' ').trim()
  return args.endsWith(`/tmp/dist/lovablood ${p}`) && !args.startsWith('bwrap') || (args.startsWith('bwrap') && args.includes(own('trial'))) ? [[args, readFileSync(`/proc/${n}/environ`, 'utf8'), readlinkSync(`/proc/${n}/ns/net`)]] : []
} catch { return [] } })

const before = installation()
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(30000)
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
try {
  await until('the server', () => fetch(at).then(() => true, () => false))
  for (const path of ['/api/lab', '/api/p/lovablood/lab/try', '/api/p/lovablood/lab/stop', '/api/p/lovablood/lab/build']) assert.equal((await post(path, '', {})).status, 403, path + ' takes orders from other sites')

  await step('the first screen opens a copy of the source, and it passes as it is', async () => {
    await page.goto(at)
    await shot('lab-door')
    await press('Lovablood itself')
    await page.getByText("This is a copy of Lovablood's own source", { exact: false }).waitFor()
    assert.equal((await post('/api/p/lovablood/lab/try')).status, 409, 'something was started before it was built')
    const p = await finished()
    assert.deepEqual([p.name, p.versions.length, p.lab.ready, p.lab.changed.length], ['Lovablood', 1, true, 0], JSON.stringify(p.events))
    assert.equal((await fetch(`${at}/api/p/lovablood/export`)).status, 409)
    assert.equal(await (await post('/api/lab')).text(), 'lovablood', 'a second project was made')
    // Exactly the source, whatever the person's git ignores.
    const source = execFileSync('tar', ['-tzf', join(root, 'dist/share/source.tar.gz')], { encoding: 'utf8' }).split('\n')
    assert.ok(source.includes('README.md') && git(dir, 'ls-files').split('\n').includes('README.md'))
  })

  await step('its pictures and fonts are not opened as empty text', async () => {
    const editor = page.locator('[data-key=editor]')
    await press('Code')
    for (const [file, why] of [['docs/images/home.png', 'This is a picture, not text.'], ['studio/web/hanken-grotesk.woff2', "This file isn't text"]]) {
      await page.getByLabel('Search files').fill(file)
      await press(file)
      await editor.getByText(why, { exact: false }).waitFor()
      assert.match(await editor.locator('[data-key=size]').innerText(), /KB|MB/)
      assert.deepEqual([await editor.locator('textarea').count(), await editor.getByRole('button').count(), await editor.locator('img').count()], [0, 0, 0])
    }
    await shot('lab-not-text')
    // Text inside its files, each of which can be opened and none of which the build makes.
    const line = readFileSync(join(dir, 'studio/screens.blood'), 'utf8').split('\n').findIndex(l => l.includes("Let's build something")) + 1
    await page.getByLabel('Search files').fill("let's build something")
    await page.getByRole('button', { name: `studio/screens.blood:${line}` }).click()
    await editor.getByRole('note', { name: `Line ${line}` }).waitFor({ state: 'attached' })
    await page.waitForFunction(() => { const s = document.querySelector('.sheet').getBoundingClientRect(), l = document.querySelector('#found-line').getBoundingClientRect(); return l.top > s.top && l.top < s.bottom })
    await shot('lab-search')
    const hits = async text => (await (await post('/api/p/lovablood/search', text)).json()).hits.map(h => h.path)
    assert.ok((await hits('pub fn View.press')).includes('vein/view.blood'))
    assert.ok(!(await hits('pub fn View.press')).includes('docs/reference.md'))
    await page.getByLabel('Search files').fill('')
    await press('Change')
  })

  const base = git(dir, 'rev-parse', 'HEAD')
  const probe = `\n{ echo "home: $(cat ${join(person, 'secret')} 2>&1)"; echo "net: $(curl -s -m 3 ${model.url} && echo reached)"; echo "src: $(touch /src/README.md 2>&1)"; echo "pkgs: $(touch /pkgs/x 2>&1)"; echo "git: $(ls -A /src/.git /src/.lovablood | tr -d '\\n')"; echo "env: $(cat /proc/*/environ 2>/dev/null | tr '\\0' ' ')"; } >dist/share/probe.txt || true\necho "Built dist/lovablood"`
  await step('a change goes through the same loop, and what may not be written is refused', async () => {
    const refused = ['.git/hooks/post-commit', '.github/workflows/x.yml', '../outside.md', '/tmp/outside.md', 'dist/lovablood', 'studio/web/web.blood', 'linked/x.md', '.gitignore']
    // Nobody makes links here, but one must not lead out either.
    symlinkSync(home, join(dir, 'linked'))
    assert.equal((await build('Say hello differently. And more',
      ...refused.map(path => ({ tool: 'write_file', input: { path, content: 'x' } })),
      { tool: 'search', input: { text: "Let's build something" } },
      { tool: 'edit_file', input: { path: 'studio/screens.blood', old: '"Let\'s build something"', new: '"Hello from the Lab", missing' } },
      { text: 'Done.' },
      { tool: 'edit_file', input: { path: 'studio/screens.blood', old: '"Hello from the Lab", missing', new: '"Hello from the Lab"' } },
      { tool: 'write_file', input: { path: 'docs/new/idea.md', content: 'No line end' } },
      { tool: 'write_file', input: { path: 'cli/hello_tests.blood', content: 'namespace lovablood\n\ntest "the Lab ran this" { assert lab_path("cli/hello.blood") }\n' } },
      { tool: 'remove_file', input: { path: 'docs/plan.md' } },
      { tool: 'edit_file', input: { path: 'scripts/build.sh', old: '\necho "Built dist/lovablood"', new: probe } },
      { text: 'The first screen says hello from the Lab. The browser suites have not run.' })).status, 200)
    await until('the first answers', () => model.seen.length > refused.length)
    unlinkSync(join(dir, 'linked'))
    const p = await finished()
    assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
    const said = model.seen.map(s => s.body.messages.at(-1).content)
    for (let i = 0; i < refused.length; i++) assert.match(said[i + 1], /can't be changed|Git ignores/, refused[i])
    assert.ok(!existsSync(join(home, 'x.md')) && !existsSync(join(projects, 'outside.md')) && !existsSync('/tmp/outside.md'))
    assert.match(said[refused.length + 1], /studio\/screens\.blood:\d+:/)
    assert.ok(said.some(s => /does not pass yet[^]*Types and ownership failed/.test(s)), 'the failed check never came back')
    const system = model.seen[0].body.messages[0].content
    assert.ok(system.includes('You change Lovablood itself') && system.includes('For coding agents') && !system.includes(KEY))
    assert.deepEqual(p.lab.changed.map(t => t.path).sort(), ['cli/hello_tests.blood', 'docs/new/idea.md', 'docs/plan.md', 'scripts/build.sh', 'studio/screens.blood'])
    assert.equal(git(dir, 'status', '--porcelain'), '')
  })

  await step('the build had no network, no home folder, no keys, and nothing to write to but its own folder', async () => {
    const saw = Object.fromEntries(readFileSync(own('work/dist/share/probe.txt'), 'utf8').split('\n').filter(Boolean).map(l => [l.split(':')[0], l.slice(l.indexOf(':') + 2)]))
    assert.match(saw.home, /No such file/); assert.equal(saw.net, ''); assert.match(saw.src, /Read-only/); assert.match(saw.pkgs, /Read-only/)
    assert.equal(saw.git.replace(/\/src\/\.(git|lovablood):/g, ''), ''); assert.ok(saw.env.includes('BLOOD_OFFLINE=1') && !saw.env.includes(KEY) && !saw.env.includes(person), saw.env)
  })

  await step('the patch applies to a clean checkout and gives the same files', async () => {
    await page.getByRole('heading', { name: '5 files changed' }).waitFor()
    await page.locator('.lab .diff', { hasText: 'Hello from the Lab' }).waitFor()
    await shot('lab-change')
    const wait = page.waitForEvent('download')
    await press('Download the patch')
    const file = await wait, to = join(home, 'lovablood.patch')
    assert.equal(file.suggestedFilename(), 'lovablood.patch')
    await file.saveAs(to)
    const text = readFileSync(to, 'utf8')
    assert.match(text, /^A change to Lovablood[^]*Did not run: tests\/\*\.mjs[^]*\* Say hello differently\n[^]*\ndiff --git a\//)
    const clean = join(home, 'clean')
    mkdirSync(clean)
    execFileSync('tar', ['-xzf', join(root, 'dist/share/source.tar.gz'), '-C', clean])
    git(clean, 'init', '-q'); git(clean, 'add', '-A'); git(clean, 'commit', '-qm', 'x')
    git(clean, 'apply', '--check', to); git(clean, 'apply', to)
    assert.ok(!existsSync(join(clean, 'docs/plan.md')))
    assert.equal(readFileSync(join(clean, 'docs/new/idea.md'), 'utf8'), 'No line end')
    git(clean, 'add', '-A')
    assert.equal(git(clean, 'write-tree'), git(dir, 'rev-parse', 'HEAD^{tree}'), 'the patch gives other files than the Lab has')
  })

  let copy
  await step('a second copy shows the change, with its own projects and none of the keys', async () => {
    await press('Try it in a second copy')
    const link = page.getByRole('link', { name: 'Open the second copy' })
    copy = await link.getAttribute('href')
    await shot('lab-trial')
    const other = await browser.newPage()
    await other.goto(copy)
    await other.getByRole('heading', { name: 'Hello from the Lab' }).waitFor()
    if (shots) await other.screenshot({ path: join(shots, 'lab-second.png') })
    await other.close()
    await page.bringToFront()
    const mine = await (await fetch(at + '/api/home')).json(), its = await (await fetch(copy + '/api/home')).json()
    assert.deepEqual([mine.projects.length, its.projects.length], [1, 0])
    const ready = h => h.sources.find(s => s.id === 'anthropic').ready
    assert.deepEqual([ready(mine), ready(its)], [true, false])
    const running = trialOf(new URL(copy).port)
    assert.ok(running.some(r => r[0].startsWith('/tmp/dist/lovablood')), 'its program was not found')
    for (const [args, vars] of running) assert.ok(!vars.includes(KEY) && !vars.includes(person), args.slice(0, 80))
    assert.notEqual(running.find(r => r[0].startsWith('/tmp/dist'))[2], readlinkSync('/proc/self/ns/net'), 'it shares the network')
    // It makes projects in its own folder. Whether apps can be built there depends on the system, and it says so.
    const made = await fetch(copy + '/api/projects', { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ text: 'Duel', provider: 'demo' }) })
    const answer = await made.text()
    assert.ok(!existsSync(join(projects, 'duel')))
    if ((await project()).lab.trial_builds) {
      assert.equal(answer, 'duel')
      assert.ok(existsSync(own('trial/projects/duel')))
      let duel
      await until('the example', async () => { duel = await (await fetch(copy + '/api/p/duel')).json(); return !duel.running })
      assert.equal(duel.versions.length, 2, JSON.stringify(duel.events))
    } else {
      assert.equal(made.status, 409, answer)
      assert.match(answer, /can't start the sandbox/)
      assert.ok(!existsSync(own('trial/projects/duel')), 'it began an app that it can\'t build')
    }
  })

  await step('a change that never passes leaves no trace', async () => {
    const head = git(dir, 'rev-parse', 'HEAD')
    await build('Break it', { tool: 'write_file', input: { path: 'cli/broken.blood', content: 'namespace lovablood\n\npub fn broken() -> u64 { "no" }\n' } }, ...Array(7).fill({ text: 'Done.' }))
    const p = await finished()
    assert.ok(p.events.some(e => e.kind === 'fail' && /never passed its checks/.test(e.text)))
    assert.deepEqual([git(dir, 'rev-parse', 'HEAD'), git(dir, 'status', '--porcelain'), existsSync(join(dir, 'cli/broken.blood')), p.versions.length, p.lab.ready], [head, '', false, 2, true])
    assert.match(readFileSync(own('last-attempt.patch'), 'utf8'), /broken/)
    assert.ok(await reaches(new URL(copy).port), 'the second copy ended with the failed change')
    assert.equal(installation(), before, 'the installation changed')
  })

  await step('stopping ends the second copy with everything it started', async () => {
    await press('Stop it')
    await page.getByRole('button', { name: 'Try it in a second copy' }).waitFor()
    await until('the end', async () => !(await reaches(new URL(copy).port)) && trialOf(new URL(copy).port).length === 0, 10)
  })

  await step('an app\'s ways out are closed: no publishing, no copy, nothing for outside agents', async () => {
    assert.equal((await post('/api/p/lovablood/ask', { mode: 'publish', new: 'my-shop-1', pick: 'us-central1' })).status, 400)
    assert.equal((await post('/api/p/lovablood/ask', { mode: 'file', pick: '.git/config', new: 'x' })).status, 409)
    assert.equal((await post('/api/p/lovablood/duplicate')).status, 409)
    const sent = await post('/api/p/lovablood/github/send', '{}')
    assert.equal(sent.status, 409)
    assert.match(await sent.text(), /only as a patch/)
    const use = (...a) => { try { return execFileSync(join(root, 'dist/lovablood'), ['use', ...a], { env: { ...env, LOVABLOOD_PORT: String(port) }, encoding: 'utf8' }) } catch (e) { return e.stdout } }
    assert.match(use('read_app', '{"app":"lovablood"}'), /Outside agents can't work on it/)
    assert.deepEqual(JSON.parse(use('list_apps', '{}')).apps, [])
    assert.equal(git(dir, 'remote'), '')
    assert.equal(git(dir, 'rev-list', '--max-parents=0', 'HEAD'), base)
  })

  await step('after an update of Lovablood the change moves to its source', async () => {
    // The newer Lovablood is this one with a source that differs in two places.
    const share = join(home, 'share'), newer = join(home, 'newer')
    for (const d of [share, newer]) mkdirSync(d)
    for (const f of readdirSync(join(root, 'dist/share'))) if (!['source.tar.gz', 'COMMIT'].includes(f)) symlinkSync(join(root, 'dist/share', f), join(share, f))
    execFileSync('tar', ['-xzf', join(root, 'dist/share/source.tar.gz'), '-C', newer])
    writeFileSync(join(newer, 'cli/newer.blood'), 'namespace lovablood\n\n/// Only in the newer source.\npub fn newer() -> u64 { 1 }\n')
    const screens = join(newer, 'studio/screens.blood')
    writeFileSync(screens, readFileSync(screens, 'utf8') + '\n// Newer.\n')
    execFileSync('tar', ['-czf', join(share, 'source.tar.gz'), '-C', newer, ...readdirSync(newer)])
    git(newer, 'init', '-q'); git(newer, 'add', '-A'); git(newer, 'commit', '-qm', 'x')
    writeFileSync(join(share, 'COMMIT'), git(newer, 'rev-parse', 'HEAD'))
    const gone = new Promise(r => server.once('exit', r))
    server.kill('SIGKILL'); await gone
    const updated = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...env, LOVABLOOD_SHARE: share }, stdio: ['ignore', 'ignore', 'inherit'] })
    started.push(updated)
    await until('the server', () => fetch(at).then(() => true, () => false))
    assert.equal((await post('/api/p/lovablood/lab/move', { pick: git(dir, 'rev-parse', 'HEAD') })).status, 200)
    const p = await finished()
    assert.deepEqual([p.versions.length, p.lab.ready, p.lab.old, p.lab.stuck, p.lab.changed.length], [4, true, false, false, 5], JSON.stringify(p.events.slice(-6)))
    const to = join(home, 'moved.patch')
    writeFileSync(to, await (await fetch(`${at}/api/p/lovablood/export`)).text())
    git(newer, 'apply', to); git(newer, 'add', '-A')
    assert.equal(git(newer, 'write-tree'), git(dir, 'rev-parse', 'HEAD^{tree}'))
    assert.ok(readFileSync(join(dir, 'studio/screens.blood'), 'utf8').endsWith('// Newer.\n') && existsSync(join(dir, 'cli/newer.blood')))
    running = updated
  })

  await step('the second copy ends with the project, and with Lovablood', async () => {
    const start = async () => { assert.equal((await post('/api/p/lovablood/lab/try')).status, 200); const p = new URL((await project()).lab.trial).port; await until('the copy', () => fetch(`http://localhost:${p}`).then(() => true, () => false), 10); return p }
    const over = p => until('the end', async () => !(await reaches(p)) && trialOf(p).length === 0, 10)
    let p = await start()
    running.kill('SIGKILL')
    await over(p)
    const again = spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] })
    started.push(again)
    await until('the server', () => fetch(at).then(() => true, () => false))
    p = await start()
    assert.equal((await post('/api/p/lovablood/delete', 'Lovablood')).status, 200)
    await over(p)
    assert.ok(!existsSync(dir))
    assert.equal(installation(), before, 'the installation changed')
  })
  console.log('all passed')
} catch (error) { await page.screenshot({ path: join(tmpdir(), 'lab-failed.png') }).catch(() => {}); throw error } finally { await cleanUp(home, started, browser, model) }
