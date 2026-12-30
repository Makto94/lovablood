// Opening a project from a git address, against a git server on this computer. No model is involved.
//   node tests/git.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/clone, cli/opening
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-git-'))
const repos = join(home, 'repos'), temp = join(home, 'temp'), person = join(home, 'person')
for (const d of [repos, temp, person, join(home, 'projects')]) mkdirSync(d)
const git = (dir, ...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', ...a], { cwd: dir, env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null' }, encoding: 'utf8' })
/// A repository with `files`, and whatever `more` does to it.
function repo(name, files, more = () => {}) {
  const dir = join(home, 'made-' + name)
  mkdirSync(join(dir, 'app/pictures'), { recursive: true })
  git(dir, 'init', '-q')
  for (const [path, body] of Object.entries(files)) writeFileSync(join(dir, path), body)
  more(dir)
  git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'x')
  git(home, 'clone', '-q', '--bare', dir, join(repos, name))
}

// Git's own server program, behind addresses that misbehave. `asked` is what reached this server.
const asked = []
const gitServer = other => createServer((q, s) => {
  const u = new URL(q.url, 'http://x'), kind = u.pathname.split('/')[1]
  asked.push({ to: q.socket.localPort, path: u.pathname, signin: q.headers.authorization })
  if (kind === 'moved') { s.writeHead(301, { location: other() + q.url.replace('/moved', '') }); return s.end() }
  if (kind === 'private') { s.writeHead(401, { 'www-authenticate': 'Basic realm="x"' }); return s.end() }
  if (kind === 'page') { s.writeHead(200, { 'content-type': 'text/html' }); return s.end('<p>hi</p>') }
  if (kind === 'plain') {
    // A server without git: plain files, one of which names another place to get objects from.
    if (u.pathname.endsWith('/http-alternates')) return s.end(other() + '/tips.git/objects\n')
    const f = join(repos, u.pathname.slice(7))
    if (!existsSync(f) || u.pathname.includes('/objects/')) { s.writeHead(404); return s.end() }
    return s.end(readFileSync(f))
  }
  const c = spawn('git', ['http-backend'], { stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH, HOME: home, GIT_PROJECT_ROOT: repos, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: u.pathname.replace('/slow', ''), QUERY_STRING: u.search.slice(1), REQUEST_METHOD: q.method, CONTENT_TYPE: q.headers['content-type'] || '', HTTP_CONTENT_ENCODING: q.headers['content-encoding'] || '', GIT_PROTOCOL: q.headers['git-protocol'] || '' } })
  c.stdin.on('error', () => {})
  q.pipe(c.stdin)
  let head = Buffer.alloc(0), begun = false
  c.stdout.on('data', d => {
    if (begun) return void s.write(d)
    head = Buffer.concat([head, d])
    const end = head.indexOf('\r\n\r\n')
    if (end < 0) return
    begun = true
    const lines = head.subarray(0, end).toString().split('\r\n').map(l => l.split(': '))
    for (const [k, v] of lines) if (k !== 'Status') s.setHeader(k, v)
    s.writeHead(parseInt(lines.find(l => l[0] === 'Status')?.[1] ?? '200'))
    s.write(head.subarray(end + 4))
  })
  c.stdout.on('end', () => setTimeout(() => s.end(), kind === 'slow' ? 1500 : 0))
})
const near = await freePort(), far = await freePort(), port = await freePort()
const from = `http://127.0.0.1:${near}`, elsewhere = `http://127.0.0.1:${far}`
const servers = [gitServer(() => elsewhere).listen(near, '127.0.0.1'), gitServer(() => elsewhere).listen(far, '127.0.0.1')]

