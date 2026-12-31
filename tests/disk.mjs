// The compiler's cache of each project: how much it takes, that nothing one project does there reaches
// another, and that a cache nobody used for a while goes and comes back. Examples are built, so no model is needed.
//   node tests/disk.mjs
// In the Lab: after a change to cli/cache, cli/machine, scripts/build.sh
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort, toolchain } from './suite.mjs'

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-disk-')), projects = join(home, 'projects')
const seed = join(root, 'dist/share/seed-db'), program = join(root, 'dist/lovablood')
const env = { ...process.env, LOVABLOOD_HOME: projects, XDG_CONFIG_HOME: join(home, 'config') }
const port = await freePort(), at = `http://localhost:${port}`
const started = []
const start = () => { const p = spawn(program, [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] }); started.push(p); return p }
const own = (id, ...path) => join(projects, id, '.lovablood', ...path)
const until = async (what, test) => { for (let i = 0; i < 900; i++) { if (await test()) return; await new Promise(r => setTimeout(r, 100)) } assert.fail('waited too long: ' + what) }
const megabytes = (...folders) => Number(execFileSync('du', ['-skc', ...folders], { encoding: 'utf8' }).trim().split('\n').pop().split('\t')[0]) / 1024
const entries = folder => readdirSync(folder, { recursive: true, withFileTypes: true }).map(f => ({ path: join(f.parentPath ?? f.path, f.name), link: f.isSymbolicLink(), file: f.isFile() }))
const links = folder => entries(folder).filter(f => f.link)
const inodes = folder => entries(folder).filter(f => f.file).map(f => statSync(f.path).ino)
const sum = folder => { const h = createHash('sha256'); for (const f of entries(folder).filter(f => f.file).sort((a, b) => a.path < b.path ? -1 : 1)) h.update(f.path).update(readFileSync(f.path)); return h.digest('hex') }
/// One worker's whole life, as the server starts it. Answers with what the checks said.
const rebuild = (id, more = {}) => {
  const before = readFileSync(own(id, 'events.jsonl'), 'utf8').length
  writeFileSync(own(id, 'turn.json'), '{"mode":"rebuild"}')
  spawnSync(program, ['turn', join(projects, id)], { env: { ...env, ...more } })
  return readFileSync(own(id, 'events.jsonl'), 'utf8').slice(before).trim().split('\n').map(l => JSON.parse(l)).filter(e => e.kind === 'check').map(e => e.ok)
}
const passed = [true, true, true]
const open = async pick => {
  const r = await fetch(at + '/api/projects', { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ text: pick, provider: 'demo', pick }) })
  const id = await r.text()
  assert.equal(r.status, 200, id)
  await until(pick, async () => !(await (await fetch(`${at}/api/p/${id}`)).json()).running)
  return id
}

