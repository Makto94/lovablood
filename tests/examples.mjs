// Every app in examples/ is opened from the studio's first page, which puts it through the same checks,
// tests and build as any app, and then used in a browser. A scripted model changes one of them.
// by_example_tests.blood runs as the tests of a blank app, with `lovablood use`.
//   node tests/examples.mjs
// The pictures come from tests/example_pictures.mjs.
// In the Lab: after a change to cli/opening, examples/, studio/examples, vein/
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-examples-'))
const port = await freePort(), at = `http://localhost:${port}`
const model = await fakeModel([])
const env = { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_PORT: String(port), ANTHROPIC_API_KEY: 'made-up', LOVABLOOD_ANTHROPIC_URL: model.url }
const program = join(root, 'dist/lovablood')
const file = f => readFileSync(join(root, 'examples', f), 'utf8')
const use = (tool, input) => new Promise(done => {
  const p = spawn(program, ['use', tool, '-'], { env })
  let text = ''
  p.stdout.on('data', d => text += d); p.stderr.on('data', d => text += d)
  p.on('close', code => done({ ok: code === 0, text }))
  p.stdin.end(JSON.stringify(input))
})

const names = readdirSync(join(root, 'examples'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
const listed = [...file('README.md').matchAll(/^\| \[([\w-]+)\]/gm)].map(m => m[1]).filter(n => n !== 'by-example')
assert.deepEqual([...listed].sort(), [...names].sort(), 'examples/README.md lists other examples')

assert.match((await use('list_apps', {})).text, /isn't running/)
const start = async () => {
  const p = spawn(program, [String(port)], { env, stdio: 'ignore' })
  for (let i = 0; i < 50 && !(await fetch(at).catch(() => 0)); i++) await new Promise(r => setTimeout(r, 100))
  return p
}
let studio = await start()
let browser
try {
  browser = await chromium.launch()
  const preview = {}, project = {}
  const watched = async page => { page.setDefaultTimeout(60000); page.on('pageerror', e => { throw e }); await page.goto(at); return page }
  const studioPage = async () => watched(await browser.newPage({ viewport: { width: 1280, height: 800 } }))
  const get = async path => (await fetch(at + path)).json()

  const front = await studioPage()
  await front.getByRole('heading', { name: 'Finished apps' }).waitFor()
  const offered = await front.locator('.card:has(img)').evaluateAll(all => all.map(c => ({ name: c.querySelector('img').getAttribute('src').slice(1, -4), title: c.querySelector('.card-name').textContent, needs: c.querySelector('.card-needs')?.textContent ?? '' })))
  assert.deepEqual(offered.map(c => c.name).sort(), ['duel', ...names].sort(), 'the first page offers other examples')
  const card = Object.fromEntries(offered.map(c => [c.name, c]))

  // The server's drawing of the page is there first, and what answers a press comes later. A second press in between
  // would close again what the first one opened.
  const slow = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  slow.setDefaultTimeout(15000)
  let bring
  const held = new Promise(done => bring = done)
  await slow.route('**/app.wasm', async r => { await held; await r.continue() })
  await slow.goto(at)
  await slow.getByRole('button', { name: 'Browse all', exact: true }).dblclick()
  assert.equal(await slow.getByRole('button', { name: 'Close', exact: true }).count(), 0, 'the page was not waiting')
  bring()
  await slow.getByRole('button', { name: 'Close', exact: true }).waitFor()
  await slow.close()
  console.log('ok  a press before the page has loaded waits for it, and counts once')

  // One press, without a model: the preview shows, and the app is the project's first real version.
  const prove = async name => {
    const page = await studioPage()
    const made = page.waitForResponse(r => r.url() === at + '/api/projects')
    // Once there are projects, the page opens on those.
    await page.getByRole('button', { name: 'Examples', exact: true }).click()
    await page.locator('.cards').getByRole('button', { name: card[name].title, exact: true }).click()
    const id = project[name] = await (await made).text()
    await page.locator('.event.version, .event.fail').first().waitFor()
    const p = await get('/api/p/' + id)
    assert.deepEqual(p.events.filter(e => e.kind === 'fail'), [], name)
    assert.ok(p.name === card[name].title && p.versions.length === 2 && p.versions[0].title.startsWith(card[name].title + ': '), JSON.stringify(p.versions))
    await page.frameLocator('.screen iframe').locator('h1').waitFor()
    preview[name] = `${at}/app/${id}`
    await page.close()
  }
  for (const n of names) {
    const picture = await fetch(`${at}/${n}.png`), body = Buffer.from(await picture.arrayBuffer())
    assert.ok(picture.headers.get('content-type') === 'image/png' && body.equals(readFileSync(join(root, 'examples', n, 'picture.png'))), n)
    assert.ok(statSync(join(root, 'examples', n, 'picture.png')).size < 60_000, `${n}: the picture is too large`)
    // What an app declares for an outside service is what someone has to bring a key for.
    assert.equal(card[n].needs !== '', /resets: true|emails: |prices: |services: /.test(file(`${n}/app.blood`)), `${n}: what the card says it needs`)
  }
  for (const pick of ['../starter', 'notes/', 'by-example', 'starter']) {
    const r = await fetch(at + '/api/projects', { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ text: 'No', provider: 'demo', pick }) })
    assert.equal(r.status, 400, pick)
  }
  for (const f of ['by-example.png', 'picture.png', '..%2Fnotes.png']) assert.ok([400, 404].includes((await fetch(`${at}/${f}`)).status), f)
  assert.deepEqual((await get('/api/home')).projects, [])
  console.log('ok  the first page shows a picture of each example and what it needs, and opens nothing else')
  // Two at a time: each one runs the compiler.
  const left = [...names]
  await Promise.all([0, 1].map(async () => { while (left.length) await prove(left.shift()) }))
  console.log(`ok  ${names.length} examples open from the first page and pass their checks, tests and build`)

  const open = async (name, more = {}, before = () => {}) => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 800 }, ...more })).newPage()
    await before(page)
    page.on('pageerror', e => { throw e })
    await page.goto(preview[name])
    return page
  }
  const label = (p, text) => p.getByLabel(text, { exact: true })
  const press = (p, text) => p.getByRole('button', { name: text, exact: true }).click()
  const sees = (p, text) => p.getByText(text).first().waitFor({ timeout: 10000 })

  let p = await open('tip-splitter')
  await label(p, 'Bill, like 84.50').fill('84.50')
  await sees(p, '$50.70')
  console.log('ok  tip-splitter')

  // 11:30 in the evening of December 31 in London is already the next year in Auckland.
  const night = page => page.clock.install({ time: new Date('2026-12-31T23:30:00Z') })
  p = await open('habits', { timezoneId: 'Pacific/Auckland' }, night)
  await sees(p, 'Friday, January 1')
  p = await open('habits', { timezoneId: 'Europe/London' }, night)
  await sees(p, 'Thursday, December 31')
  for (const name of ['Walk', 'Read', 'Stretch']) { await label(p, 'A new habit').fill(name); await press(p, 'Add') }
  await press(p, 'Read')
  const chosen = new Set()
  for (let i = 0; i < 60; i++) { await press(p, 'Pick one for me'); chosen.add(await p.locator('[data-key=choice]').textContent()) }
  assert.deepEqual([...chosen].sort(), ['Stretch', 'Walk'], 'it chose one that is done, or always the same one')
  assert.equal(await p.locator('[aria-pressed=true]').count(), 1)
  await p.clock.runFor('31:00')
  await sees(p, 'Friday, January 1')
  assert.equal(await p.locator('[aria-pressed=true]').count(), 0, 'the list did not start over')
  console.log("ok  habits: the visitor's own date, a random choice, and a new day at midnight")

  // A mistake that shows only on some days, or with some numbers, is found on every day.
  const crash = async (what, code) => {
    const r = await use('change_app', { app: project.habits, summary: what, files: [{ path: 'app/app.blood', content: code }] })
    assert.ok(!r.ok && r.text.includes('the first screen') && r.text.includes('blood trap'), `${what}: ${r.text}`)
  }
  const habits = file('habits/app.blood')
  await crash('a leap day', habits.replace('m.date = now.date.clone(); ', '$&let _ = 28 - now.day; '))
  await crash('the highest number', habits.replace('cmds.now(.Now)\n}', 'cmds.now(.Now)\n    cmds.random(0, 3, .Chosen)\n}').replace('let n = std.num.parse_u64(cmds.reply.body) ?? return\n', '$&            let _ = 2 - n\n'))
  console.log('ok  the build finds a crash on a leap day, and one with the highest number')

  p = await open('notes')
  await press(p, 'Create an account')
  await label(p, 'Email').fill('ana@example.com')
  await label(p, 'New password, 8 characters or more').fill('a long password')
  await press(p, 'Create account')
  await label(p, 'Write a note').fill('Buy bread')
  await press(p, 'Add')
  await sees(p, 'Buy bread')
  await p.route('**/_data/**', r => r.abort())
  await label(p, 'Write a note').fill('Call Ana')
  await press(p, 'Add')
  await sees(p, 'There was no answer.')
  assert.equal(await label(p, 'Write a note').inputValue(), 'Call Ana')
  await p.unroute('**/_data/**')
  await label(p, 'Write a note').fill('')
  await press(p, 'Edit')
  await label(p, 'Note').fill('Buy rye bread')
  await press(p, 'Save')
  await sees(p, 'Buy rye bread')
  await press(p, 'Delete')
  await press(p, 'Delete it?')
  await sees(p, 'Nothing here yet.')
  console.log('ok  notes: sign up, add, edit, delete, and a sentence when the server gives no answer')

  p = await open('contact')
  const [ink, under] = await p.getByRole('link', { name: 'Ask about your yard' }).evaluate(e => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor])
  assert.notEqual(ink, under, 'the words on the first button have the color of the button')
  await p.getByRole('link', { name: 'Contact' }).click()
  await press(p, 'Send')
  await sees(p, 'Tell us your name.')
  await label(p, 'Your name').fill('Sam')
  await label(p, 'Email or phone').fill('sam@example.com')
  await label(p, 'What would you like?').fill('A small pond.')
  await press(p, 'Send')
  await sees(p, 'Thank you.')
  assert.equal(JSON.parse((await use('app_data', { app: project.contact, op: 'rows', table: 'messages' })).text)[0].name, 'Sam')
  console.log('ok  contact: a missing name, a message, and its row')

  p = await open('photos')
  await label(p, 'Email').fill('bo@example.com')
  await label(p, 'Password').fill('a long password')
  await press(p, 'Create account')
  await p.locator('input[type=file]').setInputFiles(join(root, 'docs/images/home.png'))
  await label(p, 'What is in it?').fill('A studio')
  await press(p, 'Post')
  await p.locator('figure img').waitFor()
  assert.ok(await p.locator('figure img').evaluate(i => i.decode().then(() => i.naturalWidth > 0)))
  await press(p, 'Remove')
  await sees(p, 'No photos yet.')
  // A row that the app can't read, as a CSV or another program can bring in, isn't the same as no photos.
  const odd = await use('app_data', { app: project.photos, op: 'insert', table: 'photos', row: { url: '', about: 5 } })
  assert.ok(odd.ok, odd.text)
  await sees(p, "The photos are there, but the app can't read them.")
  assert.equal(await p.getByText('No photos yet.').count(), 0)
  console.log('ok  photos: sign up, upload, post, remove, and a sentence when the list cannot be read')

  // The example goes on as a project like any other: a model changes it, and its data stays.
  model.script.push({ tool: 'write_file', input: { path: 'app/app.blood', content: file('notes/app.blood').replace('"title", "", "Notes"', '"title", "", "My notebook"') } }, { text: 'The title is new.' })
  const asked = await fetch(`${at}/api/p/${project.notes}/ask`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ text: 'Call it My notebook', provider: 'anthropic', model: 'scripted' }) })
  assert.equal(asked.status, 200)
  let changed
  do { await new Promise(r => setTimeout(r, 200)); changed = await get('/api/p/' + project.notes) } while (changed.running)
  assert.deepEqual(changed.versions.map(v => v.title).slice(0, 2), ['Call it My notebook', 'Notes: Accounts, and notes that only their owner sees'], JSON.stringify(changed.events.slice(-4)))
  assert.equal(changed.versions.length, 3)
  p = await open('notes')
  await p.getByRole('heading', { name: 'My notebook' }).waitFor()
  console.log('ok  a model changes an example, and its first version stays in the history')

  const blank = await use('create_app', { name: 'by-example' })
  assert.ok(blank.ok, blank.text)
  const tried = await use('change_app', { app: 'by-example', summary: 'by-example', files: [{ path: 'app/by_example_tests.blood', content: file('by_example_tests.blood') }] })
  assert.ok(tried.ok, tried.text)
  console.log('ok  by-example passes as the tests of a blank app')

  // The person keeps the link, so it has to outlive a restart. No other page may show it in a frame.
  assert.equal(preview.notes, `${at}/app/notes`)
  const before = (await fetch(preview.notes)).url
  studio.kill()
  await new Promise(r => studio.on('exit', r))
  studio = await start()
  const after = await fetch(preview.notes)
  assert.ok(after.ok && after.url !== before)
  assert.equal((await fetch(preview.notes, { headers: { 'sec-fetch-dest': 'iframe' } })).status, 403)
  assert.equal((await fetch(`${at}/app/nothing`)).status, 404)
  console.log('ok  a preview link works after a restart, and not inside another page')

  // These two need Stripe and a secret, which nobody has connected here.
  p = await open('classes')
  await press(p, 'One class, $18')
  await sees(p, 'Stripe')
  p = await open('assistant')
  await p.locator('h1').waitFor()
  console.log('ok  classes says that Stripe is missing, and assistant opens')
} finally {
  await cleanUp(home, [studio], browser, model)
}
