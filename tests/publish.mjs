// Publishes through a stand-in for gcloud that records its arguments and runs the app here instead.
// It proves what Lovablood asks Google for, not what Google answers.
//   node tests/publish.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/leftovers, cli/publish, cli/timer, starter/Dockerfile, studio/leftovers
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
// What the stand-in has: a file for each thing, named after its kind and name. What it deletes moves to `gone`.
const timers = join(home, 'timers'), things = join(home, 'things')
mkdirSync(bin); mkdirSync(timers); mkdirSync(things); mkdirSync(join(home, 'gone'))
const put = (name, text) => { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755) }
put('gcloud', `#!/bin/sh
echo "$*" >> ${calls}
case "$*" in
  "auth print-identity-token"*) echo me.and-only_me ;;
  "config list"*) echo '{"core":{"account":"someone@example.com","project":"my-shop-1"}}' ;;
  "services enable cloudscheduler"*) [ -e ${home}/refuse-api ] && { echo "ERROR: (gcloud.services.enable) PERMISSION_DENIED: Not allowed to enable it" >&2; exit 1; }; true ;;
  "scheduler jobs"*)
    verb=$3; name=$4; [ "$verb" = create ] || [ "$verb" = update ] && name=$5
    [ -e ${home}/refuse-timer ] && { echo "ERROR: (gcloud.scheduler.jobs.$verb) $(cat ${home}/refuse-timer)" >&2; exit 1; }
    [ "$verb" = create ] && [ -e ${timers}/$name ] && { echo "ERROR: (gcloud.scheduler.jobs.create.http) ALREADY_EXISTS: Job already exists." >&2; exit 1; }
    [ "$verb" != create ] && [ ! -e ${timers}/$name ] && { echo "ERROR: (gcloud.scheduler.jobs.$verb) NOT_FOUND: Job not found." >&2; exit 1; }
    case $verb in delete) rm ${timers}/$name ;; describe) echo https://someone-else.example/ ;; *) echo "$*" > ${timers}/$name ;; esac ;;
  "secrets versions add"*) cat > /dev/null ;;
  *add-iam-policy-binding*) ;;
  "iam service-accounts list"*) for f in ${things}/account-*; do case "$*" in *"--filter=email=\${f#${things}/account-} "*) [ -e "$f" ] && echo "\${f#${things}/account-}" ;; esac; done; true ;;
  "storage buckets "*|"storage rm "*|"secrets "*|"iam service-accounts "*|"run services "*)
    case "$*" in
      "storage rm --recursive "*) kind=bucket; verb=delete; name=$4 ;;
      "storage buckets"*) kind=bucket; verb=$3; name=$4 ;;
      secrets*) kind=secret; verb=$2; name=$3 ;;
      iam*) kind=account; verb=$3; name=$4; case "$name" in *@*) ;; *) name=$name@my-shop-1.iam.gserviceaccount.com ;; esac ;;
      *) kind=app; verb=$3; name=$4 ;;
    esac
    name=\${name#gs://}; thing=${things}/$kind-$name
    [ $kind$verb = appdelete ] && [ -e ${home}/refuse-offline ] && { echo "ERROR: UNAVAILABLE" >&2; exit 1; }
    [ -e ${home}/$verb-$kind ] && { echo "ERROR: (gcloud) $(cat ${home}/$verb-$kind)" >&2; exit 1; }
    [ $verb = create ] && { touch "$thing"; exit; }
    [ -e "$thing" ] || { case $kind in account) why="PERMISSION_DENIED: (or it may not exist)" ;; app) why="Cannot find service [$name]" ;; *) why="$name not found: 404." ;; esac; echo "ERROR: (gcloud) $why" >&2; exit 1; }
    [ $verb = delete ] && mv "$thing" ${home}/gone; true ;;
  "run deploy"*) [ -e ${home}/refuse ] && { echo "Building..." >&2; echo "ERROR: (gcloud.run.deploy) PERMISSION_DENIED" >&2; exit 1; }; touch ${things}/app-$3; case "$*" in *--no-allow-unauthenticated*) touch ${home}/private ;; *) rm -f ${home}/private ;; esac; [ -e ${home}/half ] && { echo "ERROR: the app didn't start" >&2; exit 1; }; echo "https://app-duel.example.run.app" ;;
esac
`)
// The address is made up, so the check that the app answers there is played as well.
put('curl', `#!/bin/sh
page='<meta name="generator" content="lovablood">'
case "$*" in
  *"-K -"*) grep -q 'X-Serverless-Authorization: Bearer me.and-only_me' && echo "$page" ;;
  *%{http_code}*) [ -e ${home}/private ] && [ ! -e ${home}/open-anyway ] && printf 403 || printf 200 ;;
  *) [ -e ${home}/private ] || echo "$page" ;;
esac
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
  await page.getByRole('button', { name: 'An example' }).click()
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
  await press('Publish')
  await page.getByText('Nothing that Lovablood made for this app is left.').waitFor()
  await press('Cancel')
  rmSync(join(home, 'refuse'))
  console.log("ok  a refusal is shown in Google's words")

  await press('Publish')
  await page.getByText('someone@example.com').waitFor()
  await page.getByLabel('Who can open it').selectOption('everyone')
  await page.locator('[data-key=publish-now]').click()
  await page.getByText('Open live app').waitFor()
  await shot('published')
  const deploys = asked().filter(c => c.startsWith('run deploy'))
  assert.equal(new Set(deploys.map(c => c.split(' ')[2])).size, 1, 'the service changed its name')
  assert.match(deploys[0], / --no-allow-unauthenticated /, 'without a choice it is private')
  assert.match(deploys.at(-1), /^run deploy app-duel-[a-z]{6} --source=\S+ --project=my-shop-1 --region=us-central1 --allow-unauthenticated .* --max-instances=2 /)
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
  const idle = async () => { for (let i = 0; i < 700; i++) { const p = await (await fetch(`http://localhost:${port}/api/p/${id}`)).json(); if (!p.running) return p; await new Promise(r => setTimeout(r, 100)) } throw new Error('it never ended') }
  const publish = async (who = 'everyone') => {
    const from = asked().length, seen = (await idle()).events.length
    await press('Publish')
    await page.locator('[data-key=cloud-who]').selectOption(who)
    await page.locator('[data-key=publish-now]').click()
    for (let i = 0; i < 100 && (await idle()).events.length < seen + 3; i++) await new Promise(r => setTimeout(r, 50))
    const p = await idle()
    return { p, said: p.events.slice(seen), calls: asked().slice(from).filter(c => /scheduler/.test(c)) }
  }
  const offline = async button => { const seen = (await idle()).events.length; await press('Publish'); await press(button); for (let i = 0; i < 100 && (await idle()).events.length < seen + 2; i++) await new Promise(r => setTimeout(r, 50)); const p = await idle(); return { p, said: p.events.slice(seen) } }
  const service = place().service, address = 'https://app-duel.example.run.app'
  const enable = 'services enable cloudscheduler.googleapis.com --project=my-shop-1 --quiet'

  {
    // Private, which is what a new app is without a choice.
    const until = async (what, why) => { for (let i = 0; i < 700; i++) { if (await what()) return; await new Promise(r => setTimeout(r, 100)) } throw new Error(why) }
    const who = () => page.getByLabel('Who can open it').inputValue()
    const last = async () => (await idle()).events.at(-1)
    const mine = `gcloud run services proxy ${service} --project=my-shop-1 --region=us-central1 --port=8095`
    let from = asked().length
    await press('Publish')
    await page.getByText('someone@example.com').waitFor()
    assert.equal(await who(), 'me')
    await page.getByText(/^Only your Google account will be able to open the app\./).waitFor()
    await shot('publish-private')
    await page.locator('[data-key=publish-now]').click()
    await until(async () => (await last()).kind === 'live', 'the private app never went live')
    const made_calls = asked().slice(from)
    assert.ok(made_calls.some(c => /^run deploy .* --no-allow-unauthenticated /.test(c)) && !made_calls.some(c => / --allow-unauthenticated/.test(c)))
    assert.ok(made_calls.includes(`run services add-iam-policy-binding ${service} --region=us-central1 --member=user:someone@example.com --role=roles/run.invoker --project=my-shop-1 --quiet`))
    assert.ok(!made_calls.some(c => /allUsers|me\.and-only_me/.test(c)))
    assert.deepEqual([place().who, (await idle()).opens_with], ['me', mine])
    assert.ok(!readFileSync(own('events.jsonl'), 'utf8').includes('me.and-only_me'), 'the proof of who the person is got into the record')
    await press('Open live app')
    await page.getByText(mine, { exact: true }).waitFor()
    assert.equal(await page.locator('a[href="https://app-duel.example.run.app"]').count(), 0, 'a link that only says Forbidden')
    await shot('share-private')
    await press('Done')
    console.log('ok  a new app is private: a stranger is turned away, and only the person is let in')

    // What was not chosen stays as it is, and an app from before there was a choice stays open.
    const ask = async body => { const seen = (await idle()).events.length; const a = await fetch(`http://localhost:${port}/api/p/${id}/ask`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ mode: 'publish', new: 'my-shop-1', pick: 'us-central1', ...body }) }); if (a.status === 200) await until(async () => { const p = await idle(); return p.events.length > seen + 2 }, 'nothing was published'); return a.status }
    assert.equal(await ask({ who: 'anybody' }), 409)
    from = asked().length
    await ask({})
    assert.ok(asked().slice(from).some(c => /--no-allow-unauthenticated/.test(c)))
    await ask({ who: 'everyone' })
    assert.deepEqual([place().who, (await idle()).opens_with], ['everyone', ''])
    const { who: _who, ...silent } = place()
    writeFileSync(own('publish.json'), JSON.stringify(silent))
    from = asked().length
    await ask({})
    assert.ok(asked().slice(from).some(c => / --allow-unauthenticated/.test(c)))
    assert.equal(place().who, 'everyone')
    // Google says that it is done, and still lets a stranger in. That is never called private.
    writeFileSync(join(home, 'open-anyway'), '')
    await page.locator('a[data-key=live]').waitFor()
    await press('Publish')
    await page.getByText('someone@example.com').waitFor()
    assert.equal(await who(), 'everyone')
    await page.getByLabel('Who can open it').selectOption('me')
    await page.locator('[data-key=publish-now]').click()
    await until(async () => (await last()).kind === 'fail', 'an open app was called private')
    assert.match((await last()).text, /could not confirm that it is private/)
    assert.equal(place().who, 'everyone')
    rmSync(join(home, 'open-anyway'))
    await offline('Take it offline')
    assert.equal(place().who, '')
    console.log('ok  only a choice changes who can open it, and an app that stays open is not called private')
  }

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

  // From here on the app keeps data, so publishing makes more than the app.
  Object.assign(plan, { accounts: 'Open', tables: [{ name: 'notes', rule: 'Private', paid: [] }] })
  declare([])
  const bucket = `${service}-data`, account = `lb-${service.slice(-6)}@my-shop-1.iam.gserviceaccount.com`
  const ours = [`account-${account}`, `bucket-${bucket}`, `secret-${service}`]
  for (const f of ['bucket-of-another-app', 'bucket-duel-data', 'secret-of-another-app', 'account-someone@my-shop-1.iam.gserviceaccount.com']) writeFileSync(join(things, f), '')
  const others = readdirSync(things).sort()
  const there = () => readdirSync(things).filter(f => !others.includes(f)).sort()
  const made = () => place().made.map(m => [m.kind, m.name, m.project, m.ours])
  const post = (path, body = '', headers = { 'x-lovablood': '1' }) => fetch(`http://localhost:${port}/api/p/${id}/${path}`, { method: 'POST', headers, body })
  const no = async (path, body, why, status = 409) => { const a = await post(path, body); assert.equal(a.status, status); assert.match(await a.text(), why) }
  const deletions = from => asked().slice(from).filter(c => / delete |storage rm/.test(c))
  // What the window's presses lead to, without the window.
  const drop = async (path, body) => { const seen = (await idle()).events.length, from = asked().length; const a = await post(path, body); assert.equal(a.status, 200, await a.text()); const p = await idle(); return { p, said: p.events.slice(seen), calls: deletions(from) } }
  r = await publish()
  assert.equal(r.p.live, address)
  assert.deepEqual(there(), [...ours, `app-${service}`].sort())
  assert.deepEqual(made().sort(), [['app', service, 'my-shop-1', true], ['account', account, 'my-shop-1', true], ['bucket', bucket, 'my-shop-1', true], ['secret', service, 'my-shop-1', true]].sort())
  assert.deepEqual(r.p.left, [])
  let mark = asked().length
  await no('left/delete', '', /Take it offline first/)
  await no('left/data/delete', r.p.name, /Take it offline first/)
  // As an ordinary request there is no such thing.
  for (const mode of ['left', 'left-data']) await no('ask', JSON.stringify({ mode, text: r.p.name }), /Unknown mode/, 400)
  assert.equal((await post('left/data/delete', r.p.name, {})).status, 403)
  await offline('Take it offline')
  assert.deepEqual([there(), deletions(mark).length], [ours, 1])
  await press('Publish')
  for (const name of [bucket, service, account]) await page.locator('.left').getByText(name, { exact: true }).waitFor()
  assert.equal(await page.locator('.left li').count(), 3)
  await page.getByText(/It can't be undone/).waitFor()
  await shot('left')
  console.log('ok  going offline deletes the app alone, and the window lists what is left by name')

  mark = asked().length
  const field = page.locator('[data-key=left-name]'), forGood = page.getByRole('button', { name: 'Delete the data for good' })
  await field.fill('duel')
  assert.equal(await forGood.count(), 0)
  await no('left/data/delete', '', /Type the app's name/)
  await no('left/data/delete', bucket, /Type the app's name/)
  assert.deepEqual([deletions(mark), there()], [[], ours])
  writeFileSync(join(home, 'delete-account'), 'PERMISSION_DENIED: Not your account')
  await press('Delete these')
  await page.getByText(/Not everything could be deleted.*Not your account.*Press Publish to try again/).waitFor()
  await idle()
  assert.deepEqual(deletions(mark), [`secrets delete ${service} --project=my-shop-1 --quiet`, `iam service-accounts delete ${account} --project=my-shop-1 --quiet`])
  assert.deepEqual(there(), ours.slice(0, 2))
  assert.deepEqual(made().sort(), [['account', account, 'my-shop-1', true], ['bucket', bucket, 'my-shop-1', true]])
  await press('Publish')
  await page.locator('.left').getByText(/^Still there\. .*Not your account/).waitFor()
  await press('Cancel')
  // It is gone by now, which Google only says when asked for the list.
  rmSync(join(home, 'delete-account')); rmSync(join(things, ours[0]))
  r = await drop('left/delete')
  assert.deepEqual([r.calls.length, made()], [1, [['bucket', bucket, 'my-shop-1', true]]])
  await no('left/delete', '', /Nothing is on record/)
  console.log('ok  the rest goes without the data, and what Google keeps stays on record for another try')

  // Another project with the same bucket on record: somebody copied the folder by hand.
  const copy = join(home, 'projects/by-hand/.lovablood')
  mkdirSync(copy, { recursive: true })
  for (const record of [JSON.stringify({ service: 'app-other', bucket }), `{"bucket": "${bucket}", "url`]) {
    writeFileSync(join(copy, 'publish.json'), record)
    r = await drop('left/data/delete', r.p.name)
    assert.deepEqual([r.calls, there()], [[], [ours[1]]])
    assert.match(r.said.at(-1).text, /The project "by-hand" has it on record too, so it stays/)
  }
  writeFileSync(join(copy, 'publish.json'), '{}')
  writeFileSync(join(home, 'delete-bucket'), 'HTTPError 403: Objects are on hold')
  r = await drop('left/data/delete', r.p.name)
  assert.match(r.said.at(-1).text, /Objects are on hold/)
  assert.deepEqual([there(), made().length, r.p.left[0].why.includes('on hold')], [[ours[1]], 1, true])
  rmSync(join(home, 'delete-bucket'))
  mark = asked().length
  await press('Publish')
  await field.fill(r.p.name)
  await shot('left-data')
  await forGood.click()
  await page.getByText(`Deleted from your Google Cloud: ${bucket}.`).waitFor()
  await idle()
  assert.deepEqual(deletions(mark), [`storage rm --recursive gs://${bucket} --project=my-shop-1 --quiet`])
  assert.deepEqual([readdirSync(things).sort(), made(), place().bucket], [others, [], ''])
  console.log("ok  the data goes only after the app's name, only from this app's bucket, and not while another project has it")

  mark = asked().length
  r = await publish()
  assert.equal(r.p.live, address)
  assert.deepEqual(there(), [...ours, `app-${service}`].sort())
  assert.ok(asked().slice(mark).some(c => c.startsWith('secrets versions add')), 'the new secret is empty')
  await offline('Take it offline')
  console.log('ok  after that, publishing makes everything anew')

  // The timer of a private app calls as the app's own account, which may open that one app.
  declare([half])
  mark = asked().length
  r = await publish('me')
  assert.equal(r.p.timer, true)
  assert.ok(asked().slice(mark).includes(`run services add-iam-policy-binding ${service} --region=us-central1 --member=serviceAccount:${account} --role=roles/run.invoker --project=my-shop-1 --quiet`))
  assert.match(r.calls.at(-1), new RegExp(` --oidc-service-account-email=${account} --oidc-token-audience=${address} `))
  declare([])
  await offline('Take it offline')
  console.log("ok  a private app's timer proves who it is")

  // From before there was a list: named as far as it is known, and never deleted. Publishing again changes nothing about that.
  const { made: _, noted, ...before } = place()
  assert.equal(noted, true)
  writeFileSync(own('publish.json'), JSON.stringify(before))
  mark = asked().length
  for (const again of [false, true]) {
    if (again) { assert.equal((await publish()).p.live, address); await offline('Take it offline') }
    const p = await idle()
    assert.deepEqual(p.left.map(x => [x.name, x.ours]).sort(), [[account, false], [bucket, false], [service, false]].sort())
    await press('Publish')
    await page.getByText(/has no note that it made these/).waitFor()
    await page.getByText(/An earlier Lovablood published this app first/).waitFor()
    assert.equal(await page.getByRole('dialog').getByRole('button', { name: /Delete/ }).count(), 0)
    await shot('left-before')
    await press('Cancel')
    await no('left/delete', '', /Nothing is on record/)
    await no('left/data/delete', p.name, /Nothing is on record/)
  }
  assert.deepEqual([there(), deletions(mark).map(c => c.split(' ').slice(0, 3).join(' '))], [ours, ['run services delete']])
  console.log('ok  what an earlier Lovablood left is named, and never deleted')

  // An answer that never came: it may be someone else's, so it is named and stays.
  for (const f of ours) rmSync(join(things, f))
  const fresh = { service, project: 'my-shop-1', zone: 'us-central1', noted: true }
  writeFileSync(own('publish.json'), JSON.stringify(fresh))
  writeFileSync(join(home, 'create-bucket'), 'HTTPError 503: Try later')
  await publish()
  assert.deepEqual(made(), [['account', account, 'my-shop-1', true], ['bucket', bucket, 'my-shop-1', false]])
  writeFileSync(join(home, 'create-bucket'), 'HTTPError 403: No billing')
  writeFileSync(own('publish.json'), JSON.stringify(fresh))
  rmSync(join(things, ours[0]))
  await publish()
  assert.deepEqual(made(), [['account', account, 'my-shop-1', true]])
  rmSync(join(home, 'create-bucket'))
  // An upload that fails halfway leaves the app, which goes before the data.
  writeFileSync(join(home, 'half'), '')
  r = await publish()
  assert.deepEqual([r.p.live, r.p.left.map(x => x.kind).sort()], ['', ['account', 'app', 'bucket', 'secret']])
  rmSync(join(home, 'half'))
  writeFileSync(join(home, 'refuse-offline'), '')
  r = await drop('left/data/delete', r.p.name)
  assert.deepEqual([r.calls.length, there()], [1, [...ours, `app-${service}`].sort()])
  rmSync(join(home, 'refuse-offline'))
  // A record that was tampered with never becomes an argument.
  const good = readFileSync(own('publish.json'), 'utf8')
  writeFileSync(own('publish.json'), JSON.stringify({ ...fresh, made: ['*', '--all', 'duel*', 'duel-data/**'].map(name => ({ kind: 'bucket', name, project: 'my-shop-1', ours: true })) }))
  r = await drop('left/data/delete', r.p.name)
  assert.deepEqual([r.calls, r.p.left.length], [[], 4])
  writeFileSync(own('publish.json'), good)
  console.log('ok  a lost answer, a failed upload and a record that was changed delete nothing they should not')

  await page.locator('[data-key=name-spot] [data-key=name]').click()
  await press('Delete')
  const dialog = page.getByRole('dialog')
  await dialog.locator('.left').getByText(bucket, { exact: true }).waitFor()
  await dialog.getByText(/Lovablood can't reach it any more once the project is deleted/).waitFor()
  await shot('left-delete')
  await dialog.getByRole('button', { name: 'Delete these' }).click()
  await dialog.locator('.left li').nth(1).waitFor({ state: 'detached' })
  await idle()
  await dialog.locator('[data-key=left-name]').fill(r.p.name)
  assert.deepEqual(there(), [ours[1]])
  await dialog.getByRole('button', { name: 'Delete the data for good' }).click()
  await dialog.getByText('Nothing that Lovablood made for this app is left.').waitFor()
  assert.deepEqual(readdirSync(things).sort(), others)
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.ok(!existsSync(join(home, 'projects', id)))
  console.log('ok  deleting the project offers the same first')
} catch (e) { await page.screenshot({ path: '/tmp/failed.png' }).catch(() => {}); throw e }
finally { await cleanUp(home, [server], browser) }
