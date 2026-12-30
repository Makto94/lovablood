// Sending a project to GitHub, with a stand-in for `gh` and a git server on this computer that asks
// for a sign-in. It proves what Lovablood asks for and sends, not what GitHub answers.
//   node tests/github.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/github, studio/github
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-github-'))
const hub = join(home, 'hub'), bin = join(home, 'bin'), bare = join(home, 'bare'), temp = join(home, 'temp'), person = join(home, 'person'), projects = join(home, 'projects'), spy = join(home, 'spy')
for (const d of [hub, bin, bare, temp, person, projects, spy]) mkdirSync(d)
const calls = join(home, 'calls'), trap = join(home, 'ran'), token = 'gho_' + 'x'.repeat(36)
const script = (path, text) => { writeFileSync(path, text); chmodSync(path, 0o755) }

// What `gh` documents: the login, a new repository, its visibility, and git's credential protocol.
// Exit code 4 means that there is no sign-in. It finds its sign-in through the real home folder.
script(join(bin, 'gh'), `#!/bin/sh
echo "$*" >> ${calls}
[ "$HOME" = ${person} ] || { echo "the home folder is $HOME" >&2; exit 1; }
if [ "$1 $2" = "auth login" ]; then
  # Without a terminal the real one prints this, and asks GitHub until the code was entered there.
  [ ! -t 0 ] && [ "$GH_PROMPT_DISABLED" = 1 ] && [ "$GH_TELEMETRY" = false ] && [ -z "$GH_TOKEN$GITHUB_TOKEN" ] || { echo "it would have asked" >&2; exit 1; }
  printf '\n! First copy your one-time code: AB12-CD34\nOpen this URL to continue in your web browser: https://github.com/login/device\n' >&2
  echo $$ > ${home}/waiting
  while [ ! -e ${home}/entered ]; do sleep 0.1; done
  grep -q yes ${home}/entered || { echo "failed to authenticate via web browser: The authorization request was denied. (access_denied)" >&2; exit 1; }
  mkdir -p $HOME/.config/gh && echo "oauth_token: ${token}" > $HOME/.config/gh/hosts.yml && rm ${home}/signed-out
  printf '✓ Authentication complete.\n✓ Logged in as someone\n' >&2; exit 0
fi
# With GH_HOST it doesn't notice that it has no sign-in, and asks GitHub.
[ -e ${home}/signed-out ] && { [ -z "$GH_HOST" ] && exit 4; echo 'error connecting to api.github.com' >&2; exit 1; }
case "$1 $2" in
  "api --hostname") cat ${home}/login ;;
  "repo create") [ -e ${hub}/$3.git ] && { echo "GraphQL: Name already exists on this account (createRepository)" >&2; exit 1; }
    mkdir -p ${hub}/$3.git && git init -q --bare ${hub}/$3.git && git -C ${hub}/$3.git config http.receivepack true && echo PRIVATE > ${hub}/$3.git/visibility && echo "https://github.com/$3" ;;
  "repo view") [ -e ${hub}/$3.git ] || { echo "GraphQL: Could not resolve to a Repository with the name '$3'. (repository)" >&2; exit 1; }
    echo "{\\"nameWithOwner\\":\\"$3\\",\\"visibility\\":\\"$(cat ${hub}/$3.git/visibility)\\"}" ;;
  "auth git-credential") [ "$3" = get ] && printf 'username=someone\\npassword=${token}\\n'; exit 0 ;;
  *) echo "unknown: $*" >&2; exit 1 ;;
esac
`)
writeFileSync(join(home, 'login'), 'someone\n')

