// The data of a built app: in the preview, in the panels, and published. Google Cloud is played by a
// stand-in that runs the published server here on a made-up bucket. It proves what Lovablood asks
// for and that the app works on what a bucket promises, not what Google answers.
//   node tests/data.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/csv, cli/data, cli/backup, starter/heart/, starter/server/, starter/web/data, studio/data, vein/data
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeBucket } from './fake_bucket.mjs'
import { fakeModel } from './fake_model.mjs'
import { blood, cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-data-'))
const bin = join(home, 'bin')
mkdirSync(bin)
const SECRET = 'weather-key-do-not-leak'
const port = await freePort(), live = await freePort()
const sleep = ms => new Promise(r => setTimeout(r, ms))

const bucket = await fakeBucket(), google = bucket.url

// gcloud builds the uploaded project and starts it with what the deployment says.
const put = (name, text) => { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755) }
const calls = join(home, 'calls'), given = join(home, 'given')
put('gcloud', `#!/bin/bash
echo "$*" >> ${calls}
case "$*" in
  "config list"*) echo '{"core":{"account":"someone@example.com","project":"my-club-1"}}' ;;
  *" describe "*) grep -q "$2 $3 create\\|$1 $2 create" ${calls} ;;
  "secrets versions add"*) cat > ${given} ;;
  "run deploy"*)
    for a in "$@"; do case "$a" in --source=*) cd "\${a#--source=}" ;; --set-env-vars=*) export "\${a#--set-env-vars=}" ;; esac; done
    BLOOD=${blood} ./build.sh > ${home}/build.log 2>&1 || { echo "ERROR: build failed" >&2; exit 1; }
    cd dist
    PORT=${live} HEART_SECRETS="$(cat ${given})" HEART_GOOGLE=${google} HEART_GOOGLE_META=${google} setsid ./server --public > ${home}/live.log 2>&1 < /dev/null &
    echo $! > ${home}/live.pid
    echo "$PWD" > ${home}/live.dir
    echo "https://club.example.run.app" ;;
esac
`)
// Addresses that don't exist here lead to the published server, or to a weather service that echoes its key.
const real = execFileSync('which', ['curl'], { encoding: 'utf8' }).trim()
put('curl', `#!/bin/bash
args=()
for a in "$@"; do a="\${a/https:\\/\\/club.example.run.app/http://127.0.0.1:${live}}"; args+=("\${a/=https/=http}"); done
case " $* " in *" -K - "*) ;; *) exec ${real} "\${args[@]}" ;; esac
config="$(cat)"
# What goes out and comes back must be in a folder that nobody else can open.
for ((i = 1; i <= $#; i++)); do [ "\${!i}" = -o ] && { j=$((i + 1)); d="$(dirname "\${!j}")"; echo "$(stat -c %a "$d") $d" >> ${home}/folders; }; done
case "$config" in *weather.example.com*) for ((i = 1; i <= $#; i++)); do [ "\${!i}" = -o ] && { j=$((i + 1)); out="\${!j}"; }; done
  case "$config" in *"https://weather.example.com/v1/today"*"Bearer ${SECRET}"*) printf Sunny > "$out"; printf '200 text/plain' ;; *) printf 'Wrong key' > "$out"; printf '401 text/plain' ;; esac; exit ;; esac
# A server from before there was CSV or a backup: it doesn't say that it has them, and knows none of their requests.
if [ -e ${home}/old ]; then
  for ((i = 1; i <= $#; i++)); do [ "\${!i}" = -o ] && { j=$((i + 1)); out="\${!j}"; }; done
  if grep -qE '"op":"(all|import|backup-[a-z]+)"' "\${out%.out}.in"; then printf 'There is no such request.' > "$out"; printf '404 text/plain'; exit; fi
  printf %s "$config" | sed 's#https://club.example.run.app#http://127.0.0.1:${live}#' | ${real} "\${args[@]}"; sed -i 's/,"csv":true//; s/,"backup":true//' "$out"; exit
fi
printf %s "$config" | sed 's#https://club.example.run.app#http://127.0.0.1:${live}#' | ${real} "\${args[@]}"
`)

