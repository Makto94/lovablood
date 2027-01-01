// What the suites share in tests/suite.mjs: a cleanup that leaves nothing running and touches nobody
// else's work, a failure that keeps its own words, and the toolchain. It needs no build and no browser.
//   node tests/cleanup.mjs
// In the Lab: after a change to tests/, scripts/install-blood
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort, isOwnFolder } from './suite.mjs'

const here = new URL('.', import.meta.url).pathname
const lives = pid => { const r = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim(); return r !== '' && r[0] !== 'Z' }
const pidIn = async file => { for (let i = 0; i < 100; i++) { if (existsSync(file) && readFileSync(file, 'utf8').trim()) return Number(readFileSync(file, 'utf8')); await new Promise(r => setTimeout(r, 50)) } throw new Error('never started: ' + file) }

// A stand-in for Lovablood: a server, a clock that names only the server, and a worker in a session
// of its own, whose child names nothing and never stops writing.
function studio() {
  const home = mkdtempSync(join(tmpdir(), 'lovablood-cleanup-')), work = join(home, 'work')
  mkdirSync(work)
  const script = join(home, 'worker.sh')
  writeFileSync(script, 'cd "$1"; sh -c \'echo $$ > ../child; i=0; while :; do i=$((i+1)); mkdir -p "d$i"; : > "d$i/f"; done\' & echo $$ > ../worker; wait\n')
  const server = spawn('sh', ['-c', `cd "$DIR"; perl -e 'use POSIX; setsid(); exec @ARGV' sh worker.sh "$DIR/work" & sh -c 'echo $$ > clock; while :; do sleep 1; done' clock $$ & while :; do sleep 1; done`], { env: { ...process.env, DIR: home }, stdio: 'ignore' })
  return { home, server, pids: async () => [server.pid, await pidIn(join(home, 'worker')), await pidIn(join(home, 'child')), await pidIn(join(home, 'clock'))] }
}

const mine = studio(), other = studio()
try {
  const pids = await mine.pids(), theirs = await other.pids()
  // The server is already gone, as after a crash, and the rest goes on without it.
  const gone = new Promise(r => mine.server.once('exit', r))
  mine.server.kill('SIGKILL'); await gone
  assert.deepEqual(pids.map(lives), [false, true, true, true])
  await cleanUp(mine.home, [mine.server])
  assert.deepEqual(pids.map(lives), [false, false, false, false], 'something outlived the cleanup')
  assert.ok(!existsSync(mine.home), 'the folder is still there')
  assert.ok(!process.exitCode, 'the cleanup failed')
  assert.deepEqual(theirs.map(lives), [true, true, true, true], "another suite's processes were ended")
  console.log('ok  the cleanup ends a server, its clock and its workers, and nobody else\'s')
} finally { await cleanUp(mine.home, [mine.server]); await cleanUp(other.home, [other.server]) }

const run = (code, env = {}) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { cleanUp, blood, toolchain } from ${JSON.stringify(join(here, 'suite.mjs'))}\n${code}`], { encoding: 'utf8', env: { ...process.env, ...env } })
const broken = "{ close() { throw new Error('the cleanup broke') } }"
const box = mkdtempSync(join(tmpdir(), 'lovablood-toolchain-'))
const failed = run(`try { throw new Error('the reason it failed') } finally { await cleanUp(process.env.BOX, [], ${broken}) }`, { BOX: box })
assert.equal(failed.status, 1)
assert.match(failed.stderr, /The cleanup failed:[^]*throw new Error\('the reason it failed'\)[^]*Error: the reason it failed/)
assert.equal(run(`await cleanUp(process.env.BOX, [], ${broken})`, { BOX: box }).status, 1, 'a failed cleanup passed')
for (const wrong of ['', undefined, '/', tmpdir(), join(tmpdir(), 'lovablood-')]) assert.ok(!isOwnFolder(wrong), wrong + ' was taken for a suite\'s folder')
assert.ok(isOwnFolder(box))
console.log('ok  a suite that fails prints its own error, and a failed cleanup is a failure too')

mkdirSync(box, { recursive: true })
try {
  writeFileSync(join(box, 'blood'), '#!/bin/sh\n', { mode: 0o755 })
  const says = 'console.log(blood, toolchain, process.env.BLOOD, process.env.LOVABLOOD_TOOLCHAIN)'
  const named = run(says, { BLOOD: join(box, 'blood') }).stdout.trim().split(' ')
  assert.ok(named[0].endsWith(join(box, 'blood')) && named[1].endsWith(box), named.join(' '))
  assert.deepEqual(named.slice(2), named.slice(0, 2))
  const pinned = readFileSync(join(here, '../scripts/install-blood.sh'), 'utf8').match(/^VERSION=(.+)$/m)[1]
  assert.ok(run(says, { BLOOD: '', PATH: '/usr/bin:/bin' }).stdout.includes(`/toolchains/v${pinned}/blood `), 'not the pinned ' + pinned)
} finally { rmSync(box, { recursive: true, force: true }) }
for (const f of readdirSync(here).filter(f => f.endsWith('.mjs') && !['suite.mjs', 'cleanup.mjs'].includes(f))) {
  const text = readFileSync(join(here, f), 'utf8')
  if (!text.includes('mkdtempSync(join(tmpdir()')) continue
  assert.ok(text.includes('await cleanUp(home, ') && !/rmSync\(home,|process\.pid %|\.blood\/toolchains/.test(text), f + ' has its own start-up or cleanup: use tests/suite.mjs')
}
// The Lab runs the suites that fit a change by this line (cli/suites.blood), and names in it that lead nowhere fit nothing.
const root = join(here, '..'), all = d => readdirSync(d, { withFileTypes: true }).flatMap(f => ['.git', 'dist', 'node_modules'].includes(f.name) ? [] : f.isDirectory() ? all(join(d, f.name)) : [join(d, f.name).slice(root.length + 1)])
const paths = all(root)
for (const f of readdirSync(here).filter(f => f.endsWith('.mjs'))) {
  const says = readFileSync(join(here, f), 'utf8').match(/^\/\/ In the Lab: (?:after every change|never, because \S.*[^.]|after a change to (\S+(?:, \S+)*))$/m)
  assert.ok(says, f + ' has no line that says when the Lab runs it, such as "// In the Lab: after a change to cli/csv, studio/data"')
  for (const start of says[1]?.split(', ') ?? []) assert.ok(paths.some(p => p.startsWith(start)), `${f} is for ${start}, and no file begins with that`)
}
console.log('ok  every file here says after which changes the Lab runs it')
assert.notEqual(await freePort(), await freePort())
console.log('ok  every suite uses the pinned toolchain or the one BLOOD names, a free port, and this cleanup')
