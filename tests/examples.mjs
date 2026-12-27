// Every app in examples/ through the same checks, tests and build as any app, with `lovablood use`,
// and then used in a browser. by_example_tests.blood runs as the tests of one of them.
//   node tests/examples.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-examples-'))
const port = await freePort(), at = `http://localhost:${port}`
const env = { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_PORT: String(port) }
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
  const preview = {}
  const prove = async name => {
    const made = await use('create_app', { name })
    assert.ok(made.ok, made.text)
    const files = [['app/app.blood', `${name}/app.blood`], ['app/app_tests.blood', `${name}/app_tests.blood`], ['app/style.css', 'style.css']]
    if (name === names[0]) files.push(['app/by_example_tests.blood', 'by_example_tests.blood'])
    const r = await use('change_app', { app: made.text.match(/"([^"]+)"/)[1], summary: name, files: files.map(([path, f]) => ({ path, content: file(f) })) })
    assert.ok(r.ok, `${name}: ${r.text}`)
    preview[name] = r.text.match(/Preview: (\S+)/)[1]
  }
  // Two at a time: each one runs the compiler.
  const left = [...names]
  await Promise.all([0, 1].map(async () => { while (left.length) await prove(left.shift()) }))
  console.log(`ok  ${names.length} examples pass their checks, tests and build`)

  browser = await chromium.launch()
  const open = async name => {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage()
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

  p = await open('notes')
  await press(p, 'Create an account')
  await label(p, 'Email').fill('ana@example.com')
  await label(p, 'New password, 8 characters or more').fill('a long password')
  await press(p, 'Create account')
  await label(p, 'Write a note').fill('Buy bread')
  await press(p, 'Add')
  await sees(p, 'Buy bread')
  await press(p, 'Edit')
  await label(p, 'Note').fill('Buy rye bread')
  await press(p, 'Save')
  await sees(p, 'Buy rye bread')
  await press(p, 'Delete')
  await press(p, 'Delete it?')
  await sees(p, 'Nothing here yet.')
  console.log('ok  notes: sign up, add, edit, delete')

  p = await open('contact')
  await p.getByRole('link', { name: 'Contact' }).click()
  await press(p, 'Send')
  await sees(p, 'Tell us your name.')
  await label(p, 'Your name').fill('Sam')
  await label(p, 'Email or phone').fill('sam@example.com')
  await label(p, 'What would you like?').fill('A small pond.')
  await press(p, 'Send')
  await sees(p, 'Thank you.')
  assert.equal(JSON.parse((await use('app_data', { app: 'contact', op: 'rows', table: 'messages' })).text)[0].name, 'Sam')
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
  console.log('ok  photos: sign up, upload, post, remove')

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
  await cleanUp(home, [studio], browser)
}