const club = readFileSync(join(root, 'tests/club.blood'), 'utf8')
const model = await fakeModel([
  { tool: 'write_file', input: { path: 'app/app_tests.blood', content: 'namespace app\n\ntest "it has a name" { assert TITLE == "Club" }\n' } },
  // Private rows without accounts: the proof has to refuse that in words the model can act on.
  { tool: 'write_file', input: { path: 'app/app.blood', content: club.replace('accounts: .Open', 'accounts: .Off') } },
  { text: 'Done.' },
  { tool: 'write_file', input: { path: 'app/app.blood', content: club } },
  { text: 'Your club is open.' },
])
const at = `http://localhost:${port}`
const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url }
const studio = spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] })
const post = (path, body = {}, headers = { 'x-lovablood': '1' }) => fetch(at + path, { method: 'POST', headers, body: JSON.stringify(body) })
const project = async id => (await fetch(`${at}/api/p/${id}`)).json()
async function finished(id) { for (let i = 0; i < 600; i++) { const p = await project(id); if (!p.running) return p; await sleep(200) } throw new Error('the turn never finished') }
async function until(check, what) { for (let i = 0; i < 100; i++) { if (await check().catch(() => false)) return; await sleep(100) } throw new Error('never happened: ' + what) }
const browser = await chromium.launch()
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }

// The same visit to the app, wherever it runs.
async function visit(page, app, email) {
  await app.getByLabel('Email').fill(email)
  await app.getByLabel('Password').fill('correct horse')
  await app.getByRole('button', { name: 'Sign up' }).click()
  await app.getByText('Signed in as ' + email).waitFor()
  await app.locator('input[type=file]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64') })
  await app.getByText('Photo ready').waitFor()
  await app.getByLabel('Say something').fill('Hello from ' + email)
  await app.getByRole('button', { name: 'Post' }).click()
  await app.getByText('Hello from ' + email).waitFor()
  await until(() => app.locator('.post img').first().evaluate(i => i.complete && i.naturalWidth === 1), 'the photo shows')
  await app.getByLabel('Say something').fill('A secret plan')
  await app.getByRole('button', { name: 'Keep as a note' }).click()
  await app.locator('.note').getByText('A secret plan').waitFor()
}
let id
const data = async (where, body, status = 200) => {
  const r = await post(`/api/p/${id}/data/${where}`, body), text = await r.text()
  assert.equal(r.status, status, text)
  return r.headers.get('content-type').startsWith('application/json') ? JSON.parse(text) : text
}

