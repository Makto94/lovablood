// The Lab after an update of Lovablood: its change goes onto the new source and passes the checks again, or
// nothing changes and the screen says where the two don't fit. Whatever fails or stops halfway, no version
// is lost. A small source stands in for Lovablood's own, so each build takes a moment; tests/lab.mjs moves
// a change to the real one. The model is a script.
//   node tests/lab_move.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/kinds, cli/lab, cli/move, studio/lab, studio/aloud
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, endAll, freePort, pathWithClaude } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-move-')), person = join(home, 'person')
mkdirSync(person)
// The person's own git settings must not reach a merge.
writeFileSync(join(person, '.gitconfig'), '[merge]\n conflictStyle = merge\n renames = false\n[core]\n autocrlf = true\n[rerere]\n enabled = true\n')

const lines = (...l) => l.join('\n') + '\n'
const greet = (hello, bye) => lines('namespace small', '', `pub fn hello() -> str { "${hello}" }`, '', '// Between the two.', '// Git needs some room to tell them apart.', '', `pub fn bye() -> str { "${bye}" }`)
const lock = pack => `// ${pack}\nLock { deps: [] }\n`
const BUILD = lines('set -eu', '# As in the real one: other packages than the source asks for would need the network.', 'cmp package.lock dist/share/pkgs/package.lock', 'ls dist/share/pkgs/$(sed -n s,//.,,p package.lock) >/dev/null', 'if [ -f slow ]; then sleep 60; fi', 'mkdir -p dist/share/studio', 'cat small/small.blood docs/notes.md >dist/lovablood; chmod +x dist/lovablood; echo wasm >dist/share/studio/app.wasm')
const first = {
  'workspace.blood': 'Workspace { members: ["small"], toolchain: "0.0.28" }\n', 'package.lock': lock('pack-one'), 'scripts/build.sh': BUILD, '.gitignore': '/dist/\n/studio/web/web.blood\n/studio/web/smoke_tests.blood\n',
  'small/package.blood': 'Package { name: "small" }\n', 'small/small.blood': greet('Hello', 'Bye'), 'small/small_tests.blood': 'namespace small\n\ntest "it says something" { assert hello().len() > 0 }\n',
  'starter/web/web.blood': '// app.\n', 'starter/web/smoke_tests.blood': '// app.\n', 'studio/web/style.css': 'a {}\n', 'docs/notes.md': lines('# Notes', '', 'One'), 'docs/old.md': 'Old\n', 'docs/gone.md': 'Gone\n',
  'AGENTS.md': 'The first source.\n', 'docs/architecture.md': 'Small.\n',
}
const git = (dir, ...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', ...a], { cwd: dir, env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
let made = 0
/// An installation whose source is `files`, and a checkout of the same.
function install(files) {
  const n = ++made, share = join(home, 'share' + n), source = join(home, 'source' + n)
  mkdirSync(share)
  for (const f of readdirSync(join(root, 'dist/share'))) if (!['source.tar.gz', 'COMMIT', 'pkgs'].includes(f)) symlinkSync(join(root, 'dist/share', f), join(share, f))
  for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(source, f)), { recursive: true }); writeFileSync(join(source, f), text) }
  const pack = files['package.lock'].match(/pack-\w+/)[0]
  mkdirSync(join(share, 'pkgs', pack), { recursive: true })
  writeFileSync(join(share, 'pkgs', pack, 'p.blood'), 'x', { mode: 0o400 })
  writeFileSync(join(share, 'pkgs/package.lock'), files['package.lock'])
  execFileSync('tar', ['-czf', join(share, 'source.tar.gz'), '-C', source, '.gitignore', ...new Set(Object.keys(files).filter(f => f[0] !== '.').map(f => f.split('/')[0]))])
  git(source, 'init', '-q'); git(source, 'add', '-A'); git(source, 'commit', '-qm', 'x')
  const commit = git(source, 'rev-parse', 'HEAD')
  writeFileSync(join(share, 'COMMIT'), commit + '\n')
  return { share, source, commit, tree: git(source, 'rev-parse', 'HEAD^{tree}') }
}

