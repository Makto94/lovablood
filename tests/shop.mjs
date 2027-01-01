// Emails, payments, domains and the security checks. Google Cloud, Stripe and Resend are played by
// stand-ins: this proves what a built app asks of them and what it does with their answers, not that
// they would answer so.
//   node tests/shop.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/security, cli/setup, starter/heart/events, starter/heart/mail, starter/heart/pay, studio/accounts
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeBucket } from './fake_bucket.mjs'
import { fakeModel } from './fake_model.mjs'
import { blood, cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-shop-'))
const bin = join(home, 'bin')
mkdirSync(bin)
const TRIAL = 'sk_' + 'test_stand_in_for_a_key', LIVE = 'rk_' + 'live_stand_in_for_a_key', MAIL = 're_stand_in_for_a_key', HOOK = 'whsec_' + 'stand_in_for_a_secret'
const port = await freePort(), live = await freePort()
const sleep = ms => new Promise(r => setTimeout(r, ms))
const bucket = await fakeBucket()

const letters = [], sessions = new Map(), looks = []
let mailDown = false, noCharges = false, stripeDown = false, hold = null
const others = createServer(async (req, res) => {
  let raw = ''
  for await (const c of req) raw += c
  const say = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  const key = req.headers.authorization?.slice(7), u = new URL(req.url, 'http://x')
  if (u.pathname === '/emails') {
    if (key !== MAIL) return say(401, { message: 'API key is invalid' })
    if (mailDown) return say(403, { message: 'The example.com domain is not verified' })
    letters.push(JSON.parse(raw))
    return say(200, { id: 'x' })
  }
  if (key !== TRIAL && key !== LIVE) return say(401, { error: { message: 'Invalid API Key provided' } })
  if (!req.headers['stripe-version']) return say(400, { error: { message: 'no version' } })
  if (req.method === 'POST') {
    const id = 'cs_' + sessions.size, form = Object.fromEntries(new URLSearchParams(raw))
    const s = { id, form, key, once: req.headers['idempotency-key'], url: 'https://checkout.stripe.com/c/pay/' + id, status: 'open', payment_status: 'unpaid' }
    sessions.set(id, s)
    return say(200, s)
  }
  const s = sessions.get(u.pathname.split('/').at(-1))
  if (!s || s.key !== key) return say(404, { error: { message: 'No such checkout session' } })
  // Like Stripe, it gives only an id for what wasn't asked for, and refuses a key that may not read it.
  const wants = u.searchParams.getAll('expand[]'), { form, key: _, once, charge, ...shown } = s
  looks.push({ id: s.id, wants })
  if (stripeDown) return say(503, {})
  if (charge && wants.includes('payment_intent.latest_charge')) {
    if (noCharges) return say(403, { error: { message: 'The provided key does not have the required permissions for this endpoint' } })
    shown.payment_intent = { id: 'pi_' + s.id, latest_charge: { id: 'ch_' + s.id, ...charge } }
  } else if (charge) shown.payment_intent = 'pi_' + s.id
  if (shown.subscription) shown.subscription = wants.includes('subscription') ? { id: 'sub_' + s.id, ...shown.subscription } : 'sub_' + s.id
  const answer = JSON.parse(JSON.stringify(shown))
  if (hold) await hold()
  say(200, answer)
})
await new Promise(r => others.listen(0, '127.0.0.1', r))
const other = `http://127.0.0.1:${others.address().port}`

const put = (name, text) => { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755) }
const calls = join(home, 'calls'), given = join(home, 'given'), verified = join(home, 'verified'), ready = join(home, 'ready')
put('gcloud', `#!/bin/bash
echo "$*" >> ${calls}
case "$*" in
  "config list"*) echo '{"core":{"account":"someone@example.com","project":"my-yoga-1"}}' ;;
  "domains list-user-verified"*) cat ${verified} 2>/dev/null; true ;;
  "beta run domain-mappings describe"*)
    if [ -e ${ready} ]; then echo '{"status":{"conditions":[{"type":"Ready","status":"True"}],"resourceRecords":[{"type":"CNAME","name":"www","rrdata":"ghs.googlehosted.com."}]}}'
    else echo '{"status":{"conditions":[{"type":"Ready","status":"Unknown","message":"Waiting for certificate provisioning."}],"resourceRecords":[{"type":"CNAME","name":"www","rrdata":"ghs.googlehosted.com."}]}}'; fi ;;
  *" describe "*) grep -q "$2 $3 create\\|$1 $2 create" ${calls} ;;
  "secrets versions add"*) cat > ${given} ;;
  "run deploy"*)
    for a in "$@"; do case "$a" in --source=*) cd "\${a#--source=}" ;; --set-env-vars=*) export "\${a#--set-env-vars=}" ;; esac; done
    BLOOD=${blood} ./build.sh > ${home}/build.log 2>&1 || { echo "ERROR: build failed" >&2; exit 1; }
    cd dist
    PORT=${live} HEART_SECRETS="$(cat ${given})" HEART_GOOGLE=${bucket.url} HEART_GOOGLE_META=${bucket.url} setsid ./server --public > ${home}/live.log 2>&1 < /dev/null &
    echo $! > ${home}/live.pid
    echo "https://yoga.example.run.app" ;;
esac
`)
const real = execFileSync('which', ['curl'], { encoding: 'utf8' }).trim()
put('curl', `#!/bin/bash
args=()
for a in "$@"; do a="\${a/https:\\/\\/yoga.example.run.app/http://127.0.0.1:${live}}"; args+=("\${a/=https/=http}"); done
case " $* " in *" -K - "*) ;; *) exec ${real} "\${args[@]}" ;; esac
sed -e 's#https://yoga.example.run.app#http://127.0.0.1:${live}#' -e 's#url = "https://api.stripe.com/v1/checkout/sessions#url = "${other}/s#' -e 's#https://api.resend.com#${other}#' | ${real} "\${args[@]}"
`)