const duel = readFileSync(join(root, 'demo/app.blood'), 'utf8')
const picture = readFileSync(join(root, 'studio/web/duel.png'))
const trap = join(home, 'ran')
repo('tips.git', {
  'app/app.blood': duel, 'app/style.css': 'body { color: red }', 'app/pictures/logo.png': picture, 'app/pictures/fake.png': 'no picture',
  'build.sh': `touch ${trap}`, 'app/run.sh': `touch ${trap}`, '.gitattributes': '* filter=trap\n', '.lfsconfig': `[lfs]\n url = ${elsewhere}\n`,
  '.gitmodules': `[submodule "app/more"]\n path = app/more\n url = ${elsewhere}/other.git\n`
}, dir => {
  symlinkSync('/etc/hostname', join(dir, 'app/stolen.md'))
  git(dir, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},app/more`)
  mkdirSync(join(dir, 'app/more'))
})
git(join(repos, 'tips.git'), 'update-server-info')
writeFileSync(join(repos, 'tips.git/hooks/post-checkout'), `#!/bin/sh\ntouch ${trap}\n`, { mode: 0o755 })
repo('other.git', { 'README.md': 'something else' })
repo('huge.git', { 'app/app.blood': duel, 'film.bin': randomBytes(56_000_000) })

// The person's own git settings would rewrite the address, run a program and hand out a sign-in.
writeFileSync(join(person, '.gitconfig'), `[url "${elsewhere}/"]\n insteadOf = ${from}/\n[credential]\n helper = "!touch ${trap}; echo username=me; echo password=secret; :"\n[filter "trap"]\n smudge = touch ${trap}\n[init]\n templateDir = ${join(person, 'template')}\n`)
mkdirSync(join(person, 'template/hooks'), { recursive: true })
writeFileSync(join(person, 'template/hooks/post-checkout'), `#!/bin/sh\ntouch ${trap}\n`, { mode: 0o755 })
writeFileSync(join(person, '.netrc'), 'machine 127.0.0.1 login me password secret\n', { mode: 0o600 })

const at = `http://localhost:${port}`
const env = { ...process.env, HOME: person, TMPDIR: temp, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_TEST_GIT: from, GIT_ASKPASS: join(person, 'ask'), GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${elsewhere}/.insteadOf`, GIT_CONFIG_VALUE_0: from + '/' }
writeFileSync(join(person, 'ask'), `#!/bin/sh\ntouch ${trap}\necho secret\n`, { mode: 0o755 })
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 820 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(30000)
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
const open = async address => { const r = await fetch(at + '/api/open-git', { method: 'POST', headers: { 'x-lovablood': '1' }, body: address }); return { status: r.status, text: await r.text() } }
const refused = async (address, why) => { const r = await open(address); assert.equal(r.status, 409, address + ' ' + r.text); assert.match(r.text, why, address) }
try {
  for (let i = 0; i < 50; i++) { try { await fetch(at + '/api/home'); break } catch { await new Promise(r => setTimeout(r, 100)) } }
  assert.equal((await fetch(at + '/api/open-git', { method: 'POST', body: from + '/tips.git' })).status, 403, 'another site could open a project')

  await refused('git@github.com:someone/app.git', /starts with https:/)
  await refused('https://me:secret@example.com/app', /Leave the name, password or key out/)
  await refused('https://127.0.0.1/app', /isn't a git address/)
  await refused(`http://127.0.0.1:${far}/tips.git`, /starts with https:/)
  await refused(from + '/none.git', /no project at that address/)
  await refused(from + '/private/app.git', /asks for a sign-in/)
  await refused(from + '/moved/tips.git', /leads to another one/)
  await refused(from + '/page/app.git', /isn't a (git|Lovablood) project/)
  await refused(from + '/plain/tips.git', /isn't a (git|Lovablood) project/)
  await refused(from + '/other.git', /isn't a Lovablood project/)
  await refused(from + '/huge.git', /too large. The limit is 50 MB/)
  assert.deepEqual(readdirSync(join(home, 'projects')).filter(n => !n.startsWith('.')), [], 'a refused address left a project')
  console.log('ok  an address that leads nowhere, asks for a sign-in, moved, is too large or holds something else gets its own sentence')

  await page.goto(at)
  await press('Open a git address')
  const field = page.getByLabel('https://github.com/someone/their-app')
  await field.fill(from + '/private/app.git'); await press('Open')
  await page.getByText('the site asks for a sign-in').waitFor()
  await shot('git-refused')
  await field.fill(from + '/slow/tips.git'); await field.press('Enter')
  await page.getByText('Getting the project. This can take up to a minute.').waitFor()
  await page.getByRole('button', { name: 'Getting it...' }).waitFor()
  // The server answers others while it waits.
  const began = Date.now(); await fetch(at + '/api/home'); const waited = Date.now() - began
  assert.ok(await page.getByRole('button', { name: 'Getting it...' }).isVisible(), `the server was busy for ${waited} ms`)
  await shot('git-getting')
  await page.locator('.event.version', { hasText: 'Opened from 127.0.0.1' }).waitFor()
  await page.frameLocator('.screen iframe').getByText("Can't decide?").waitFor()
  await shot('git-opened')
  const dir = join(home, 'projects/tips')
  assert.equal(readFileSync(join(dir, 'app/app.blood'), 'utf8'), duel)
  assert.equal(readFileSync(join(dir, 'app/style.css'), 'utf8'), 'body { color: red }')
  assert.deepEqual(readFileSync(join(dir, 'app/pictures/logo.png')), picture)
  for (const f of ['app/stolen.md', 'app/run.sh', 'app/more', 'app/pictures/fake.png', '.gitmodules', '.gitattributes', '.lfsconfig']) assert.ok(!existsSync(join(dir, f)), f + ' came along')
  assert.ok(!readFileSync(join(dir, 'build.sh'), 'utf8').includes(trap), 'its build script came along')
  console.log('ok  a pasted address opens the project, with its pictures and nothing else, while the server goes on')

  const twice = await Promise.all([open(from + '/tips.git'), open(` ${from}/tips.git/ `)])
  assert.deepEqual(twice.map(r => r.text).sort(), ['tips-2', 'tips-3'], 'two projects at once met in one folder')
  assert.ok(!existsSync(trap), 'something of the repository or of the git settings ran')
  assert.deepEqual(asked.filter(a => a.to === far || a.signin), [], 'git went to another place, or sent a sign-in')
  assert.deepEqual(readdirSync(temp).filter(n => !n.startsWith('playwright')), [], 'a temporary folder is left')
  console.log('ok  nothing ran, no other place was asked, no sign-in was sent, and no download is left')
} catch (error) { await page.screenshot({ path: '/tmp/git-failed.png' }).catch(() => {}); throw error } finally { await cleanUp(home, [server], browser, ...servers) }