try {
  await until(async () => (await fetch(at + '/api/home')).ok, 'the studio starts')
  let page, app

  await step('a declaration that makes no sense is sent back to the model', async () => {
    id = await (await post('/api/projects', { mode: 'build', text: 'A club page', provider: 'local', model: 'scripted' })).text()
    const p = await finished(id)
    assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
    assert.match(JSON.stringify(model.seen[3].body.messages.at(-1)), /set accounts to/)
  })

  await step('the preview keeps accounts, rows and photos through a reload', async () => {
    page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
    page.setDefaultTimeout(15000)
    await page.goto(at)
    await page.getByRole('button', { name: /Club/ }).first().click()
    app = page.frameLocator('iframe[data-key=preview]')
    await visit(page, app, 'sam@example.com')
    if (shots) await page.screenshot({ path: join(shots, 'data-preview.png') })
    await page.frames().find(f => f.url().includes('/preview/') && f.url().includes(id)).evaluate(() => location.reload())
    await app.getByText('Signed in as sam@example.com').waitFor()
    await app.locator('.note').getByText('A secret plan').waitFor()
    await app.getByRole('button', { name: 'Sign out' }).click()
    await app.getByLabel('Email').waitFor()
    assert.equal(await app.locator('.note').count(), 0)
    assert.equal(await app.locator('.post').count(), 1)
  })

  await step('the panels show and change the data of the preview', async () => {
    const o = await data('preview', { op: 'overview' })
    assert.deepEqual(o.tables.map(t => [t.name, t.rule, t.rows]), [['posts', 'Posts', 1], ['notes', 'Private', 1]])
    assert.deepEqual([o.accounts, o.users, o.files], ['Open', 1, 1])
    const [user] = await data('preview', { op: 'users' })
    assert.equal(user.email, 'sam@example.com')
    const [row] = await data('preview', { op: 'rows', table: 'posts' })
    await data('preview', { op: 'update', table: 'posts', id: row.id, row: JSON.stringify({ text: 'Edited', photo: '' }) })
    assert.equal((await data('preview', { op: 'rows', table: 'posts' }))[0].text, 'Edited')
    const made = await data('preview', { op: 'add-user', email: 'riley@example.com' })
    assert.ok(made.password.length >= 12)
    assert.ok(!JSON.stringify(await data('preview', { op: 'users' })).includes('hash'))
  })

  await step('neither another site nor the app itself reaches the panels', async () => {
    assert.equal((await post(`/api/p/${id}/data/preview`, { op: 'overview' }, {})).status, 403)
    for (const bad of ['..%2Fx', 'missing']) assert.ok((await post(`/api/p/${bad}/data/preview`, { op: 'overview' })).status >= 400)
    const base = (await project(id)).preview.replace(/index\.html.*$/, '')
    const own = path => new URL(base + path, at)
    assert.equal((await fetch(own('_manage'), { method: 'POST', headers: { 'x-lovablood': '1' }, body: '{"op":"overview"}' })).status, 403)
    assert.equal((await fetch(new URL(`/preview/guess/${id}/_data/list`, at), { method: 'POST', headers: { 'x-lovablood': '1' }, body: '{"table":"posts"}' })).status, 404)
    assert.equal((await fetch(own('_data/list'), { method: 'POST', headers: { 'x-lovablood': '1' }, body: '{"table":"notes"}' })).status, 401)
    assert.equal((await fetch(own('_data/list'), { method: 'POST', body: '{"table":"posts"}' })).status, 403)
  })

  await step('a secret is kept outside the project and used only on the server', async () => {
    assert.deepEqual(await data('secrets', { op: 'list' }), [{ name: 'WEATHER_KEY', service: 'weather', host: 'weather.example.com', is_set: false }])
    await data('secrets', { op: 'set', name: 'OTHER', value: 'x' }, 404)
    await app.getByLabel('Email').fill('sam@example.com')
    await app.getByLabel('Password').fill('correct horse')
    await app.getByRole('button', { name: 'Sign in' }).click()
    await app.getByRole('button', { name: 'Weather' }).click()
    await app.getByText(/WEATHER_KEY|secret for weather/).waitFor()
    await data('secrets', { op: 'set', name: 'WEATHER_KEY', value: SECRET })
    assert.ok(!JSON.stringify(await data('secrets', { op: 'list' })).includes(SECRET))
    await app.getByRole('button', { name: 'Weather' }).click()
    await app.getByText('Sunny').waitFor()
    assert.throws(() => execFileSync('grep', ['-rlF', SECRET, join(home, 'projects')]), { status: 1 })
    const where = execFileSync('grep', ['-rlF', SECRET, join(home, 'config')], { encoding: 'utf8' }).trim()
    assert.equal(statSync(where).mode & 0o077, 0, 'others on this computer can read the secret')
  })

  await step('publishing makes a private bucket and an account that reaches little else', async () => {
    await data('live', { op: 'overview' }, 409)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByText('someone@example.com').waitFor()
    await page.locator('[data-key=cloud-who]').selectOption('everyone')
    await page.locator('[data-key=publish-now]').click()
    await page.getByText('Open live app').waitFor({ timeout: 300000 })
    const asked = readFileSync(calls, 'utf8')
    const name = asked.match(/run deploy (\S+)/)[1]
    assert.match(asked, new RegExp(`storage buckets create gs://${name}-data --location=us-central1 --uniform-bucket-level-access --public-access-prevention --project=my-club-1`))
    const roles = [...asked.matchAll(/^(.*) --member=serviceAccount:(\S+) --role=(\S+)/gm)].map(m => [m[1].split(' ').at(-1), m[3]])
    assert.deepEqual(roles, [[`gs://${name}-data`, 'roles/storage.objectUser'], [name, 'roles/secretmanager.secretAccessor']])
    assert.match(asked, new RegExp(`run deploy .* --max-instances=1 .*--service-account=lb-[a-z]{6}@my-club-1.iam.gserviceaccount.com --set-env-vars=HEART_BUCKET=${name}-data --set-secrets=HEART_SECRETS=${name}:latest`))
    assert.ok(!asked.includes(SECRET) && !asked.includes(JSON.parse(readFileSync(given)).key), 'a secret was in an argument')
  })

  const site = `http://127.0.0.1:${live}`
  // As Google does when the server has stopped.
  const startAgain = async () => {
    await until(async () => { try { await fetch(site); return false } catch { return true } }, 'the server stops')
    const again = spawn('./server', ['--public'], { cwd: readFileSync(join(home, 'live.dir'), 'utf8').trim(), env: { ...env, PORT: String(live), HEART_BUCKET: 'any', HEART_SECRETS: readFileSync(given, 'utf8'), HEART_GOOGLE: google, HEART_GOOGLE_META: google }, stdio: 'ignore' })
    writeFileSync(join(home, 'live.pid'), String(again.pid))
    await until(async () => (await fetch(site)).ok, 'the server starts again')
  }
  const pid = () => Number(readFileSync(join(home, 'live.pid'), 'utf8'))
  await step('the published app keeps everything in the bucket', async () => {
    const context = await browser.newContext()
    const visitor = await context.newPage()
    visitor.setDefaultTimeout(15000)
    // The session's cookie is for HTTPS only, and browsers count this address as safe.
    await visitor.goto(`http://localhost:${live}`)
    assert.equal(await visitor.locator('.post').count(), 0, 'the preview\'s data was published')
    await visit(visitor, visitor, 'kim@example.com')
    const cookie = (await context.cookies()).find(c => c.name === 'session')
    assert.ok(cookie.httpOnly && cookie.secure && cookie.sameSite === 'Lax')
    await visitor.getByRole('button', { name: 'Weather' }).click()
    await visitor.getByText('Sunny').waitFor()
    bucket.loseNext = true
    await visitor.getByLabel('Say something').fill('Said once')
    await visitor.getByRole('button', { name: 'Post' }).click()
    await visitor.getByText('Said once').waitFor()
    assert.equal(await visitor.getByText('Said once').count(), 1, 'a lost answer made two posts')
    process.kill(pid())
    await startAgain()
    await visitor.reload()
    await visitor.getByText('Signed in as kim@example.com').waitFor()
    await visitor.locator('.note').getByText('A secret plan').waitFor()
    assert.equal(await visitor.locator('.post').count(), 2)
    if (shots) await visitor.screenshot({ path: join(shots, 'data-live.png') })
  })

  await step('the panels reach the published data, and nobody else does', async () => {
    const o = await data('live', { op: 'overview' })
    assert.deepEqual([o.users, o.files, o.tables[0].rows], [1, 1, 2])
    assert.deepEqual([o.fixed, o.listed], [1, 0])
    const ask = headers => fetch(site + '/_manage', { method: 'POST', headers: { 'x-lovablood': '1', ...headers }, body: '{"op":"overview"}' })
    assert.equal((await ask({})).status, 403)
    assert.equal((await ask({ 'x-manage-key': 'x'.repeat(64) })).status, 403)
  })

  await step('visits are counted once each, without bots, cookies or addresses', async () => {
    const before = await data('live', { op: 'visits' })
    assert.equal(before.length, 30)
    assert.equal(before.at(-1).views, 0, 'a headless browser was counted')
    const as = (userAgent, referer) => browser.newContext({ userAgent }).then(async c => { const p = await c.newPage(); await p.goto(`http://localhost:${live}`, { referer }); await p.getByText('The club').waitFor(); await p.waitForTimeout(300); return p })
    const one = await as('Mozilla/5.0 (Macintosh) Safari/605', 'https://www.example.org/a/private/page')
    await one.reload(); await one.waitForTimeout(300)
    await as('Mozilla/5.0 (iPhone) Safari/604')
    await as('Mozilla/5.0 (compatible; Googlebot/2.1)')
    const today = (await data('live', { op: 'visits' })).at(-1)
    assert.deepEqual([today.views, today.visitors, today.pages], [3, 2, [{ name: '/', n: 3 }]])
    assert.ok(JSON.stringify(today.sources) === '[{"name":"example.org","n":1}]', JSON.stringify(today.sources))
    assert.equal((await one.context().cookies()).length, 0)
    const kept = [...bucket.blobs.values()].map(String).join('')
    assert.ok(kept.includes('_visits') && !kept.includes('127.0.0.1') && !kept.includes('iPhone') && !kept.includes('private/page'))
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('button', { name: 'Analytics', exact: true }).click()
    await page.getByText('visitors today').waitFor()
    await page.locator('.chart g').last().hover()
    await page.getByText('3 views, 2 visitors').waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'analytics.png') })
    await page.getByRole('button', { name: 'SEO', exact: true }).click()
    await page.getByText("The published app's sitemap lists 1 page.").waitFor()
    await page.getByText("The preview's sitemap lists 1 page.").waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'seo.png') })
    await page.locator('.tabs [data-key=preview-tab]').click()
  })

  await step('an unreachable bucket is said, and nothing is lost', async () => {
    bucket.down = true
    assert.match(await data('live', { op: 'insert', table: 'posts', row: '{"text":"never"}' }, 503), /Nothing was changed/)
    bucket.down = false
    await data('live', { op: 'insert', table: 'posts', row: '{"text":"after"}' })
    assert.deepEqual((await data('live', { op: 'rows', table: 'posts' })).map(r => r.text).slice(0, 2), ['after', 'Said once'])
  })

  await step('a CSV goes into the published app after a yes, once, and all of it or nothing', async () => {
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('button', { name: 'Database', exact: true }).click()
    await page.getByRole('button', { name: 'Published', exact: true }).click()
    const rows = async () => (await data('live', { op: 'overview' })).tables[0].rows, before = await rows()
    const pieces = () => [...bucket.blobs].filter(([k, b]) => k.startsWith('log/') && b.includes('brought ')).length
    await page.getByLabel('Add from CSV').setInputFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('text\n' + Array.from({ length: 1200 }, (_, i) => `brought ${i}`).join('\n')) })
    await page.getByText('Adding the rows sends no email to anyone.').waitFor()
    await page.getByRole('button', { name: 'Add 1200 rows...' }).click()
    const yes = page.getByRole('button', { name: 'Yes, add 1200 rows to the published app' })
    await yes.waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'csv-live.png') })
    assert.equal(await rows(), before, 'rows went in before the yes')
    const unsure = page.getByText('all of them or none. Press the button again')
    bucket.down = true
    await yes.click()
    await unsure.waitFor()
    bucket.down = false
    assert.deepEqual([await rows(), pieces()], [before, 0])
    // The bucket keeps it, and the server stops before it can say so. The next press finds the rows there.
    bucket.onPut = () => { if (pieces()) { bucket.onPut = undefined; process.kill(pid(), 'SIGKILL') } }
    await yes.click()
    await unsure.waitFor({ state: 'detached' })
    await unsure.waitFor()
    await startAgain()
    assert.equal(await rows(), before + 1200)
    await yes.click()
    await page.getByText('Added 1200 rows to posts.').waitFor()
    assert.deepEqual([await rows(), pieces()], [before + 1200, 1], 'the rows went in twice, or in pieces')
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()])
    const csv = readFileSync(await file.path(), 'utf8')
    assert.equal(csv.split('\r\n').length, before + 1200 + 2)
    assert.ok(csv.indexOf('Said once') < csv.indexOf('brought 0') && csv.includes('"brought 1199"'))
  })

  await step('a backup goes back into the published app after a yes, all of it or nothing', async () => {
    const own = name => join(home, 'projects', id, '.lovablood', name)
    const kept = () => existsSync(own('backups')) ? readdirSync(own('backups')).filter(n => n.startsWith('live-')) : []
    // Which rows, people and files there are, and which files open, as one short text.
    const state = async () => { const o = await data('live', { op: 'overview' }); return JSON.stringify([o.tables.map(t => t.rows), (await data('live', { op: 'users' })).map(u => u.email), (await data('live', { op: 'files' })).map(f => f.id), (await data('live', { op: 'rows', table: 'posts' })).map(r => r.id)]) }
    const restores = () => [...bucket.blobs].filter(([k, b]) => k.startsWith('log/') && b.includes('_restored')).length
    await page.getByRole('button', { name: 'Backups', exact: true }).click()
    const [out] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download a backup' }).click()])
    assert.match(out.suggestedFilename(), /-published-/)
    const backup = readFileSync(await out.path()), was = await state()
    assert.ok(backup.includes('kim@example.com') && !backup.includes(SECRET) && !backup.includes(JSON.parse(readFileSync(given)).key))
    const [photo] = await data('live', { op: 'files' }), [kim] = await data('live', { op: 'users' })
    await data('live', { op: 'delete-file', id: photo.id })
    await data('live', { op: 'delete-user', id: kim.id })
    await data('live', { op: 'insert', table: 'posts', row: '{"text":"since then"}' })
    const broken = await state()
    assert.notEqual(broken, was)
    await page.getByLabel('Put a backup back').setInputFiles({ name: 'x.backup', mimeType: '', buffer: backup })
    const sheet = page.locator('[data-key=backup]')
    await sheet.getByRole('button', { name: 'Put this backup back...' }).click()
    const yes = page.getByRole('button', { name: 'Yes, replace the data of the published app' })
    await yes.waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'backup-live.png') })
    assert.deepEqual([await state(), restores(), kept().length], [broken, 0, 0], 'something changed before the yes')
    // Without an answer from the app there is no backup of how it is now, so nothing starts.
    bucket.down = true
    await yes.click()
    await page.getByText(/othing was changed/).waitFor()
    bucket.down = false
    assert.deepEqual([await state(), restores()], [broken, 0])
    // The bucket keeps the change, and the server stops before it can say so.
    bucket.onPut = () => { if (restores()) { bucket.onPut = undefined; process.kill(pid(), 'SIGKILL') } }
    await yes.click()
    await until(async () => { try { await fetch(site); return false } catch { return true } }, 'the server stops')
    await startAgain()
    await until(async () => !(await yes.count()) || await yes.isEnabled(), 'the studio answers')
    assert.equal(await state(), was, 'half of it, or none of it')
    if (await yes.count()) await yes.click()
    await page.getByText(/is back in the published app/).waitFor()
    assert.deepEqual([await state(), restores()], [was, 1], 'it went back twice')
    assert.ok(kept().some(n => readFileSync(join(own('backups'), n)).includes('since then')), 'how it was before is not kept')
    assert.equal([...bucket.blobs.keys()].filter(k => k.startsWith('restore/')).length, 0, 'a copy of the rows was left in the bucket')
    assert.equal((await fetch(site + '/_files/' + photo.id)).status, 200)
    const piece = headers => fetch(site + '/_backup/text-' + '0'.repeat(16) + '-0', { method: 'POST', headers: { 'x-lovablood': '1', ...headers }, body: 'x' })
    assert.deepEqual([(await piece({})).status, (await piece({ 'x-manage-key': 'x'.repeat(64) })).status], [403, 403])
    // Someone deletes an uploaded file while the parts are on their way. It is in the backup, so it comes back.
    const arrived = await fetch(`${at}/api/p/${id}/backup/live`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: backup })
    const look = JSON.parse(await arrived.text())
    bucket.onPut = async () => { if ([...bucket.blobs.keys()].some(k => k.startsWith('restore/'))) { bucket.onPut = undefined; await data('live', { op: 'delete-file', id: photo.id }) } }
    await data('live', { op: 'backup-in', id: look.id })
    assert.deepEqual([bucket.onPut, await state()], [undefined, was])
    assert.equal((await fetch(site + '/_files/' + photo.id)).status, 200, 'a row came back without its file')
    // The same file in the preview leaves the published app alone.
    const r = await fetch(`${at}/api/p/${id}/backup/preview`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: backup })
    assert.equal(r.status, 200, await r.text())
    await page.locator('[data-key=where-preview]').click()
    await page.getByLabel('Open a backup in the preview').setInputFiles({ name: 'x.backup', mimeType: '', buffer: backup })
    await sheet.getByRole('button', { name: 'Open it in the preview...' }).click()
    await sheet.getByRole('button', { name: 'Yes, replace the data of the preview' }).click()
    await page.getByText(/is open in the preview\. Reload the preview/).waitFor()
    assert.ok((await data('preview', { op: 'users' })).some(u => u.email === 'kim@example.com'))
    assert.equal(await state(), was)
    await page.getByRole('button', { name: 'Database', exact: true }).click()
  })

  const send = (text, headers = { 'x-lovablood': '1' }) => fetch(`${at}/api/p/${id}/csv/live/posts`, { method: 'POST', headers, body: text })
  await step('a published app with an older server says what to do instead', async () => {
    writeFileSync(join(home, 'old'), '')
    await page.locator('[data-key=where-preview]').click()
    await page.locator('[data-key=where-live]').click()
    await page.getByText(/published app's server is older than this/).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Download CSV' }).count() + await page.getByLabel('Add from CSV').count(), 0)
    assert.match(await data('live', { op: 'csv-out', table: 'posts' }, 409), /older than this.*publish the app again/)
    const r = await send('text\nx')
    assert.deepEqual([r.status, /older than this/.test(await r.text())], [409, true])
    assert.equal((await send('text\nx', {})).status, 403)
    assert.match(await data('live', { op: 'backup-make' }, 409), /older than this.*publish the app again/)
    await page.getByRole('button', { name: 'Backups', exact: true }).click()
    await page.getByText(/published app's server is older than this/).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Download a backup' }).count() + await page.getByLabel('Put a backup back').count(), 0)
    rmSync(join(home, 'old'))
    await page.locator('.tabs [data-key=preview-tab]').click()
  })

  await step('an app starts again with more data than 20 MB', async () => {
    const long = 'x'.repeat(60_000)
    for (let i = 0; i < 5; i++) {
      const l = await (await send('text\n' + (long + '\n').repeat(80))).json()
      const r = await post(`/api/p/${id}/data/live`, { op: 'csv-in', id: l.id, columns: l.columns })
      assert.equal(r.status, 200, await r.text())
    }
    const whole = () => [...bucket.blobs].some(([k, b]) => k.startsWith('snap/') && b.length > 20_000_000)
    for (let i = 0; i < 60 && !whole(); i++) await data('live', { op: 'insert', table: 'posts', row: '{"text":"one more"}' })
    assert.ok(whole(), 'no long snapshot was made')
    const { rows } = (await data('live', { op: 'overview' })).tables[0]
    process.kill(pid(), 'SIGKILL')
    await startAgain()
    assert.equal((await data('live', { op: 'overview' })).tables[0].rows, rows)
    // A backup of this size comes back too, and the server starts again from it.
    const made = await data('live', { op: 'backup-make' })
    const big = Buffer.from(await (await fetch(at + made.url)).arrayBuffer())
    assert.ok(big.length > 20_000_000)
    for (const r of (await data('live', { op: 'rows', table: 'posts' })).slice(0, 5)) await data('live', { op: 'delete', table: 'posts', id: r.id })
    const look = await (await fetch(`${at}/api/p/${id}/backup/live`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: big })).json()
    await data('live', { op: 'backup-in', id: look.id })
    assert.equal((await data('live', { op: 'overview' })).tables[0].rows, rows)
    process.kill(pid(), 'SIGKILL')
    await startAgain()
    assert.equal((await data('live', { op: 'overview' })).tables[0].rows, rows)
  })

  await step('taking it offline leaves the bucket alone', async () => {
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByRole('button', { name: 'Take it offline' }).click()
    await page.getByText(/Its data is still in your bucket/).waitFor()
    assert.ok(!/(buckets|secrets|service-accounts) delete/.test(readFileSync(calls, 'utf8')))
  })
  await step('what a request holds is closed to others on this computer, and gone after it', async () => {
    const folders = readFileSync(join(home, 'folders'), 'utf8').trim().split('\n').map(l => l.split(' '))
    assert.ok(folders.length > 20)
    assert.deepEqual(folders.filter(([mode]) => mode !== '700'), [])
    // Each of the four servers that were killed above can have left one, closed as it is.
    await new Promise(r => setTimeout(r, 1000))
    const left = folders.map(([, d]) => d).slice(0, -5).filter(d => existsSync(d))
    assert.ok(left.length <= 4, left.join(' '))
  })
  console.log('all passed')
} catch (error) {
  for (const c of browser.contexts()) for (const [i, p] of c.pages().entries()) await p.screenshot({ path: `/tmp/data-failed-${i}.png` }).catch(() => {})
  for (const f of ['build.log', 'live.log']) if (existsSync(join(home, f))) console.error(readFileSync(join(home, f), 'utf8').slice(-1500))
  throw error
} finally {
  // The published server has a session of its own, and only its pid file says where it is.
  const published = existsSync(join(home, 'live.pid')) && Number(readFileSync(join(home, 'live.pid'), 'utf8'))
  await cleanUp(home, [studio, published], browser, bucket, model)
}
