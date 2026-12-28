// Publishes through a stand-in for gcloud that records its arguments and runs the app here instead.
// It proves what Lovablood asks Google for, not what Google answers.
//   node tests/publish.mjs [FOLDER FOR SCREENSHOTS]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, chmodSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-publish-'))
const bin = join(home, 'bin'), calls = join(home, 'calls')
const timers = join(home, 'timers')
mkdirSync(bin); mkdirSync(timers)
const put = (name, text) => { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755) }
put('gcloud', `#!/bin/sh
echo "$*" >> ${calls}
case "$*" in
  "config list"*) echo '{"core":{"account":"someone@example.com","project":"my-shop-1"}}' ;;
  "services enable cloudscheduler"*) [ -e ${home}/refuse-api ] && { echo "ERROR: (gcloud.services.enable) PERMISSION_DENIED: Not allowed to enable it" >&2; exit 1; }; true ;;
  "scheduler jobs"*)
    verb=$3; name=$4; [ "$verb" = create ] || [ "$verb" = update ] && name=$5
    [ -e ${home}/refuse-timer ] && { echo "ERROR: (gcloud.scheduler.jobs.$verb) $(cat ${home}/refuse-timer)" >&2; exit 1; }
    [ "$verb" = create ] && [ -e ${timers}/$name ] && { echo "ERROR: (gcloud.scheduler.jobs.create.http) ALREADY_EXISTS: Job already exists." >&2; exit 1; }
    [ "$verb" != create ] && [ ! -e ${timers}/$name ] && { echo "ERROR: (gcloud.scheduler.jobs.$verb) NOT_FOUND: Job not found." >&2; exit 1; }
    case $verb in delete) rm ${timers}/$name ;; describe) echo https://someone-else.example/ ;; *) echo "$*" > ${timers}/$name ;; esac ;;
  "secrets versions add"*) cat > /dev/null ;;
  "run services delete"*) [ -e ${home}/refuse-offline ] && { echo "ERROR: UNAVAILABLE" >&2; exit 1; }; true ;;
  "run deploy"*) [ -e ${home}/refuse ] && { echo "Building..." >&2; echo "ERROR: (gcloud.run.deploy) PERMISSION_DENIED" >&2; exit 1; }; echo "https://app-duel.example.run.app" ;;
esac
`)
// The address is made up, so the check that the app answers there is played as well.
put('curl', `#!/bin/sh
echo '<meta name="generator" content="lovablood">'
`)
const port = await freePort()
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home }, stdio: ['ignore', 'ignore', 'inherit'] })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: process.argv[2] ? 2 : 1 })
page.setDefaultTimeout(20000)
const shot = name => process.argv[2] && page.screenshot({ path: join(process.argv[2], name + '.png') })
const asked = () => readFileSync(calls, 'utf8').trim().split('\n')
const press = name => page.getByRole('button', { name, exact: true }).click()
try {
  await new Promise(r => setTimeout(r, 400))
  await page.goto(`http://localhost:${port}`)
  await page.getByRole('button', { name: /Duel example/ }).click()
  await page.getByText('settle any choice').first().waitFor()
  await press('Publish')
  await page.getByText('someone@example.com').waitFor()
  assert.equal(await page.getByLabel("The project's id").inputValue(), 'my-shop-1')
  await shot('publish')
  assert.ok(asked().every(c => c.startsWith('config list')), 'something was sent before Publish was pressed')
  console.log('ok  the panel shows the account and sends nothing')

  writeFileSync(join(home, 'refuse'), '')
  await page.locator('[data-key=publish-now]').click()
  await page.getByText('PERMISSION_DENIED').waitFor()
  assert.equal(await page.getByText('Open live app').count(), 0)
  rmSync(join(home, 'refuse'))
  console.log("ok  a refusal is shown in Google's words")

  await press('Publish')
  await page.getByText('someone@example.com').waitFor()
  await page.locator('[data-key=publish-now]').click()
  await page.getByText('Open live app').waitFor()
  await shot('published')
  const deploys = asked().filter(c => c.startsWith('run deploy'))
  assert.equal(new Set(deploys).size, 1, 'the service changed its name')
  assert.match(deploys[0], /^run deploy app-duel-[a-z]{6} --source=\S+ --project=my-shop-1 --region=us-central1 --allow-unauthenticated .* --max-instances=2 /)
  assert.ok(!asked().some(c => /storage|secrets|iam/.test(c)), 'an app that keeps nothing got a bucket')
  assert.ok(!asked().some(c => /scheduler/.test(c)), 'an app without jobs got a timer')
  assert.ok(existsSync(join(deploys[0].match(/--source=(\S+)/)[1], 'Dockerfile')))
  console.log('ok  publishing uploads the project with its Dockerfile, under one name')

  await press('Publish')
  await press('Take it offline')
  await page.getByText('The app is offline.').waitFor()
  assert.match(asked().at(-1), /^run services delete app-duel-[a-z]{6} --project=my-shop-1 --region=us-central1 --quiet$/)
  console.log('ok  taking it offline deletes that service only')

  // The same app with jobs. What it declares is kept beside its record, where publishing reads it.
  const [id] = readdirSync(join(home, 'projects')).filter(f => existsSync(join(home, 'projects', f, '.lovablood/plan.json')))
  const own = f => join(home, 'projects', id, '.lovablood', f)
  const place = () => JSON.parse(readFileSync(own('publish.json'), 'utf8'))
  const plan = JSON.parse(readFileSync(own('plan.json'), 'utf8'))
  const declare = jobs => writeFileSync(own('plan.json'), JSON.stringify({ ...plan, jobs }))
  const half = { name: 'morning', does: 'Cleanup', table: 'visits', days: 9, at: '08:30', zone: 'Europe/Oslo' }
  const idle = async () => { for (let i = 0; i < 100; i++) { const p = await (await fetch(`http://localhost:${port}/api/p/${id}`)).json(); if (!p.running) return p; await new Promise(r => setTimeout(r, 100)) } throw new Error('it never ended') }
  const publish = async () => {
    const from = asked().length, seen = (await idle()).events.length
    await press('Publish')
    await page.locator('[data-key=publish-now]').click()
    for (let i = 0; i < 100 && (await idle()).events.length < seen + 3; i++) await new Promise(r => setTimeout(r, 50))
    const p = await idle()
    return { p, said: p.events.slice(seen), calls: asked().slice(from).filter(c => /scheduler/.test(c)) }
  }
  const offline = async button => { const seen = (await idle()).events.length; await press('Publish'); await press(button); for (let i = 0; i < 100 && (await idle()).events.length < seen + 2; i++) await new Promise(r => setTimeout(r, 50)); const p = await idle(); return { p, said: p.events.slice(seen) } }
  const service = place().service, address = 'https://app-duel.example.run.app'
  const enable = 'services enable cloudscheduler.googleapis.com --project=my-shop-1 --quiet'

  await press('Publish')
  await page.getByText('someone@example.com').waitFor()
  assert.equal(await page.getByText(/Cloud Scheduler/).count(), 0, 'an app without jobs is told of a timer')
  await press('Cancel')
  declare([half])
  await press('Publish')
  await page.getByText(/sets up one Cloud Scheduler timer.*once an hour.*three timers free.*\$0\.10 a month.*request to Cloud Run/).waitFor()
  await shot('publish-jobs')
  await press('Cancel')
  assert.ok(!asked().some(c => /scheduler/.test(c)))
  // Before anything else: Google says no, and the app is online all the same.
  writeFileSync(join(home, 'refuse-api'), '')
  let r = await publish()
  assert.deepEqual([r.p.live, r.p.timer, r.calls], [address, false, [enable]])
  assert.ok(!r.said.some(e => e.kind === 'fail') && r.said.some(e => e.kind === 'live'))
  assert.match(r.said.at(-1).text, /^The app is online and works, but .* only when someone opens the app\. .*Publish again.*Not allowed to enable it/)
  await page.getByText(/^The app is online and works, but/).waitFor()
  rmSync(join(home, 'refuse-api'))
  writeFileSync(join(home, 'refuse-timer'), 'PERMISSION_DENIED: No timers for you')
  r = await publish()
  assert.match(r.said.at(-1).text, /No timers for you/)
  assert.deepEqual([r.p.live, place().timer, place().timer_on], [address, '', false], 'a timer that Google refused is on record')
  // No answer: it may be there, so it stays on record.
  writeFileSync(join(home, 'refuse-timer'), 'UNAVAILABLE')
  await publish()
  assert.deepEqual([place().timer, place().timer_on], [service, false])
  rmSync(join(home, 'refuse-timer'))
  console.log('ok  the window tells of the timer first, and without one the app is online all the same')

  const wanted = verb => `scheduler jobs ${verb} http ${service} --location=us-central1 --schedule=32 * * * * --time-zone=Etc/UTC --uri=${address}/_jobs --http-method=post --attempt-deadline=300s --max-retry-attempts=3 --min-backoff=30s --max-backoff=300s --description=Wakes ${service} for its jobs. Made with Lovablood. --project=my-shop-1 --quiet`
  r = await publish()
  assert.deepEqual(r.calls, [enable, wanted('update'), wanted('create')])
  assert.deepEqual([r.p.timer, place().timer, place().timer_zone, place().timer_on], [true, service, 'us-central1', true])
  r = await publish()
  assert.deepEqual([r.calls, readdirSync(timers)], [[enable, wanted('update')], [service]])
  console.log('ok  an app with jobs gets one timer, and publishing again brings that one up to date')

  writeFileSync(join(timers, 'someone-elses'), '')
  declare([])
  r = await publish()
  const gone = `scheduler jobs delete ${service} --location=us-central1 --project=my-shop-1 --quiet`
  assert.deepEqual([r.calls, readdirSync(timers), place().timer, r.p.timer], [[gone], ['someone-elses'], '', false])
  assert.deepEqual((await publish()).calls, [])
  console.log('ok  a version without jobs deletes the timer, once, and no other')

  // A record from before there were timers has no name for one. A timer that isn't on record is left alone.
  declare([half])
  const { timer, timer_zone, timer_on, ...older } = place()
  writeFileSync(own('publish.json'), JSON.stringify(older))
  writeFileSync(join(timers, service), 'not ours')
  r = await publish()
  assert.match(r.said.at(-1).text, /ALREADY_EXISTS/)
  assert.deepEqual([readFileSync(join(timers, service), 'utf8'), place().timer], ['not ours', ''])
  rmSync(join(timers, service))
  r = await publish()
  assert.deepEqual([r.calls, r.p.timer], [[enable, wanted('create')], true])
  console.log('ok  an app that was published before gets its timer the next time, and never takes over another')

  writeFileSync(join(home, 'refuse-offline'), '')
  r = await offline('Take it offline')
  assert.match(r.said.at(-1).text, /still online: .* Its timer is deleted already/)
  assert.equal(r.p.live, address)
  rmSync(join(home, 'refuse-offline'))
  await publish()
  writeFileSync(join(home, 'refuse-timer'), 'PERMISSION_DENIED: Not yours to delete')
  r = await offline('Take it offline')
  assert.match(r.said.at(-1).text, new RegExp(`The app is offline, but its timer ${service} is still in my-shop-1 and may cost money.*Not yours to delete`))
  assert.deepEqual([r.p.live, r.p.timer_left, place().timer], ['', true, service])
  // Until it is gone, the project that knows its name stays, and so does the place where it is.
  const refused = await fetch(`http://localhost:${port}/api/p/${id}/delete`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: r.p.name })
  assert.notEqual(refused.status, 200)
  assert.match(await refused.text(), /timer of this app/)
  await press('Publish')
  await page.getByLabel("The project's id").fill('another-shop')
  await page.locator('[data-key=publish-now]').click()
  await page.getByText(/The timer of this app is still in my-shop-1/).waitFor()
  await idle()
  await shot('timer-left')
  rmSync(join(home, 'refuse-timer'))
  r = await offline('Delete the timer')
  assert.equal(r.said.at(-1).text, 'The timer is deleted.')
  assert.deepEqual([r.p.timer_left, readdirSync(timers)], [false, ['someone-elses']])
  await publish()
  assert.deepEqual(readdirSync(timers).length, 2)
  const from = asked().length
  await offline('Take it offline')
  const last = asked().slice(from)
  assert.deepEqual([last.filter(c => /scheduler/.test(c)), readdirSync(timers)], [[gone], ['someone-elses']])
  assert.match(last.at(-1), /^run services delete /)
  console.log('ok  going offline takes the timer along, and one that Google keeps is said, remembered and deleted later')
} catch (e) { await page.screenshot({ path: '/tmp/failed.png' }).catch(() => {}); throw e }
finally { await cleanUp(home, [server], browser) }