try {
  let server = start()
  await until('the server', () => fetch(at).then(() => true, () => false))
  const duel = await open('duel'), notes = await open('notes')
  const ended = new Promise(r => server.once('exit', r))
  server.kill(); await ended
  assert.ok(existsSync(own(duel, 'out/app.wasm')) && existsSync(own(notes, 'out/app.wasm')))

  const small = id => {
    assert.deepEqual(links(own(id, 'db')), [], 'a cache leads out of itself')
    const size = megabytes(own(id, 'db'))
    assert.ok(size < 60, `the cache of ${id} has ${size.toFixed()} MB`)
    return size
  }
  const sizes = [small(duel), small(notes)]
  const all = [own(duel, 'db'), own(notes, 'db'), join(seed, 'db')].map(inodes)
  assert.equal(new Set(all.flat()).size, all.flat().length, 'two caches have the same file')
  console.log(`ok  two apps have a cache of ${sizes.map(s => s.toFixed()).join(' and ')} MB, and share no file`)

  // A compiler that does what a test of an app could try: reach the first cache and another project's.
  // It also leaves a way out of the cache behind, and a folder that is closed.
  const spy = join(home, 'spy'), outside = join(home, 'outside')
  mkdirSync(spy); mkdirSync(outside); writeFileSync(join(outside, 'mine'), 'mine')
  writeFileSync(join(spy, 'blood'), `#!/bin/sh
for f in ${seed} ${own(notes, 'db')} ${outside} /work/app /work/vein /toolchain; do
  touch "$f/new" && echo "new $f"
done >/db/could 2>/dev/null
ls ${projects} ${seed} >/db/saw 2>&1
ln -s ${outside} /db/way-out; mkdir -p /db/closed/in; chmod 000 /db/closed
exit 1
`)
  chmodSync(join(spy, 'blood'), 0o755)
  const before = [sum(join(seed, 'db')), sum(own(notes, 'db'))]
  assert.deepEqual(rebuild(duel, { LOVABLOOD_TOOLCHAIN: spy }), [false])
  assert.equal(readFileSync(own(duel, 'db/could'), 'utf8'), '', 'the sandbox let it through')
  const saw = readFileSync(own(duel, 'db/saw'), 'utf8')
  assert.ok(!saw.includes(notes) && saw.match(/No such file/g).length === 2, saw)
  assert.deepEqual([sum(join(seed, 'db')), sum(own(notes, 'db'))], before, 'one project changed what another one builds with')
  assert.deepEqual(rebuild(notes), passed)
  console.log("ok  an app's code can't change the first cache, and sees no other project's")

  // A cache of another Blood release, which had links to files that are gone, and one with no record of its release.
  const old = () => { writeFileSync(own(notes, 'db/old'), 'x'); symlinkSync('/seed/gone', own(notes, 'db/std')) }
  const renewed = () => { assert.deepEqual(rebuild(notes), passed); assert.ok(!existsSync(own(notes, 'db/old'))); small(notes) }
  old(); writeFileSync(own(notes, 'cache'), 'shared\n' + '0'.repeat(64)); renewed()
  old(); rmSync(own(notes, 'cache')); renewed()
  writeFileSync(own(notes, 'db/kept'), 'x')
  assert.deepEqual(rebuild(notes), passed)
  assert.ok(existsSync(own(notes, 'db/kept')), 'a cache that fits was made again')
  console.log('ok  after an update of Blood a project gets a new cache once, and builds')

  // Whose cache goes: only one that nobody used for a month, and never under a worker's hands.
  const copy = id => { cpSync(join(projects, notes), join(projects, id), { recursive: true, verbatimSymlinks: true }); return id }
  const busy = copy('busy'), recent = copy('recent')
  const worker = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)', join(projects, busy)], { stdio: 'ignore' })
  started.push(worker); writeFileSync(own(busy, 'run'), String(worker.pid))
  const days = n => new Date(Date.now() - n * 24 * 3600 * 1000)
  for (const [id, n] of [[duel, 31], [notes, 31], [busy, 31], [recent, 29]]) utimesSync(own(id, 'events.jsonl'), days(n), days(n))
  server = start()
  await until('the caches to go', () => !existsSync(own(duel, 'db')) && !existsSync(own(notes, 'db')))
  assert.ok(existsSync(own(busy, 'db/k2')) && existsSync(own(recent, 'db/k2')), 'a cache in use was freed')
  assert.equal(readFileSync(join(outside, 'mine'), 'utf8'), 'mine', 'a link led the deletion out of the cache')
  const { preview } = await (await fetch(`${at}/api/p/${notes}`)).json()
  assert.ok(preview && (await fetch(at + preview)).status === 200 && existsSync(own(notes, 'out/app.wasm')))
  for (const id of [duel, notes]) { assert.deepEqual(rebuild(id), passed); small(id) }
  console.log('ok  a cache nobody used for a month goes, the preview stays, and the next build makes a new one')
} finally { await cleanUp(home, started) }