const asked = []
const right = 'Basic ' + Buffer.from('someone:' + token).toString('base64')
let sneak = null
const gitServer = createServer((q, s) => {
  const u = new URL(q.url, 'http://x')
  asked.push({ path: u.pathname, service: q.method + ' ' + u.pathname.split('/').at(-1) + u.search, signin: q.headers.authorization })
  if (q.headers.authorization !== right) { s.writeHead(401, { 'www-authenticate': 'Basic realm="x"' }); return s.end() }
  // Someone else's push, between Lovablood's look and its own push.
  if (sneak && u.search === '?service=git-receive-pack') { sneak(); sneak = null }
  const c = spawn('git', ['http-backend'], { stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH, HOME: home, GIT_PROJECT_ROOT: hub, GIT_HTTP_EXPORT_ALL: '1', REMOTE_USER: 'someone', PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), REQUEST_METHOD: q.method, CONTENT_TYPE: q.headers['content-type'] || '', HTTP_CONTENT_ENCODING: q.headers['content-encoding'] || '', GIT_PROTOCOL: q.headers['git-protocol'] || '' } })
  c.stdin.on('error', () => {})
  q.pipe(c.stdin)
  const parts = []
  c.stdout.on('data', d => parts.push(d))
  c.stdout.on('end', () => {
    const all = Buffer.concat(parts), end = all.indexOf('\r\n\r\n')
    const lines = all.subarray(0, end).toString().split('\r\n').map(l => l.split(': '))
    for (const [k, v] of lines) if (k !== 'Status') s.setHeader(k, v)
    s.writeHead(parseInt(lines.find(l => l[0] === 'Status')?.[1] ?? '200'))
    s.end(all.subarray(end + 4))
  })
})
const near = await freePort(), port = await freePort(), dockerPort = await freePort(), barePort = await freePort()
gitServer.listen(near, '127.0.0.1')
const from = `http://127.0.0.1:${near}`

// Settings, hooks and sign-ins that must not take part: the person's own, and later the project's.
const evil = `[url "${from}/elsewhere/"]\n insteadOf = ${from}/\n[credential]\n helper = "!touch ${trap}; echo username=me; echo password=wrong; :"\n[push]\n followTags = true\n[core]\n hooksPath = ${join(person, 'hooks')}\n`
writeFileSync(join(person, '.gitconfig'), evil)
mkdirSync(join(person, 'hooks')); script(join(person, 'hooks/pre-push'), `#!/bin/sh\ntouch ${trap}\n`)
script(join(person, 'ask'), `#!/bin/sh\ntouch ${trap}\necho wrong\n`)
writeFileSync(join(person, '.netrc'), 'machine 127.0.0.1 login me password wrong\n', { mode: 0o600 })
const env = { ...process.env, GH_TOKEN: '', GITHUB_TOKEN: '', HOME: person, TMPDIR: temp, PATH: `${bin}:${process.env.PATH}`, LOVABLOOD_HOME: projects, XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_TEST_GITHUB: from, GIT_ASKPASS: join(person, 'ask') }
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] })
// The same projects as a container shows them.
const docker = spawn(join(root, 'dist/lovablood'), [String(dockerPort)], { env: { ...env, LOVABLOOD_CONTAINER: '1' }, stdio: ['ignore', 'ignore', 'inherit'] })
// And a container without `gh`, started with a sign-in in the environment: a folder that has it is replaced by links to the rest.
const without = process.env.PATH.split(':').map((d, i) => {
  if (!existsSync(join(d, 'gh'))) return d
  const to = join(bare, String(i))
  mkdirSync(to)
  for (const f of readdirSync(d)) if (f !== 'gh') symlinkSync(join(d, f), join(to, f))
  return to
}).join(':')
const spying = { ...env, PATH: without, LOVABLOOD_CONTAINER: '1', LOVABLOOD_TOOLCHAIN: spy, GH_TOKEN: token }
const bareServer = spawn(join(root, 'dist/lovablood'), [String(barePort)], { env: spying, stdio: 'ignore' })

