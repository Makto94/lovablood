// An older project gets the current server and view layer: what the window says before, what changes,
// what a person changed by hand, the way back, and an app whose code doesn't fit any more.
// The earlier starter is the present one with a few edits, made here.
//   node tests/renew.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/renew, starter/, studio/renew, vein/
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, endAll, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-renew-'))
const share = join(root, 'dist/share'), old = join(home, 'old-share'), projects = join(home, 'projects'), config = join(home, 'config')

// The earlier starter: a function that is gone today, a file that is gone, one that is new, and older ones.
for (const d of ['starter', 'vein', 'studio']) cpSync(join(share, d), join(old, d), { recursive: true })
cpSync(join(share, 'guide.md'), join(old, 'guide.md'))
const edit = (path, change) => { const was = readFileSync(path, 'utf8'), now = change(was); assert.notEqual(now, was, path); writeFileSync(path, now) }
edit(join(old, 'vein/view.blood'), t => t + '\n/// Only in the earlier version.\npub fn old_words() -> str { "Tips" }\n')
writeFileSync(join(old, 'vein/gone.blood'), 'namespace vein\n')
edit(join(old, 'starter/build.sh'), t => t.split('\n').filter(l => !l.includes('app/pictures')).join('\n'))
edit(join(old, 'starter/server/main.blood'), t => t.replaceAll('/manifest.webmanifest', '/earlier'))
for (const f of ['heart/mail.blood', 'heart/pay.blood']) edit(join(old, 'starter', f), t => t + '\n// earlier\n')
rmSync(join(old, 'starter/web/data_tests.blood'))

const blank = readFileSync(join(root, 'starter/app/app.blood'), 'utf8')
const code = (name, words) => blank.replace('"Untitled"', `"${name}"`).replace('"A blank page"', words)
const tests = name => `namespace app\n\ntest "it has a name" { assert TITLE == "${name}" }\n`
const write = (path, content) => ({ tool: 'write_file', input: { path, content } })
const model = await fakeModel([
  write('app/app_tests.blood', tests('Tips')), write('app/app.blood', code('Tips', '"Tips"')), { text: 'Tips are ready.' },
  write('app/app_tests.blood', tests('Words')), write('app/app.blood', code('Words', 'vein.old_words()')), { text: 'Words are ready.' },
])
const env = { ...process.env, LOVABLOOD_HOME: projects, XDG_CONFIG_HOME: config, LOVABLOOD_LOCAL_URL: model.url }
const port = await freePort(), at = `http://localhost:${port}`
const until = async (what, test) => { for (let i = 0; i < 900; i++) { if (await test()) return; await new Promise(r => setTimeout(r, 100)) } assert.fail('waited too long: ' + what) }
async function serve(more) {
  const s = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...env, ...more }, stdio: ['ignore', 'ignore', 'inherit'] })
  await until('the server', () => fetch(at).then(() => true, () => false))
  return s
}
const send = { 'x-lovablood': '1' }
const post = (path, body = '', headers = send) => fetch(at + path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
const project = async id => (await fetch(`${at}/api/p/${id}`)).json()
const look = async id => (await post(`/api/p/${id}/renew/look`)).json()
const finished = async id => { await until('the end of the work', async () => !(await project(id)).running); return project(id) }
const git = (id, ...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', ...a], { cwd: join(projects, id), env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null' }, encoding: 'utf8' }).trim()
const file = (id, path) => readFileSync(join(projects, id, path), 'utf8')
const now = path => readFileSync(path.startsWith('vein/') ? join(share, path) : join(share, 'starter', path), 'utf8')
const before = path => readFileSync(path.startsWith('vein/') ? join(old, path) : join(old, 'starter', path), 'utf8')
/// Every file below `dir` with its content and whether it runs, without what `skip` names.
function state(dir, skip = () => false) {
  const all = {}
  for (const f of readdirSync(dir, { recursive: true })) {
    // Not even looked at: the compiler's cache has links that lead somewhere only inside the sandbox.
    if (skip(f)) continue
    const s = statSync(join(dir, f))
    if (s.isFile()) all[f] = createHash('sha256').update(readFileSync(join(dir, f))).digest('hex') + (s.mode & 0o100)
  }
  return all
}
const source = id => state(join(projects, id), f => f.startsWith('.git/') || f.startsWith('.lovablood/'))
// What isn't in any version: the data, the address, the number of the secrets, and the secrets themselves.
const kept = id => ({ ...state(join(projects, id, '.lovablood/data')), publish: file(id, '.lovablood/publish.json'), number: file(id, '.lovablood/secrets-id'), ...state(config) })
const renew = async (id, more = {}) => { const l = await look(id); const r = await post(`/api/p/${id}/renew`, { id: l.id, sha: l.sha, ...more }); assert.equal(r.status, 200, await r.text()); return finished(id) }