const model = await fakeModel([])
const port = await freePort(), at = `http://localhost:${port}`
const until = async (what, test, limit = 1200) => { for (let i = 0; i < limit; i++) { if (await test()) return; await new Promise(r => setTimeout(r, 100)) } assert.fail('waited too long: ' + what) }
let projects, server
async function serve(which) {
  if (server) { const gone = new Promise(r => server.once('exit', r)); server.kill('SIGKILL'); await gone }
  server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, PATH: pathWithClaude(home), HOME: person, LOVABLOOD_HOME: projects, XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url, LOVABLOOD_SHARE: which.share }, stdio: ['ignore', 'ignore', 'inherit'] })
  await until('the server', () => fetch(at).then(() => true, () => false))
}
const post = (path, body = '', headers = { 'x-lovablood': '1' }) => fetch(at + path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
const project = async () => (await fetch(`${at}/api/p/lovablood`)).json()
const finished = async () => { await until('the work', async () => !(await project()).running); return project() }
const dir = () => join(projects, 'lovablood')
const own = f => join(dir(), '.lovablood', f)
const text = f => readFileSync(join(dir(), f), 'utf8')
const head = () => git(dir(), 'rev-parse', 'HEAD')
const patch = async () => { const r = await fetch(`${at}/api/p/lovablood/export`); return r.status === 200 ? r.text() : r.status }
const save = async (path, content) => { assert.equal((await post('/api/p/lovablood/ask', { mode: 'file', pick: path, new: content })).status, 200); const p = await finished(); assert.equal(p.events.at(-1).kind, 'version', JSON.stringify(p.events.slice(-4))); return p }
const move = async (more = {}) => { const r = await post('/api/p/lovablood/lab/move', { pick: head(), ...more }); assert.equal(r.status, 200, await r.text()) }
const withModel = { provider: 'local', model: 'scripted' }
/// A project on the source `from` with these files changed by hand, under a Lovablood that has `to`.
async function change(from, to, files) {
  projects = join(home, 'projects' + ++made)
  await serve(from)
  assert.equal((await post('/api/lab')).status, 200)
  const p = await finished()
  assert.equal(p.lab.ready, true, JSON.stringify(p.events))
  for (const [f, content] of Object.entries(files)) await save(f, content)
  await serve(to)
}
/// The patch gives a clean checkout of `source` the files that the Lab has.
async function fits(source) {
  const to = join(home, 'the.patch'), clean = join(home, 'clean' + ++made)
  writeFileSync(to, await patch())
  cpSync(source.source, clean, { recursive: true })
  git(clean, 'apply', to); git(clean, 'add', '-A')
  assert.equal(git(clean, 'write-tree'), git(dir(), 'rev-parse', 'HEAD^{tree}'))
}
/// Everything that must be there after a move that came to nothing.
const state = async () => ({ head: head(), log: git(dir(), 'log', '--format=%H'), dirty: git(dir(), 'status', '--porcelain'), patch: await patch(), files: git(dir(), 'ls-files', '-s'), moving: existsSync(own('moving.json')) })
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }

const one = install(first)
const mine = { 'small/small.blood': greet('Hello from me', 'Bye'), 'docs/notes.md': lines('# Notes', '', 'One', 'Mine') }
// It needs another package, says goodbye differently and has a new file.
const two = install({ ...first, 'small/small.blood': greet('Hello', 'So long'), 'package.lock': lock('pack-two'), 'docs/new.md': 'New\n', 'AGENTS.md': 'The second source.\n' })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(30000)
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const open = async () => { await page.goto(at); await page.evaluate(() => { localStorage.clear(); localStorage.setItem('vein:choice', 'local scripted') }); await page.goto(at); await page.locator('main').getByRole('button', { name: 'Lovablood', exact: true }).click(); await page.locator('.lab').waitFor() }
const press = name => page.getByRole('button', { name, exact: true }).click()
try {
  let old
  await step('a change goes onto the new source and passes again', async () => {
    await change(one, two, mine)
    old = await state()
    assert.match(old.patch, new RegExp(`Made for: commit ${one.commit}\nThat source is git's tree ${one.tree}\\.`))
    await fits(one)
    assert.equal((await post('/api/p/lovablood/lab/move', { pick: head() }, {})).status, 403, 'it takes orders from other sites')
    assert.equal((await post('/api/p/lovablood/lab/move', { pick: one.commit })).status, 409, 'it moved a version that was not on screen')
    await open()
    await page.getByText(`from commit ${two.commit}`, { exact: false }).waitFor()
    await shot('move-offer')
    await press('Move to the newest version')
    await page.getByRole('button', { name: 'Move to the newest version' }).waitFor({ state: 'detached' })
    const p = await finished()
    assert.deepEqual(p.versions.slice(0, 3).map(v => v.title), ["Moved the change to Lovablood's newest source", "Lovablood's newest source", 'Edited docs/notes.md by hand'], JSON.stringify(p.events))
    assert.deepEqual([p.lab.old, p.lab.stuck, p.lab.ready, p.lab.origin], [false, false, true, `commit ${two.commit}`])
    assert.equal(text('small/small.blood'), greet('Hello from me', 'So long'))
    assert.deepEqual(p.lab.changed.map(t => t.path), ['docs/notes.md', 'small/small.blood'])
    const now = await state()
    assert.match(now.patch, new RegExp(`Made for: commit ${two.commit}\nThat source is git's tree ${two.tree}\\.`))
    assert.deepEqual([now.dirty, now.moving, git(dir(), 'rev-parse', 'HEAD~2')], ['', false, old.head])
    await fits(two)
    assert.equal((await post('/api/p/lovablood/lab/move', { pick: head() })).status, 409, 'it moved to where it is')
    // What later versions are made from stays the new source.
    await save('docs/notes.md', lines('# Notes', '', 'One', 'Mine', 'More'))
    await fits(two)
  })

  await step('going back gives the old source with its packages, and forward again the new one', async () => {
    const moved = head()
    assert.equal((await post(`/api/p/lovablood/restore/${old.head}`)).status, 200)
    let p = await finished()
    assert.deepEqual([p.lab.old, p.lab.ready, p.lab.origin], [true, true, `commit ${one.commit}`], JSON.stringify(p.events.slice(-6)))
    assert.equal(git(dir(), 'rev-parse', 'HEAD^{tree}'), git(dir(), 'rev-parse', old.head + '^{tree}'))
    await fits(one)
    assert.equal((await post(`/api/p/lovablood/restore/${moved}`)).status, 200)
    p = await finished()
    assert.deepEqual([p.lab.old, p.lab.ready], [false, true])
    await fits(two)
  })

  await step('a source without a change moves too, and a change that the new source has already ends', async () => {
    await change(one, two, {})
    await move()
    let p = await finished()
    assert.deepEqual([p.versions.length, p.lab.old, p.lab.changed.length, git(dir(), 'rev-parse', 'HEAD^{tree}')], [2, false, 0, two.tree])
    await change(one, install({ ...first, 'docs/notes.md': mine['docs/notes.md'] }), { 'docs/notes.md': mine['docs/notes.md'] })
    await move()
    p = await finished()
    assert.deepEqual([p.versions.length, p.lab.old, p.lab.changed.length], [3, false, 0], JSON.stringify(p.events))
  })

  const apart = { 'small/small.blood': greet('Hello <b>from me', 'Bye'), 'docs/notes.md': lines('# Notes', '', 'One and mine'), 'docs/gone.md': 'Gone, but mine\n' }
  const four = install(Object.fromEntries(Object.entries({ ...first, 'small/small.blood': greet('Good day', 'Bye'), 'docs/notes.md': lines('# Notes', '', 'Uno'), 'AGENTS.md': 'The fourth source.\n' }).filter(([f]) => f !== 'docs/gone.md')))
  await step('where the two don\'t fit is shown, and nothing changes', async () => {
    await change(one, four, apart)
    old = await state()
    await open()
    await press('Move to the newest version')
    await page.getByText("Your change doesn't fit the newest source yet. Nothing moved, and nothing is lost.").waitFor()
    await page.getByText('small/small.blood, line 3').waitFor()
    await page.getByText('pub fn hello() -> str { "Hello <b>from me" }', { exact: false }).first().waitFor()
    await page.locator('.apart').getByText('Good day', { exact: false }).waitFor()
    await page.getByText('You changed it, and the new source has no such file any more.').waitFor()
    await page.getByRole('button', { name: 'Try again' }).waitFor()
    await page.getByRole('button', { name: 'Put the change on the new source' }).waitFor()
    await shot('move-apart')
    const p = await finished()
    assert.deepEqual(p.lab.places.map(x => [x.path, x.line, x.mine, x.new]), [['docs/gone.md', 0, '', ''], ['docs/notes.md', 3, 'One and mine\n', 'Uno\n'], ['small/small.blood', 3, 'pub fn hello() -> str { "Hello <b>from me" }\n', 'pub fn hello() -> str { "Good day" }\n']])
    assert.deepEqual(await state(), old)
    assert.equal(p.lab.ready, true, 'the build of the old version is gone')
  })

  await step('a model that fails to fit them loses nothing either', async () => {
    // It has no answer at all, and then it leaves the marks where no compiler looks.
    model.script.push({ status: 400, message: 'no' })
    await move(withModel)
    await finished()
    assert.deepEqual(await state(), old)
    model.script.length = 0
    model.script.push({ tool: 'write_file', input: { path: 'small/small.blood', content: greet('Good day from me', 'Bye') } }, ...Array(8).fill({ text: 'Done.' }))
    const before = model.seen.length
    await move(withModel)
    const p = await finished()
    assert.ok(model.seen.slice(before).some(s => /still have git's marks[^]*docs\/gone\.md, docs\/notes\.md\./.test(s.body.messages.at(-1).content)), 'the marks were not noticed')
    assert.deepEqual(await state(), old)
    assert.equal(p.lab.stuck, true)
  })

  await step('a model fits them when asked, with both sides in front of it', async () => {
    model.script.length = 0
    model.script.push(
      { tool: 'read_file', input: { path: 'docs/notes.md' } },
      { tool: 'write_file', input: { path: 'small/small.blood', content: greet('Good day from me', 'Bye') } },
      { tool: 'write_file', input: { path: 'docs/notes.md', content: lines('# Notes', '', 'Uno and mine') } },
      { tool: 'remove_file', input: { path: 'docs/gone.md' } }, { text: 'Both are there.' })
    const before = model.seen.length
    await open()
    await page.getByRole('button', { name: 'Let a model fit them together' }).waitFor()
    await move(withModel)
    const p = await finished()
    const [ask, read] = model.seen.slice(before).map(s => s.body.messages)
    assert.match(ask.at(-1).content, /docs\/gone\.md: You changed it[^]*<patch>[^]*Hello <b>from me/)
    assert.match(model.seen[before].body.messages[0].content, /The fourth source\./)
    assert.match(read.at(-1).content, /<<<<<<< the person's change\nOne and mine\n\|\|\|\|\|\|\| [^]*\nOne\n=======\nUno\n>>>>>>> the new source/)
    assert.deepEqual([p.lab.old, p.lab.stuck, p.lab.ready], [false, false, true], JSON.stringify(p.events.slice(-8)))
    assert.deepEqual(p.lab.changed.map(t => t.path), ['docs/notes.md', 'small/small.blood'])
    assert.deepEqual([git(dir(), 'rev-parse', 'HEAD~2'), git(dir(), 'status', '--porcelain')], [old.head, ''])
    await fits(four)
    await page.reload()
    await page.getByRole('heading', { name: '2 files changed' }).waitFor()
    await shot('move-fitted')
  })

  await step('two that git can join and the checks refuse are not joined', async () => {
    const five = install({ ...first, 'small/small.blood': first['small/small.blood'].replace('pub fn bye()', 'pub fn farewell()') })
    await change(one, five, { 'small/more.blood': 'namespace small\n\npub fn twice() -> str { "${bye()} ${bye()}" }\n' })
    old = await state()
    await move()
    const p = await finished()
    assert.deepEqual([p.lab.stuck, p.lab.places.length], [true, 0])
    assert.match(p.lab.report, /bye/)
    assert.deepEqual(await state(), old)
    await open()
    await page.getByText('the two together don\'t pass', { exact: false }).waitFor()
    await shot('move-refused')
  })

  const slow = install({ ...first, slow: 'yes\n', 'docs/notes.md': lines('# Two', '', 'One') })
  const checking = async () => { await move(); await until('the build', async () => (await project()).events.at(-1).text.startsWith('Tests: passed')); assert.match(text('docs/notes.md'), /# Two/) }
  await step('stopping halfway puts everything back, also when git was in the middle', async () => {
    await change(one, slow, { 'small/small.blood': mine['small/small.blood'] })
    old = await state()
    await checking()
    writeFileSync(join(dir(), '.git/index.lock'), '')
    assert.equal((await post('/api/p/lovablood/stop')).status, 200)
    assert.deepEqual(await state(), old)
  })

  await step('a move that ended with the computer is put back when Lovablood is there again', async () => {
    await checking()
    writeFileSync(join(dir(), '.git/index.lock'), '')
    await endAll(home, [server])
    server = undefined
    assert.notDeepEqual(git(dir(), 'status', '--porcelain'), '')
    await serve(slow)
    await project()
    await until('the way back', async () => !existsSync(own('moving.json')) && !(await project()).running)
    assert.deepEqual(await state(), old)
    assert.match((await project()).events.at(-1).text, /cut off/)
    // A request that comes before anyone looks must not take the new source for the person's change.
    // An open page looks every moment, and then a worker puts the folder back first.
    await page.goto('about:blank')
    await checking()
    await endAll(home, [server])
    server = undefined
    await serve(one)
    await save('docs/old.md', 'Mine\n')
    assert.deepEqual(git(dir(), 'diff', '--name-only', old.head, 'HEAD'), 'docs/old.md')
  })

  await step('a file changed outside Lovablood stops a move before it begins', async () => {
    await serve(two)
    appendFileSync(join(dir(), 'docs/notes.md'), 'By hand\n')
    const was = await state()
    await move()
    const p = await finished()
    assert.match(p.events.at(-1).text, /outside Lovablood/)
    assert.deepEqual(await state(), was)
  })
  console.log('all passed')
} catch (error) { await page.screenshot({ path: join(tmpdir(), 'lab-move-failed.png') }).catch(() => {}); throw error } finally { await cleanUp(home, [server], browser, model) }