const shop = readFileSync(join(root, 'tests/shop.blood'), 'utf8')
const model = await fakeModel([
  { tool: 'write_file', input: { path: 'app/app_tests.blood', content: 'namespace app\n\ntest "it has a name" { assert TITLE == "Low Tide Yoga" }\n' } },
  // An email about a table that isn't there: the proof refuses it in words the model can act on.
  { tool: 'write_file', input: { path: 'app/app.blood', content: shop.replace('table: "bookings", subject', 'table: "visits", subject') } },
  { text: 'Done.' },
  { tool: 'write_file', input: { path: 'app/app.blood', content: shop } },
  { text: 'Your studio is open.' },
  { tool: 'write_file', input: { path: 'app/app.blood', content: shop.replace('rule: .Private', 'rule: .Team').replace('v.text("p", "said", "", m.said)', 'v.trusted(m.said)') } },
  { text: 'Shared.' },
  { tool: 'write_file', input: { path: 'app/app.blood', content: shop } },
  { text: 'Fixed.' },
])
const at = `http://localhost:${port}`, site = `http://localhost:${live}`
const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url }
const studio = spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] })
const post = (path, body = {}) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
const project = async id => (await fetch(`${at}/api/p/${id}`)).json()
async function finished(id) { for (let i = 0; i < 600; i++) { const p = await project(id); if (!p.running) return p; await sleep(200) } throw new Error('the turn never finished') }
async function until(check, what) { for (let i = 0; i < 150; i++) { if (await check().catch(() => false)) return; await sleep(100) } throw new Error('never happened: ' + what) }
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }
const browser = await chromium.launch()
let id, page, app
const data = async (where, body, status = 200) => {
  const r = await post(`/api/p/${id}/data/${where}`, body), text = await r.text()
  assert.equal(r.status, status, text)
  return r.headers.get('content-type').startsWith('application/json') ? JSON.parse(text) : text
}
const build = async text => { assert.equal((await post(`/api/p/${id}/ask`, { mode: 'build', text, provider: 'local', model: 'scripted' })).status, 200); return finished(id) }
const back = () => page.locator('.tabs [data-key=preview-tab]').click()
const open = name => page.locator(`[data-key=s-${name}]`).click()