let server = await serve({ LOVABLOOD_SHARE: old })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(60000)
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const dialog = page.getByRole('dialog')
const press = (where, name) => where.getByRole('button', { name, exact: true }).click()
const open = async name => { await page.goto(at); await page.evaluate(() => localStorage.clear()); await page.goto(at); await page.locator('main').getByRole('button', { name }).first().click() }
try {
  for (const text of ['Tips', 'Words']) {
    const r = await post('/api/projects', { mode: 'build', text, provider: 'local', model: 'scripted' })
    assert.equal(r.status, 200)
    const p = await finished(await r.text())
    assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
  }
  assert.equal((await look('tips')).offered, false, 'a new project gets an offer')
  await endAll(home, [server])
  server = await serve({})

  // What a person and the app left there.
  mkdirSync(join(projects, 'tips/.lovablood/data/log'), { recursive: true })
  writeFileSync(join(projects, 'tips/.lovablood/data/log/00000000000000000001'), '{"a row":1}')
  writeFileSync(join(projects, 'tips/.lovablood/publish.json'), JSON.stringify({ service: 'app-tips', project: 'mine', zone: 'us-central1', url: 'https://tips.example', sha: git('tips', 'rev-parse', 'HEAD'), bucket: '', secret_sha: '', domains: [] }))
  const number = 'a'.repeat(32)
  writeFileSync(join(projects, 'tips/.lovablood/secrets-id'), number)
  mkdirSync(join(config, 'lovablood/apps'), { recursive: true })
  writeFileSync(join(config, 'lovablood/apps', number), '{"key":"k"}')
  for (const [f, text] of [['heart/mail.blood', '// by hand\n'], ['Dockerfile', '# by hand\n'], ['notes.txt', 'mine\n']]) appendFileSync(join(projects, 'tips', f), text)

  assert.equal((await post('/api/p/tips/renew/look', '', {})).status, 403)
  assert.equal((await post('/api/p/tips/renew', '{}', {})).status, 403, 'another site can start it')
  assert.equal((await post('/api/p/tips/ask', { mode: 'renew' })).status, 400, 'the way of ordinary requests leads there')
  const loose = await look('tips')
  assert.match(loose.problem, /no version has it yet: .*Dockerfile.*notes\.txt/)
  assert.equal((await post('/api/p/tips/renew', { id: loose.id, sha: loose.sha })).status, 409)
  await open('Tips')
  await press(page, 'See what changes')
  await dialog.getByText('An update could lose that', { exact: false }).waitFor()
  assert.equal(await dialog.locator('[data-key=renew-go]').count(), 0)
  await press(dialog, 'Close')
  git('tips', 'add', '-A'); git('tips', 'commit', '-qm', 'By hand')
  console.log('ok  a change that is in no version yet is never at risk')

  assert.equal((await post('/api/p/tips/renew', { id: loose.id, sha: loose.sha })).status, 409, 'it started from a version that was not on screen')
  const plan = await look('tips')
  assert.equal((await post('/api/p/tips/renew', { id: plan.id, sha: plan.sha, replace: ['notes.txt'] })).status, 409)
  assert.deepEqual([...plan.changes].sort(), ['build.sh', 'heart/pay.blood', 'server/main.blood', 'vein/gone.blood', 'vein/view.blood', 'web/data_tests.blood'])
  assert.deepEqual([plan.clashes.map(c => c.path), plan.stays, plan.news], [['heart/mail.blood'], ['Dockerfile'], ['Hold pictures that you attach', "Be put on a phone's home screen, with an icon of its own"]])
  const mine = source('tips'), safe = kept('tips'), said = (await project('tips')).events.length
  await press(page, 'See what changes')
  for (const text of ['Hold pictures that you attach', 'It changes 6 files', 'You changed Dockerfile by hand', 'on its old server, until you publish again', 'beside new ones may not fit']) await dialog.getByText(text, { exact: false }).waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Keep mine' }).getAttribute('aria-pressed'), 'true')
  await shot('renew')
  assert.deepEqual(source('tips'), mine, 'something changed before the press')
  await press(dialog, 'Bring it up to date')
  await until('the update', async () => (await project('tips')).versions[0].title.startsWith('Brought up to date'))
  let p = await finished('tips')
  for (const f of plan.changes) f === 'vein/gone.blood' ? assert.ok(!existsSync(join(projects, 'tips', f))) : assert.equal(file('tips', f), now(f), f)
  for (const f of ['heart/mail.blood', 'Dockerfile', 'notes.txt', 'app/app.blood', 'app/style.css', 'app/app_tests.blood']) assert.equal(source('tips')[f], mine[f], f + ' was changed')
  assert.ok(statSync(join(projects, 'tips/build.sh')).mode & 0o100, 'build.sh no longer runs')
  assert.deepEqual(kept('tips'), safe)
  const ran = p.events.slice(said).filter(e => e.kind === 'check')
  assert.deepEqual(ran.map(e => e.text.split(':')[0]), ['Types and ownership', 'Tests', 'Build']); assert.ok(ran.every(e => e.ok))
  assert.equal(p.live, 'https://tips.example'); assert.equal(p.live_is_latest, false)
  assert.equal((await look('tips')).offered, false, 'the same update is offered again')
  await page.getByText('Brought up to date', { exact: false }).first().waitFor()
  await until('the offer to go', async () => await page.getByText('runs on an older server').count() === 0)
  await shot('renewed')
  await page.locator('[data-key=history]').click()
  await page.getByRole('button', { name: 'Changes', exact: true }).first().click()
  await page.getByText('vein/view.blood', { exact: false }).first().waitFor()
  console.log('ok  the update passes the checks, becomes a version, and leaves the app, its data and hand changes alone')

  const update = p.versions[0].sha
  assert.equal((await post(`/api/p/tips/restore/${plan.sha}`)).status, 200); await finished('tips')
  assert.deepEqual(source('tips'), mine)
  assert.deepEqual(kept('tips'), safe)
  assert.deepEqual(await look('tips'), { ...plan, sha: git('tips', 'rev-parse', 'HEAD') }, 'after going back it is judged differently')
  assert.equal((await post(`/api/p/tips/restore/${update}`)).status, 200); await finished('tips')
  assert.equal((await look('tips')).offered, false)
  assert.equal((await post(`/api/p/tips/restore/${plan.sha}`)).status, 200); await finished('tips')
  await open('Tips')
  await press(page, 'See what changes')
  await press(dialog, 'Take the new one')
  await press(dialog, 'Bring it up to date')
  await until('the second update', async () => (await project('tips')).versions[0].title.startsWith('Brought up to date')); await finished('tips')
  assert.equal(file('tips', 'heart/mail.blood'), now('heart/mail.blood'))
  assert.match(git('tips', 'show', `${plan.sha}:heart/mail.blood`), /by hand/)
  console.log('ok  it can be restored away and back, and a file changed by hand is replaced only when chosen')

  // An app that uses what is gone.
  const words = source('words'), sha = git('words', 'rev-parse', 'HEAD')
  // The stamp is only the time of the build.
  const built = () => state(join(projects, 'words/.lovablood/out'), f => f === 'stamp')
  const was = built()
  const same = () => { assert.deepEqual(source('words'), words); assert.equal(git('words', 'rev-parse', 'HEAD'), sha); assert.equal(git('words', 'status', '--porcelain'), ''); assert.deepEqual(built(), was) }
  await open('Words')
  await press(page, 'See what changes')
  assert.equal(await dialog.locator('[data-key=renew-adapt]').count(), 0)
  await press(dialog, 'Bring it up to date')
  await page.getByText("doesn't fit the current server yet, so nothing changed", { exact: false }).waitFor()
  p = await finished('words')
  same()
  assert.ok(p.events.some(e => e.kind === 'say' && /old_words/.test(e.text)), 'it does not say what is wrong')
  assert.equal(p.again, false, 'the update can be sent again as a request')
  await press(page, 'See what helps')
  await dialog.getByText("can change the app's code until it does", { exact: false }).waitFor()
  await shot('renew-failed')
  await press(dialog, 'Cancel')
  console.log('ok  an app that does not fit leaves everything as it was, and leads to a model')

  await renew('words', { provider: 'local' })
  same()
  model.script.push({ status: 400, message: 'no' })
  await renew('words', { provider: 'local', model: 'scripted' })
  same()
  model.script.push(write('vein/view.blood', 'namespace vein'), write('app/app.blood', code('Words', '"Tips"')), { text: 'It fits now.' })
  p = await renew('words', { provider: 'local', model: 'scripted' })
  assert.equal(p.versions.length, 3, JSON.stringify(p.events, null, 1))
  assert.equal(p.versions[0].title, 'Bring the app up to date with the current server')
  assert.match(git('words', 'log', '-1', '--format=%B'), /Model: scripted\nBlood: .*\nStarter: [0-9a-f]{40}$/)
  assert.match(JSON.stringify(model.seen.at(-3).body.messages.at(-1)), /old_words/)
  for (const f of ['vein/view.blood', 'build.sh', 'heart/mail.blood']) assert.equal(file('words', f), now(f))
  assert.equal(before('heart/mail.blood') === now('heart/mail.blood'), false)
  assert.equal((await look('words')).offered, false)
  console.log('ok  a model can adapt the app in the same loop, and one that fails changes nothing')
} catch (error) { await page.screenshot({ path: '/tmp/renew-failed.png' }).catch(() => {}); throw error } finally { await cleanUp(home, [server], browser, model) }