const at = `http://localhost:${port}`
const post = (path, body = '', headers = { 'x-lovablood': '1' }, to = at) => fetch(to + path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
const look = async (id, to = at) => (await post(`/api/p/${id}/github/look`, '', { 'x-lovablood': '1' }, to)).json()
const project = async id => (await fetch(`${at}/api/p/${id}`)).json()
const until = async (what, test) => { for (let i = 0; i < 600; i++) { if (await test()) return; await new Promise(r => setTimeout(r, 100)) } assert.fail('waited too long: ' + what) }
const run = (dir, ...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', ...a], { cwd: dir, env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null' }, encoding: 'utf8' }).trim()
const duel = join(projects, 'duel')
const there = name => join(hub, 'someone', name + '.git')
const refs = name => run(there(name), 'for-each-ref', '--format=%(refname) %(objectname)')
const pushes = () => asked.filter(a => a.service === 'POST git-receive-pack').length
/// Sends without the window, and answers with the last line of the record.
async function send(id = 'duel') {
  const g = await look(id)
  assert.equal(g.problem, '')
  const r = await post(`/api/p/${id}/github/send`, { account: g.account, repo: g.repo, name: g.name, sha: g.sha })
  assert.equal(r.status, 200, await r.text())
  await until('the sending', async () => !(await project(id)).running)
  return (await project(id)).events.at(-1)
}
const change = (dir, file, text, message) => { writeFileSync(join(dir, file), text); run(dir, 'add', '-A'); run(dir, 'commit', '-qm', message) }

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(30000)
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
const menu = async name => { await page.locator('[data-key=name-spot] [data-key=name]').click(); await press(name) }
const dialog = page.getByRole('dialog')
try {
  await until('the servers', () => Promise.all([fetch(at), fetch(`http://localhost:${dockerPort}`), fetch(`http://localhost:${barePort}`)]).then(() => true, () => false))
  await page.goto(at)
  await page.getByRole('button', { name: /Duel example/ }).click()
  await page.locator('.event.version').waitFor({ timeout: 60000 })
  await until('the example', async () => !(await project('duel')).running)

  for (const what of ['look', 'send', 'forget']) assert.equal((await post(`/api/p/duel/github/${what}`, '{}', {})).status, 403, 'another site can ask to ' + what)
  assert.notEqual((await post('/api/p/duel/ask', { mode: 'github', new: 'duel', pick: 'someone' })).status, 200, 'the way of ordinary requests leads there')
  const temps = () => readdirSync(temp).filter(n => !n.startsWith('playwright'))
  const bareLook = await look('duel', `http://localhost:${barePort}`)
  assert.match(bareLook.problem, /gh is missing in Lovablood's container.*lob update/)
  assert.equal(bareLook.signed_out, false)
  const second = await post('/api/github', { op: 'start' }, { 'x-lovablood': '1' }, `http://localhost:${barePort}`)
  assert.equal(second.status, 409); assert.match(await second.text(), /uses the sign-in in GH_TOKEN/)
  assert.deepEqual(temps(), [], 'a temporary folder is left')
  writeFileSync(join(home, 'signed-out'), '')
  const signin = join(home, 'config/lovablood/github-signin'), entered = join(home, 'entered')
  const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
  const start = dialog.getByRole('button', { name: 'Sign in to GitHub' }), github = dialog.getByRole('link', { name: "Open GitHub's sign-in page" })
  await menu('Send to GitHub')
  await dialog.getByText("isn't signed in on this computer yet", { exact: false }).waitFor()
  assert.equal(await dialog.getByRole('button', { name: /send/i }).count(), 0)
  assert.ok(!existsSync(join(home, 'waiting')), 'a sign-in began before the press')
  await start.click()
  await github.waitFor()
  const waiting = +readFileSync(join(home, 'waiting'), 'utf8')
  assert.ok(alive(waiting))
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await until('the end of the sign-in', () => !alive(waiting))
  assert.deepEqual(readdirSync(signin), [], 'something of the sign-in was kept')
  // A number from before a restart, which another program has now.
  writeFileSync(join(signin, 'run'), String(process.pid))
  assert.equal((await (await fetch(at + '/api/github', { headers: { 'x-lovablood': '1' } })).json()).working, false)
  console.log('ok  without gh it says what to do, and without a sign-in it offers one that Cancel ends')

  await page.goto(`http://localhost:${dockerPort}`)
  await page.getByRole('button', { name: /^Duel/ }).first().click()
  await menu('Send to GitHub')
  await dialog.getByText('needs one of its own, once', { exact: false }).waitFor()
  await shot('github-signed-out')
  await start.click()
  await dialog.getByText('AB12-CD34').waitFor()
  assert.equal(await github.getAttribute('href'), 'https://github.com/login/device')
  await shot('github-code')
  writeFileSync(entered, 'no')
  await dialog.getByText("refused on GitHub's page", { exact: false }).waitFor()
  rmSync(entered)
  await dialog.getByRole('button', { name: 'Get a new code' }).click()
  await github.waitFor()
  assert.equal(statSync(signin).mode & 0o077, 0)
  writeFileSync(entered, 'yes')
  await dialog.getByText('Signed in as someone').waitFor()
  await dialog.getByRole('button', { name: 'Create it and send' }).waitFor()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  assert.equal((await post('/api/github', { op: 'start' }, {})).status, 403, 'another site can start a sign-in')

  // A build with a compiler that only looks around: for the sign-in, by its path and in the environment.
  const kept_at = join(person, '.config/gh/hosts.yml'), looked = join(duel, '.lovablood/db/looked')
  script(join(spy, 'blood'), `#!/bin/sh\n{ echo looked; env; cat ${kept_at} ${signin}/out; } >/db/looked 2>&1\nexit 1\n`)
  assert.ok(readFileSync(kept_at, 'utf8').includes(token))
  const wish = JSON.stringify({ app: 'duel', summary: 'Look', files: [{ path: 'app/look.md', content: 'x' }] })
  assert.notEqual(spawnSync(join(root, 'dist/lovablood'), ['use', 'change_app', wish], { env: { ...spying, LOVABLOOD_PORT: String(barePort) } }).status, null)
  const found = readFileSync(looked, 'utf8')
  assert.match(found, /^looked\n/)
  assert.equal(found.match(/No such file or directory/g)?.length, 2, found)
  assert.ok(!found.includes(token) && !/GH_|GITHUB_/.test(found), found)
  rmSync(looked); rmSync(join(duel, '.lovablood/draft.json'), { force: true })
  await page.goto(at)
  console.log("ok  in Docker someone signs in from the window, it goes on by itself, and a build can't see the sign-in")

  // The project's own settings and hooks are a place that a model may have reached.
  writeFileSync(join(duel, '.git/config'), readFileSync(join(duel, '.git/config'), 'utf8') + evil.replace(/\[core\][^[]*/, '') + `[remote "origin"]\n url = ${from}/elsewhere/x.git\n`)
  script(join(duel, '.git/hooks/pre-push'), `#!/bin/sh\ntouch ${trap}\n`)
  run(duel, 'tag', '-am', 'mine', 'private-tag'); run(duel, 'branch', 'private-branch')
  assert.equal((await post('/api/p/duel/files?name=notes.txt', 'private notes')).status, 200)
  await menu('Send to GitHub')
  await dialog.getByText('Signed in as someone').waitFor()
  await dialog.getByText('This sends 2 versions', { exact: false }).waitFor()
  assert.equal(await dialog.getByLabel('Name of the new private repository').inputValue(), 'duel')
  assert.equal(await dialog.getByText('added by hand').count(), 0, "Lovablood's own files count as somebody else's")
  assert.equal(await dialog.getByText('is written in one of the versions').count(), 0)
  await shot('github')
  assert.deepEqual(asked, [], 'something was sent before the press')
  assert.ok(!readFileSync(calls, 'utf8').includes('repo '), 'a repository was touched before the press')
  await dialog.getByRole('button', { name: 'Create it and send' }).click()
  await page.getByText('Sent to your private repository').waitFor()
  await page.getByRole('link', { name: 'https://github.com/someone/duel' }).waitFor()
  await shot('github-sent')
  assert.match(readFileSync(calls, 'utf8'), /^repo create someone\/duel --private$/m)
  assert.equal(refs('duel'), 'refs/heads/main ' + run(duel, 'rev-parse', 'HEAD'))
  assert.ok(!run(there('duel'), 'log', '--name-only', '--format=', 'main').includes('.lovablood'))
  assert.ok(!existsSync(trap), 'a hook, a helper or a setting of the project or the person ran')
  assert.ok(asked.every(a => a.path.startsWith('/someone/duel.git/') && (!a.signin || a.signin === right)), 'git went elsewhere, or with another sign-in')
  console.log('ok  a press makes a private repository and sends main, and no hook, setting or tag takes part')

  assert.equal((await look('duel')).latest, true)
  await menu('Send to GitHub')
  await dialog.getByText('You already sent the latest version there.').waitFor()
  assert.equal(await dialog.locator('[data-key=github-send]').count(), 0)
  await dialog.getByRole('button', { name: 'Close' }).click()
  const old = await look('duel')
  change(duel, 'app/style.css', '.a { color: red } /* sk_live_' + 'a'.repeat(24) + ' */', 'Red')
  change(duel, 'app/style.css', '.a { color: red }', 'Without the key')
  change(duel, 'notes.txt', 'by hand', 'Notes')
  assert.equal((await post('/api/p/duel/github/send', { account: 'someone', repo: 'someone/duel', sha: old.sha })).status, 409, 'it sent a version that was not on screen')
  await menu('Send to GitHub')
  await dialog.getByText('go too: notes.txt', { exact: false }).waitFor()
  await dialog.getByText('A key for Stripe is written in one of the versions', { exact: false }).waitFor()
  await shot('github-newer')
  await dialog.getByRole('button', { name: 'Send it' }).click()
  await until('the newer version', () => refs('duel') === 'refs/heads/main ' + run(duel, 'rev-parse', 'HEAD'))
  await until('its end', async () => !(await project('duel')).running)
  console.log('ok  newer versions follow, after a look that names keys in old versions and files added by hand')

  // A commit made on GitHub, and one that arrives in the last moment.
  const other = join(home, 'other')
  run(home, 'clone', '-q', '-b', 'main', there('duel'), other)
  change(other, 'README.md', 'mine', 'On GitHub'); run(other, 'push', '-q', 'origin', 'HEAD:main')
  change(duel, 'app/style.css', '.a { color: blue }', 'Blue')
  let kept = refs('duel'), before = pushes()
  let e = await send()
  assert.ok(e.kind === 'fail' && /has commits of its own, so nothing was sent/.test(e.text), e.text)
  assert.equal(refs('duel'), kept); assert.equal(pushes(), before)
  await page.getByText('has commits of its own', { exact: false }).waitFor()
  await shot('github-own-commits')
  run(there('duel'), 'update-ref', 'refs/heads/main', run(other, 'rev-parse', 'HEAD~1'))
  const theirs = run(other, 'rev-parse', 'HEAD')
  sneak = () => run(there('duel'), 'update-ref', 'refs/heads/main', theirs)
  e = await send()
  assert.ok(e.kind === 'fail', 'it overwrote a commit that came meanwhile')
  assert.equal(sneak, null); assert.equal(refs('duel'), 'refs/heads/main ' + theirs)
  console.log("ok  somebody else's commits are never overwritten, also when they come in the last moment")

  run(there('duel'), 'update-ref', 'refs/heads/main', run(other, 'rev-parse', 'HEAD~1'))
  kept = refs('duel'); before = asked.length
  writeFileSync(join(there('duel'), 'visibility'), 'PUBLIC')
  e = await send()
  assert.ok(e.kind === 'fail' && /isn't private/.test(e.text), e.text)
  assert.equal(refs('duel'), kept); assert.equal(asked.length, before, 'git was asked about a public repository')
  const g = await look('duel')
  writeFileSync(join(home, 'login'), 'another\n')
  assert.equal((await post('/api/p/duel/github/send', { account: g.account, repo: g.repo, sha: g.sha })).status, 200)
  await until('the refusal', async () => /signed in as another now/.test((await project('duel')).events.at(-1).text))
  writeFileSync(join(home, 'login'), 'someone\n')
  assert.equal(refs('duel'), kept)
  console.log('ok  a repository that became public, or another account, gets nothing')

  // To a new repository. A taken name changes nothing there.
  await until('the end', async () => !(await project('duel')).running)
  await menu('Send to GitHub')
  await press('Use a new repository')
  const field = dialog.getByLabel('Name of the new private repository')
  await dialog.getByRole('button', { name: 'Create it and send' }).click()
  await page.getByText('You already have a repository someone/duel', { exact: false }).waitFor()
  assert.equal(refs('duel'), kept)
  await until('the end', async () => !(await project('duel')).running)
  await menu('Send to GitHub'); await field.fill('--public'); await dialog.getByRole('button', { name: 'Create it and send' }).click()
  await dialog.getByText('Name the repository with letters', { exact: false }).waitFor()
  await field.fill('duel-two'); await dialog.getByRole('button', { name: 'Create it and send' }).click()
  await page.getByRole('link', { name: 'https://github.com/someone/duel-two' }).waitFor()
  assert.equal(refs('duel-two'), 'refs/heads/main ' + run(duel, 'rev-parse', 'HEAD'))
  assert.match((await project('duel')).stays, /someone\/duel-two on GitHub stays/)
  await until('the end', async () => !(await project('duel')).running)
  await menu('Delete'); await dialog.getByText('someone/duel-two on GitHub stays', { exact: false }).waitFor()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  console.log('ok  a new repository needs a free name, and deleting the project says that it stays')

  // A project whose private folder got into a version is never sent.
  const copy = await (await post('/api/p/duel/duplicate')).text()
  await until('the copy', async () => !(await project(copy)).running)
  assert.equal((await look(copy)).repo, '', 'a copy leads to the repository of the original')
  const dir = join(projects, copy)
  run(dir, 'add', '-f', '.lovablood/info.json'); run(dir, 'commit', '-qm', 'All'); run(dir, 'rm', '-q', '--cached', '.lovablood/info.json'); run(dir, 'commit', '-qm', 'Out')
  assert.match((await look(copy)).problem, /holds its private folder/)
  await post(`/api/p/${copy}/github/send`, { account: 'someone', name: 'leak', sha: run(dir, 'rev-parse', 'HEAD') })
  await until('the refusal', async () => /holds its private folder/.test((await project(copy)).events.at(-1).text))
  assert.ok(!existsSync(there('leak')))
  console.log('ok  a version with the private folder stays here')

  assert.ok(!existsSync(trap), 'a hook, a helper or a setting ran')
  assert.ok(!/force|token/.test(readFileSync(calls, 'utf8')))
  const holding = folder => readdirSync(folder, { recursive: true, withFileTypes: true }).filter(f => f.isFile() && readFileSync(join(f.parentPath ?? f.path, f.name)).includes(token)).map(f => f.name)
  assert.deepEqual([...holding(projects), ...(existsSync(join(home, 'config')) ? holding(join(home, 'config')) : [])], [], 'the token was kept')
  assert.deepEqual(temps(), [], 'a temporary folder is left')
  console.log('ok  no token was kept, and nothing is left behind')
} catch (error) { await page.screenshot({ path: '/tmp/github-failed.png' }).catch(() => {}); throw error } finally { await cleanUp(home, [server, docker, bareServer], browser, gitServer) }