try {
  await until(async () => (await fetch(at + '/api/home')).ok, 'the studio starts')

  await step('an email about a missing table is sent back to the model', async () => {
    id = await (await post('/api/projects', { mode: 'build', text: 'A yoga studio', provider: 'local', model: 'scripted' })).text()
    const p = await finished(id)
    assert.equal(p.versions.length, 2, JSON.stringify(p.events, null, 1))
    assert.match(JSON.stringify(model.seen[3].body.messages.at(-1)), /which isn't declared/)
  })

  await step('a preview shows its emails and sends none', async () => {
    page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
    page.setDefaultTimeout(15000)
    await page.goto(at)
    await page.getByRole('button', { name: /Low Tide Yoga/ }).first().click()
    app = page.frameLocator('iframe[data-key=preview]')
    await app.getByLabel('Your name').fill('Robin')
    await app.getByRole('button', { name: 'Book Monday' }).click()
    await app.getByText('Done').waitFor()
    await app.getByLabel('Email').fill('robin@example.com')
    await app.getByLabel('Password').fill('correct horse')
    await app.getByRole('button', { name: 'Sign up' }).click()
    await app.getByText('Signed in as robin@example.com').waitFor()
    // Nobody has shown yet that this address is Robin's, so the list waits, and so does its email.
    await app.getByRole('button', { name: 'Join the list' }).click()
    await app.getByText('Confirm your email address first: enter the code we sent to robin@example.com, or ask for a new one.').waitFor()
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await open('users')
    await page.getByText("Hasn't confirmed this address yet").waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'unconfirmed.png') })
    await open('emails')
    await page.getByText(/^Connect Resend before you publish/).waitFor()
    const code = (await page.getByText(/^Your code is \d{8}/).textContent()).match(/\d{8}/)[0]
    if (shots) await page.screenshot({ path: join(shots, 'confirm.png') })
    await back()
    await app.getByText('We sent a code to robin@example.com.').waitFor()
    await app.getByLabel('Code').fill(code === '00000000' ? '1' : '00000000')
    await app.getByRole('button', { name: 'Confirm' }).click()
    await app.getByText('That code is wrong or too old.').waitFor()
    await app.getByLabel('Code').fill(code)
    await app.getByRole('button', { name: 'Confirm' }).click()
    await app.getByText('We sent a code to').waitFor({ state: 'detached' })
    await app.getByRole('button', { name: 'Join the list' }).click()
    await app.getByRole('button', { name: 'Forgot it' }).click()
    await until(async () => (await data('preview', { op: 'mail' })).length === 4, 'four emails')
    const mail = await data('preview', { op: 'mail' })
    assert.deepEqual(mail.map(m => [m.to, m.subject]).reverse(), [['', 'Robin booked a class'], ['robin@example.com', "Your code for your app's preview"], ['robin@example.com', "You're on the list for Friday"], ['robin@example.com', "Your code for your app's preview"]])
    assert.ok(mail.every(m => m.state === 'preview') && letters.length === 0)
    await app.getByLabel('Password').fill('battery staple')
    await app.getByLabel('Code').fill(mail[0].text.match(/\d{8}/)[0])
    await app.getByRole('button', { name: 'Set password' }).click()
    await sleep(500)
    const base = (await project(id)).preview.replace(/index\.html.*$/, '')
    const signIn = password => fetch(new URL(base + '_data/sign-in', at), { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ email: 'robin@example.com', password }) })
    assert.deepEqual([(await signIn('correct horse')).status, (await signIn('battery staple')).status], [401, 200])
  })

  await step('a test payment opens beside the preview', async () => {
    await app.getByRole('button', { name: 'Buy a class' }).click()
    await app.getByText(/Stripe test key/).waitFor()
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await open('payments')
    await page.getByText('$90.00 a month').waitFor()
    await page.getByRole('button', { name: 'Connect', exact: true }).click()
    await page.getByLabel(/starts with sk_test/).fill(LIVE)
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByText(/test key starts with/).waitFor()
    await page.getByLabel(/starts with sk_test/).fill(TRIAL)
    await page.getByLabel(/starts with sk_live/).fill(LIVE)
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByText('Connected', { exact: true }).waitFor()
    await back()
    await app.getByRole('button', { name: 'Buy a class' }).click()
    const link = page.getByRole('link', { name: "Open Stripe's page" })
    await link.waitFor()
    assert.equal(await link.getAttribute('href'), 'https://checkout.stripe.com/c/pay/cs_0')
    const s = sessions.get('cs_0')
    assert.equal(s.key, TRIAL, 'a preview used the live key')
    assert.deepEqual([s.form.mode, s.form['line_items[0][quantity]'], s.form['line_items[0][price_data][unit_amount]'], s.form.success_url], ['payment', '2', '1800', at + '/paid'])
    assert.match(await (await fetch(at + '/paid')).text(), /test payment/)
  })

  await step('the Security screen finds what is wrong, and only that', async () => {
    assert.deepEqual((await data('security', {})).filter(f => f.ask), [])
    await build('Share the list')
    const list = await data('security', {})
    assert.deepEqual(list.filter(f => f.ask).map(f => [f.level, f.title]), [['critical', 'Anyone who signs up can read and change everything in waitlist'], ['critical', 'Changing text is drawn as HTML']])
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await open('security')
    await page.getByText('Fix this first').first().waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'security.png') })
    await back()
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByText('Security found 2 things to fix first.').waitFor()
    await page.getByRole('button', { name: 'See it' }).click()
    await page.getByText('Fix this first').first().waitFor()
    await build('Fix it')
  })

  await step('publishing takes the keys along, in no argument', async () => {
    await open('emails')
    await page.getByRole('button', { name: 'Connect', exact: true }).click()
    await page.getByLabel('Resend key').fill(MAIL)
    await page.getByLabel(/^Sender/).fill('Low Tide <hello@example.com>')
    await page.getByLabel('Your own address').fill('owner@example.com')
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByText('From Low Tide <hello@example.com>.').waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'emails.png') })
    for (const k of [MAIL, TRIAL, LIVE]) {
      assert.ok(!JSON.stringify(await data('setup', { op: 'look' })).includes(k))
      assert.throws(() => execFileSync('grep', ['-rlF', k, join(home, 'projects')]), { status: 1 })
    }
    await back()
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.locator('[data-key=cloud-who]').selectOption('everyone')
    await page.locator('[data-key=publish-now]').click()
    await page.getByText('Open live app').waitFor({ timeout: 300000 })
    const asked = readFileSync(calls, 'utf8')
    for (const k of [MAIL, TRIAL, LIVE]) assert.ok(!asked.includes(k))
  })

  const context = await browser.newContext(), visitor = await context.newPage()
  visitor.setDefaultTimeout(15000)
  await context.route('https://checkout.stripe.com/**', r => r.fulfill({ contentType: 'text/html', body: '<h1>Pay here</h1>' }))
  const orders = () => data('live', { op: 'orders' })

  await step('the published app sends real emails, and says when one failed', async () => {
    await visitor.goto(site)
    await visitor.getByLabel('Your name').fill('Kim\r\nBcc: x')
    await visitor.getByRole('button', { name: 'Book Monday' }).click()
    await visitor.getByText('Done').waitFor()
    assert.deepEqual([letters[0].from, letters[0].to, letters[0].text], ['Low Tide <hello@example.com>', ['owner@example.com'], letters[0].text])
    assert.ok(!/[\r\n]/.test(letters[0].subject) && letters[0].subject.endsWith('booked a class'))
    mailDown = true
    await visitor.getByRole('button', { name: 'Book Monday' }).click()
    await until(async () => (await data('live', { op: 'mail' })).length === 2, 'the second email is on record')
    mailDown = false
    const [failed, sent] = await data('live', { op: 'mail' })
    assert.deepEqual([failed.state, sent.state, sent.text], ['failed: The example.com domain is not verified', 'sent', ''])
    assert.equal((await data('live', { op: 'overview' })).tables[0].rows, 2, 'a failed email lost the booking')
  })

  await step('a code sets a new password once, and a stranger learns nothing', async () => {
    await visitor.getByLabel('Email').fill('kim@example.com')
    await visitor.getByLabel('Password').fill('correct horse')
    await visitor.getByRole('button', { name: 'Sign up' }).click()
    await visitor.getByText('Signed in as kim@example.com').waitFor()
    // The published app wrote to Kim before anything else can happen in Kim's name.
    assert.deepEqual([letters.at(-1).to, /^Your code is \d{8}\./.test(letters.at(-1).text)], [['kim@example.com'], true])
    await visitor.getByRole('button', { name: 'Become a member' }).click()
    await visitor.getByText(/^Confirm your email address first/).waitFor()
    assert.equal(sessions.size, 1, 'an unconfirmed person reached the checkout')
    const ask = (op, body) => fetch(`${site}/_data/${op}`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
    const before = letters.length
    const [a, b] = [await ask('forgot', { email: 'nobody@example.com' }), await ask('forgot', { email: 'kim@example.com' })]
    assert.deepEqual([a.status, await a.text()], [b.status, await b.text()])
    assert.equal(letters.length, before + 1)
    const code = letters.at(-1).text.match(/\d{8}/)[0]
    const reset = (password, email = 'kim@example.com') => ask('reset', { email, password, next: 'battery staple' })
    assert.equal((await reset(code === '00000000' ? '1' : '00000000')).status, 401)
    assert.equal((await reset(code, 'nobody@example.com')).status, 401)
    assert.equal((await reset(code)).status, 200)
    assert.equal((await reset(code)).status, 401, 'a code worked twice')
    assert.ok(![...bucket.blobs.values()].join('').includes(code), 'the code was kept')
    await visitor.reload()
    await visitor.waitForTimeout(500)
    assert.equal(await visitor.getByText('Signed in as').count(), 0, 'the old session still works')
  })

  await step('a payment counts only when Stripe says so', async () => {
    await visitor.getByRole('button', { name: 'Buy a class' }).click()
    await visitor.getByText('Pay here').waitFor()
    const s = [...sessions.values()].at(-1)
    assert.equal(s.key, LIVE)
    const back = new URL(s.form.success_url)
    assert.ok(back.pathname.startsWith('/_paid/') && s.once === back.pathname.split('/')[2])
    // Going back without having paid doesn't make it paid.
    await visitor.goto(site + back.pathname)
    assert.equal(new URL(visitor.url()).pathname, '/')
    assert.equal((await orders())[0].state, 'open')
    Object.assign(s, { status: 'complete', payment_status: 'paid', customer_details: { email: 'kim@example.com' } })
    await visitor.goto(site + back.pathname)
    await visitor.getByRole('heading', { name: 'Thank you' }).waitFor()
    assert.equal(new URL(visitor.url()).pathname, '/thanks')
    const [o] = await orders()
    assert.deepEqual([o.state, o.cents, o.quantity, o.note, o.email, o.trial], ['paid', 3600, 2, 'Monday', 'kim@example.com', false])
  })

  await step('a browser can neither set a price nor choose where to go', async () => {
    const buy = body => fetch(`${site}/_data/buy`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
    const n = sessions.size
    for (const [body, status] of [[{ price: 'free' }, 404], [{ price: 'class', back: '//evil.example' }, 400], [{ price: 'class', back: 'https://evil.example' }, 400], [{ price: 'class', quantity: 0 }, 400], [{ price: 'member' }, 401]]) assert.equal((await buy(body)).status, status, JSON.stringify(body))
    assert.equal(sessions.size, n)
    await buy({ price: 'class', cents: 1 })
    assert.equal([...sessions.values()].at(-1).form['line_items[0][price_data][unit_amount]'], '1800')
    assert.equal((await fetch(`${site}/_data/orders`, { method: 'POST', headers: { 'x-lovablood': '1' } })).status, 401)
  })

  await step('a member sees a subscription as their own', async () => {
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await visitor.getByLabel('Email').fill('kim@example.com')
    await visitor.getByLabel('Password').fill('battery staple')
    await visitor.getByRole('button', { name: 'Forgot it' }).waitFor()
    await visitor.evaluate(() => fetch('/_data/sign-in', { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ email: 'kim@example.com', password: 'battery staple' }) }))
    await visitor.goto(site)
    await visitor.getByRole('button', { name: 'Become a member' }).click()
    await visitor.getByText('Pay here').waitFor()
    const s = [...sessions.values()].at(-1)
    assert.deepEqual([s.form.mode, s.form['line_items[0][price_data][recurring][interval]'], s.form.customer_email], ['subscription', 'month', 'kim@example.com'])
    Object.assign(s, { status: 'complete', payment_status: 'paid', subscription: { status: 'active' } })
    await visitor.goto(site + new URL(s.form.success_url).pathname)
    await visitor.getByText('Membership: paid').waitFor()
    assert.equal(await visitor.locator('.order').count(), 1, "a stranger's order showed")
    await open('payments')
    await page.locator('[data-key=where-live]').click()
    await page.getByText('$90.00 a month, kim@example.com').waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'payments.png') })
  })

  await step('a refund shows to the buyer and the owner, and a part of one only to the owner', async () => {
    await visitor.getByRole('button', { name: 'Buy a class' }).click()
    await visitor.getByText('Pay here').waitFor()
    const s = [...sessions.values()].at(-1), member = [...sessions.values()].find(x => x.subscription)
    const back = x => visitor.goto(site + new URL(x.form.success_url).pathname)
    const mine = async () => (await orders()).find(o => o.price === 'class' && o.email === 'kim@example.com' && o.at === newest)
    Object.assign(s, { status: 'complete', payment_status: 'paid', customer_details: { email: 'kim@example.com' }, charge: { refunded: false, amount_refunded: 0 } })
    await back(s)
    await visitor.getByText('One class: paid').waitFor()
    const newest = (await orders())[0].at

    // Looking again makes no request: what Stripe said is recent.
    const before = looks.length
    await orders(); await orders()
    await visitor.reload()
    await visitor.getByText('One class: paid').waitFor()
    assert.deepEqual(looks.slice(before).filter(l => l.id === s.id || l.id === member.id), [])

    // A key that may not read charges loses nothing, and the owner hears of it.
    noCharges = true
    await back(s)
    assert.deepEqual([(await mine()).state, (await mine()).blind], ['paid', true])
    noCharges = false

    s.charge = { refunded: false, amount_refunded: 900 }
    await back(s)
    assert.equal(new URL(visitor.url()).pathname, '/thanks')
    await visitor.getByText('One class: paid').waitFor()
    assert.deepEqual([(await mine()).state, (await mine()).refunded, (await mine()).blind], ['paid', 900, false])
    const seen = await visitor.evaluate(async () => (await fetch('/_data/orders', { method: 'POST', headers: { 'x-lovablood': '1' } })).json())
    assert.ok(seen.length === 2 && seen.every(o => !o.refunded && !o.email), JSON.stringify(seen))
    await open('emails')
    await open('payments')
    await page.getByText('$36.00, kim@example.com, $9.00 refunded').waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'refunds.png') })

    s.charge = { refunded: true, amount_refunded: 3600 }
    await back(s)
    assert.equal(new URL(visitor.url()).pathname, '/')
    await visitor.getByText('One class: refunded').waitFor()
    await open('emails')
    await open('payments')
    await page.getByText('Refunded', { exact: true }).waitFor()

    // Refunding a month doesn't end a subscription. Cancelling it does.
    await back(member)
    await visitor.getByText('Membership: paid').waitFor()
    member.subscription = { status: 'canceled' }
    await back(member)
    await visitor.getByText('Membership: ended').waitFor()
    assert.deepEqual(looks.at(-1), { id: member.id, wants: ['subscription'] })
  })

  await step('a table opens to who paid, and closes when that ends', async () => {
    const list = () => visitor.evaluate(async () => { const r = await fetch('/_data/list', { method: 'POST', headers: { 'x-lovablood': '1' }, body: '{"table":"lessons"}' }); return [r.status, await r.text()] })
    const back = x => visitor.goto(site + new URL(x.form.success_url).pathname)
    await data('live', { op: 'insert', table: 'lessons', row: '{"name":"Breathing"}' })
    // The membership ended in the step before.
    await visitor.reload()
    await visitor.getByText('Members only. This is only for people who paid for Membership.').waitFor()
    assert.equal((await list())[0], 402)
    const stranger = await fetch(`${site}/_data/list`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: '{"table":"lessons"}' })
    assert.deepEqual([stranger.status, await stranger.text()], [401, 'Sign in first.'])

    const join = async () => {
      await visitor.goto(site)
      await visitor.getByRole('button', { name: 'Become a member' }).click()
      await visitor.getByText('Pay here').waitFor()
      return Object.assign([...sessions.values()].at(-1), { status: 'complete', payment_status: 'paid', subscription: { status: 'active' } })
    }
    const s = await join()
    const asks = () => looks.filter(l => l.id === s.id).length
    await back(s)
    await visitor.getByText('Lesson: Breathing').waitFor()
    // What Stripe said is recent, so reading asks nothing.
    const fresh = asks()
    for (let i = 0; i < 5; i++) assert.equal((await list())[0], 200)
    assert.equal(asks(), fresh)

    // Two hours pass: the next entry in the bucket makes Stripe's answer that much older.
    const age = async x => {
      const order = new URL(x.form.success_url).pathname.split('/')[2]
      const logs = [...bucket.blobs.keys()].filter(n => n.startsWith('log/')).sort()
      const row = logs.flatMap(n => JSON.parse(bucket.blobs.get(n)).changes).filter(c => c.table === '_orders' && c.row.id === order).at(-1).row
      const next = 'log/' + String(Number(logs.at(-1).slice(4)) + 1).padStart(20, '0')
      const body = JSON.parse(row.body)
      bucket.blobs.set(next, Buffer.from(JSON.stringify({ by: 'the test', changes: [{ table: '_orders', gone: false, row: { ...row, body: JSON.stringify({ ...body, checked: body.checked - 7200000 }) } }] })))
      await sleep(5500) // The server looks for others' entries every five seconds.
    }
    stripeDown = true
    await age(s)
    for (let i = 0; i < 3; i++) assert.deepEqual([(await list())[0], asks()], [200, fresh + 1], 'Stripe was down')
    stripeDown = false
    s.subscription = { status: 'canceled' }
    await back(s)
    assert.equal((await list())[0], 402)

    // Paid, and the page closed before it led back: reading finds out.
    const t = await join()
    await visitor.goto(site)
    await sleep(5500)
    assert.equal((await list())[0], 200)
    t.subscription = { status: 'canceled' }
    await back(t)
    assert.equal((await list())[0], 402)

    // Reading also finds out that a membership ended.
    const u = await join()
    await back(u)
    assert.equal((await list())[0], 200)
    u.subscription = { status: 'canceled' }
    await age(u)
    assert.equal((await list())[0], 402)

    // A payment fails for good, and reading again and again doesn't ask Stripe again and again.
    const w = await join()
    const asked = () => looks.filter(l => l.id === w.id).length
    w.subscription = { status: 'unpaid' }
    await back(w)
    const once = asked()
    for (let i = 0; i < 5; i++) assert.equal((await list())[0], 402)
    assert.equal(asked(), once)
    // Paid late: the same membership opens the table again.
    w.subscription = { status: 'active' }
    await age(w)
    assert.deepEqual([(await list())[0], asked()], [200, once + 1])
    // A cancelled one is final, however old the answer is.
    w.subscription = { status: 'canceled' }
    await back(w)
    await age(w)
    const last = asked()
    assert.deepEqual([(await list())[0], asked()], [402, last])
    assert.equal(await visitor.evaluate(async () => (await fetch('/_data/orders', { method: 'POST', headers: { 'x-lovablood': '1' }, body: '' })).status), 200)
    assert.equal(asked(), last)
    await open('database')
    await page.locator('[data-key=table-lessons]').click()
    await page.getByText('Only for people who paid for Membership, and admins.').waitFor()
    await open('payments')
  })

  // Stripe's side of an event, as https://docs.stripe.com/webhooks#verify-manually describes it.
  const sign = (body, { secret = HOOK, t = Math.floor(Date.now() / 1000) } = {}) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`
  const send = (body, header) => fetch(`${site}/_stripe`, { method: 'POST', headers: { 'content-type': 'application/json', ...(header && { 'stripe-signature': header }) }, body })
  const event = (type, object) => JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object } }, null, 2)
  const tell = async (type, object) => { const body = event(type, object); return (await send(body, sign(body))).status }
  const ended = x => event('customer.subscription.deleted', { id: 'sub_' + x.id, object: 'subscription', status: 'canceled' })

  await step('without a signing secret there is no address for events, and the screen says how to get one', async () => {
    assert.equal(await tell('checkout.session.completed', { id: 'cs_1' }), 404)
    await page.getByText('Optional. Stripe tells the published app at once', { exact: false }).waitFor()
    await page.locator('[data-key=change-hook]').click()
    await page.getByText('https://yoga.example.run.app/_stripe').waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'events.png') })
    await page.getByLabel(/^Starts with whsec_/).fill(LIVE)
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByText("Stripe's signing secret starts with whsec_.").waitFor()
    await page.getByLabel(/^Starts with whsec_/).fill(HOOK)
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByText("The published app doesn't have the signing secret yet. Publish again.").waitFor()
    // It stays when a key of the account changes, and never comes back to the studio or into the project.
    await data('setup', { op: 'pay', name: LIVE })
    const setup = await data('setup', { op: 'look' })
    assert.ok(setup.hook && !JSON.stringify(setup).includes(HOOK))
    assert.throws(() => execFileSync('grep', ['-rlF', HOOK, join(home, 'projects')]), { status: 1 })
    // The published app gets it the next time it is published.
    process.kill(Number(readFileSync(join(home, 'live.pid'), 'utf8')))
    await until(async () => !(await fetch(site).catch(() => null)), 'the old server ends')
    await back()
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.locator('[data-key=cloud-who]').selectOption('everyone')
    await page.locator('[data-key=publish-now]').click()
    // It builds the app again, which takes as long as the machine is busy.
    await until(async () => (await project(id)).running, 'the publishing starts')
    await finished(id)
    assert.ok((await fetch(site)).ok)
    assert.ok(!readFileSync(calls, 'utf8').includes(HOOK))
    assert.deepEqual(await data('live', { op: 'events' }), { on: true, ever: false, ago: 0 })
  })

  await step('an event without a good and recent signature is refused, and asks nothing', async () => {
    const before = looks.length, logs = () => [...bucket.blobs.keys()].filter(n => n.startsWith('log/')).length, wrote = logs()
    const body = event('checkout.session.completed', { id: [...sessions.keys()].at(-1) }), now = Math.floor(Date.now() / 1000)
    const wrong = [undefined, '', 'nonsense', sign(body, { secret: 'whsec_another' }), sign(body, { t: now - 400 }), sign(body, { t: now + 400 }), sign(body + ' '), sign(body).replace('v1=', 'v0=')]
    for (const h of wrong) assert.equal((await send(body, h)).status, 400, h)
    const long = JSON.stringify('x'.repeat(64_001))
    assert.equal((await send(long, sign(long))).status, 413)
    // A flood of them leaves the app answering.
    const flood = await Promise.all(Array.from({ length: 300 }, () => send(body, sign(body, { secret: 'whsec_another' })).then(r => r.status)))
    assert.ok(flood.every(s => s === 400 || s === 503) && flood.includes(400), [...new Set(flood)].join())
    assert.ok((await fetch(site)).ok)
    assert.equal(looks.length, before)
    assert.equal(logs(), wrote)
    assert.equal((await data('live', { op: 'events' })).ever, false)
  })

  await step('an event only makes the app ask Stripe, whose answer counts', async () => {
    const buyClass = async () => {
      await visitor.goto(site)
      await visitor.getByRole('button', { name: 'Buy a class' }).click()
      await visitor.getByText('Pay here').waitFor()
      const s = [...sessions.values()].at(-1), order = s.form.client_reference_id
      return { s, state: async () => { const o = (await orders()).find(o => o.id === order); return [o.state, o.refunded] }, asks: () => looks.filter(l => l.id === s.id).length }
    }
    // The event claims a payment that Stripe knows nothing of.
    const a = await buyClass()
    assert.equal(await tell('checkout.session.completed', { id: a.s.id, payment_status: 'paid', status: 'complete' }), 200)
    assert.equal(a.asks(), 1)
    assert.equal((await a.state())[0], 'open')
    // Paid, and the buyer never came back.
    Object.assign(a.s, { status: 'complete', payment_status: 'paid', charge: { refunded: false, amount_refunded: 0 } })
    const body = event('checkout.session.completed', { id: a.s.id })
    // Two signatures, as while a secret is replaced, and the parts that are only for debugging.
    assert.equal((await send(body, sign(body, { secret: 'whsec_the_next_one' }) + ',' + sign(body).split(',')[1] + ',secret=whsec_****,destination=we_1,payload=a25aefc6')).status, 200)
    assert.equal((await a.state())[0], 'paid')
    // A refund names the payment, not the checkout.
    a.s.charge = { refunded: true, amount_refunded: 3600 }
    const refund = { id: 'ch_' + a.s.id, object: 'charge', payment_intent: 'pi_' + a.s.id, refunded: true }
    assert.equal(await tell('charge.refunded', refund), 200)
    assert.deepEqual(await a.state(), ['refunded', 3600])
    // The first event comes again, after the refund.
    assert.equal((await send(body, sign(body))).status, 200)
    assert.deepEqual(await a.state(), ['refunded', 3600])

    // Nobody's order here: nothing to ask.
    const before = looks.length
    for (const o of [{ id: 'cs_of_another_shop' }, { id: 'ch_9', payment_intent: 'pi_9' }, { id: 'cus_1' }]) assert.equal(await tell('some.event', o), 200)
    assert.equal(looks.length, before)

    // Stripe doesn't answer: the event has to come again, and the order stays.
    stripeDown = true
    assert.equal(await tell('charge.refunded', refund), 503)
    stripeDown = false
    assert.deepEqual(await a.state(), ['refunded', 3600])

    // An older answer that arrives last doesn't replace the newer one.
    const b = await buyClass()
    Object.assign(b.s, { status: 'complete', payment_status: 'paid', charge: { refunded: false, amount_refunded: 0 } })
    assert.equal(await tell('checkout.session.completed', { id: b.s.id }), 200)
    let release, first = true
    const gate = new Promise(r => { release = r })
    hold = () => { if (first) { first = false; return gate } }
    const old = tell('refund.updated', { id: 're_1', payment_intent: 'pi_' + b.s.id })
    await until(async () => !first, 'the first question is asked')
    b.s.charge = { refunded: true, amount_refunded: 3600 }
    assert.equal(await tell('charge.refunded', { id: 'ch_1', payment_intent: 'pi_' + b.s.id }), 200)
    release()
    assert.equal(await old, 200)
    hold = null
    assert.deepEqual(await b.state(), ['refunded', 3600])

    // Many real ones at once: two questions at a time, and six a minute about one order.
    const c = await buyClass()
    let now = 0, most = 0
    hold = async () => { most = Math.max(most, ++now); await sleep(100); now-- }
    const all = await Promise.all(Array.from({ length: 40 }, () => tell('checkout.session.completed', { id: c.s.id })))
    hold = null
    assert.ok(all.includes(200) && all.every(s => s === 200 || s === 503), all.join())
    assert.ok(most <= 2 && c.asks() <= 6, `${most} at once, ${c.asks()} in all`)
  })

  await step('a cancelled subscription closes the table at once, and the screen shows that events arrive', async () => {
    const list = () => visitor.evaluate(async () => (await fetch('/_data/list', { method: 'POST', headers: { 'x-lovablood': '1' }, body: '{"table":"lessons"}' })).status)
    await visitor.goto(site)
    await visitor.getByRole('button', { name: 'Become a member' }).click()
    await visitor.getByText('Pay here').waitFor()
    const s = Object.assign([...sessions.values()].at(-1), { status: 'complete', payment_status: 'paid', subscription: { status: 'active' } })
    // One about the subscription comes first, when nothing here knows its number yet.
    const early = ended(s)
    assert.equal((await send(early, sign(early))).status, 200)
    assert.equal(await tell('checkout.session.completed', { id: s.id, subscription: 'sub_' + s.id }), 200)
    await visitor.goto(site)
    assert.equal(await list(), 200)
    // The event says that it ended, and Stripe says that it didn't.
    assert.equal((await send(early, sign(early))).status, 200)
    assert.equal(await list(), 200)
    s.subscription = { status: 'canceled' }
    assert.equal((await send(early, sign(early))).status, 200)
    assert.equal(await list(), 402)
    assert.equal((await data('live', { op: 'events' })).ever, true)
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await open('payments')
    await page.getByText(/^Events arrive\. Newest on record: /).waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'events-arrive.png') })
  })

  await step('a domain is connected once Google knows whose it is', async () => {
    assert.equal((await post(`/api/p/${id}/ask`, { mode: 'domain', new: 'example.com --x' })).status >= 400, true)
    writeFileSync(verified, 'another.example\n')
    await open('domains')
    const connect = async () => { await page.getByLabel('www.example.com').fill('https://www.lowtide.example/'); await page.getByRole('button', { name: 'Connect', exact: true }).click() }
    await connect()
    await page.getByText(/Google doesn't know yet that www.lowtide.example is yours/).waitFor()
    assert.ok(!readFileSync(calls, 'utf8').includes('domain-mappings create'))
    writeFileSync(verified, 'another.example\nlowtide.example\n')
    await connect()
    await page.getByText(/is connected on Google's side/).waitFor()
    await page.getByRole('button', { name: 'Check again' }).click()
    await page.getByText('ghs.googlehosted.com.').waitFor()
    if (shots) await page.screenshot({ path: join(shots, 'domains.png') })
    writeFileSync(ready, '')
    await page.getByRole('button', { name: 'Check again' }).click()
    await page.getByRole('link', { name: 'www.lowtide.example' }).waitFor()
    assert.match(readFileSync(calls, 'utf8'), /beta run domain-mappings create --domain=www.lowtide.example --region=us-central1 --project=my-yoga-1 --quiet --service=app-[a-z0-9-]+ --format=json/)
  })

  await step('taking the app offline lets go of the domain first', async () => {
    await back()
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByRole('button', { name: 'Take it offline' }).click()
    await page.getByText(/Its data is still in your bucket/).waitFor()
    const asked = readFileSync(calls, 'utf8')
    assert.ok(asked.indexOf('domain-mappings delete --domain=www.lowtide.example') > 0 && asked.indexOf('domain-mappings delete') < asked.indexOf('run services delete'))
  })
  console.log('all passed')
} catch (error) {
  for (const c of browser.contexts()) for (const [i, p] of c.pages().entries()) await p.screenshot({ path: `/tmp/shop-failed-${browser.contexts().indexOf(c)}-${i}.png` }).catch(() => {})
  for (const f of ['build.log', 'live.log']) if (existsSync(join(home, f))) console.error(readFileSync(join(home, f), 'utf8').slice(-1500))
  throw error
} finally {
  // The published server has a session of its own, and only its pid file says where it is.
  const published = existsSync(join(home, 'live.pid')) && Number(readFileSync(join(home, 'live.pid'), 'utf8'))
  await cleanUp(home, [studio, published], browser, bucket, model, others)
}
