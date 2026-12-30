// The npm package as someone gets it: packed, installed in an empty folder, and used with the Lovablood
// that scripts/build.sh made.
//   node tests/npm.mjs
// In the Lab: never, because it needs npm
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort } from './suite.mjs'

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-npm-'))
const port = await freePort()
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_HOME: join(home, 'projects'), LOVABLOOD_PORT: String(port) }
const at = join(home, 'project')
mkdirSync(at)
writeFileSync(join(at, 'package.json'), '{"type":"module"}')
const npm = (...args) => execFileSync('npm', [...args, '--no-audit', '--no-fund', '--offline'], { cwd: at, env, encoding: 'utf8' })
const [pack] = JSON.parse(npm('pack', join(root, 'npm'), '--json'))
assert.deepEqual(pack.files.map((f) => f.path).sort(), ['LICENSE', 'README.md', 'cli.js', 'index.d.ts', 'index.js', 'package.json'])
npm('install', `./${pack.filename}`)
const cli = (...args) => spawnSync(join(at, 'node_modules/.bin/lovablood'), args, { env, encoding: 'utf8' })
const program = (code) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { tools, use, installed } from 'lovablood'\n${code}`], { cwd: at, env, encoding: 'utf8' })

let r = cli()
assert.equal(r.status, 1)
assert.match(r.stderr, /npx lovablood install/)
assert.match(program(`await use('list_apps').catch((e) => console.log(installed(), e.message))`).stdout, /^false .*npx lovablood install/)
console.log('ok  says how to install')

mkdirSync(join(home, '.local/share'), { recursive: true })
symlinkSync(root, join(home, '.local/share/lovablood'))
assert.ok(cli('version').stdout.startsWith(`Lovablood ${pack.version}`))
assert.match(program(`console.log(await tools())`).stdout, /create_app/)
r = program(`await use('create_app', { name: 'x' }).catch((e) => console.log(e.message))`)
assert.match(r.stdout, /isn't running/)
console.log('ok  the command and the list of tools')

const studio = spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: 'ignore' })
try {
  for (let i = 0; i < 100; i++) { try { await fetch(`http://localhost:${port}/`); break } catch { await new Promise((ok) => setTimeout(ok, 100)) } }
  r = program(`console.log(await use('create_app', { name: "Ana's tips" })); console.log(await use('list_apps')); await use('read_app', { app: 'nope' }).catch((e) => console.log('refused:', e.message))`)
  assert.match(r.stdout, /^Created the app "ana-s-tips"[\s\S]*^.*ana-s-tips.*$[\s\S]*^refused: .*nope/m, r.stdout + r.stderr)
  console.log('ok  makes an app from a program')
} finally {
  await cleanUp(home, [studio])
}

