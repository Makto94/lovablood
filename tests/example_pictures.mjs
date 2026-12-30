// Makes the pictures of the examples that the first page shows, examples/*/picture.png, from the apps
// themselves. Not a test: run it after a change to how an example looks, look at the pictures and commit them.
//   scripts/build.sh && node tests/example_pictures.mjs
// In the Lab: never, because it makes pictures and tests nothing
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-example-pictures-'))
const port = await freePort(), at = `http://localhost:${port}`
const env = { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config') }
const studio = spawn(join(root, 'dist/lovablood'), [String(port)], { env, stdio: 'ignore' })
const post = (path, body) => fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
const fill = (p, name, text) => p.getByLabel(name, { exact: true }).fill(text)
const press = (p, name) => p.getByRole('button', { name, exact: true }).click()
const enter = async (p, email) => { await fill(p, 'Email', email); await fill(p, 'Password', 'a long password'); await press(p, 'Create account') }

// A drawing, so that no photo of anybody is in the repository.
const beach = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><path fill="#f7c59f" d="M0 0h800v290H0z"/><circle cx="560" cy="210" r="70" fill="#fff1d6"/><path fill="#7a8fa6" d="M0 290 150 130l110 100 90-70 190 130z"/><path fill="#2f6f8f" d="M0 290h800v120H0z"/><path fill="#e8d3a8" d="M0 410q400-60 800 0v90H0z"/></svg>'

/// What to do in each app before its picture is taken.
const scenes = {
  'tip-splitter': async p => { await fill(p, 'Bill, like 84.50', '84.50'); await p.getByText('$50.70').waitFor() },
  habits: async p => {
    for (const habit of ['Walk', 'Read', 'Stretch']) { await fill(p, 'A new habit', habit); await press(p, 'Add') }
    await press(p, 'Read')
  },
  notes: async p => {
    await press(p, 'Create an account')
    await fill(p, 'Email', 'ana@example.com')
    await fill(p, 'New password, 8 characters or more', 'a long password')
    await press(p, 'Create account')
    for (const note of ['Water the tomatoes', 'Call the dentist', 'Buy rye bread']) {
      await fill(p, 'Write a note', note)
      await press(p, 'Add')
      await p.locator('.list').getByText(note).waitFor()
    }
  },
  contact: async p => {
    await p.getByRole('link', { name: 'Contact' }).click()
    await fill(p, 'Your name', 'Sam')
    await fill(p, 'Email or phone', 'sam@example.com')
  },
  photos: async p => {
    await enter(p, 'bo@example.com')
    const other = await p.context().newPage()
    await other.setViewportSize({ width: 800, height: 500 })
    await other.setContent(`<style>body{margin:0}svg{display:block}</style>${beach}`)
    await p.locator('input[type=file]').setInputFiles({ name: 'beach.png', mimeType: 'image/png', buffer: await other.screenshot() })
    await fill(p, 'What is in it?', 'The last evening')
    await press(p, 'Post')
    await p.locator('figure img').evaluate(i => i.decode())
  },
  classes: async p => { await enter(p, 'kim@example.com'); await p.getByText('Membership, $90 a month').waitFor() },
  motion: async p => { await press(p, 'Quiet hours'); await press(p, 'Week'); await p.clock.runFor(2000) },
  // Without a key there is no answer, so the picture shows none.
  assistant: async (p, id) => {
    const made = await (await post(`/api/p/${id}/data/preview`, { op: 'add-user', email: 'ana@example.com' })).json()
    await fill(p, 'Email', 'ana@example.com')
    await fill(p, 'Password', made.password)
    await press(p, 'Sign in')
    await fill(p, 'Paste a letter that is hard to read', 'Pursuant to section 4 of the tenancy agreement, the undersigned hereby gives notice that the annual inspection of the premises will take place on March 3.')
  },
}

let browser
try {
  for (let i = 0; i < 50 && !(await fetch(at).catch(() => 0)); i++) await new Promise(r => setTimeout(r, 100))
  browser = await chromium.launch()
  for (const [name, scene] of Object.entries(scenes)) {
    const id = await (await post('/api/projects', { text: name, provider: 'demo', pick: name })).text()
    let app
    do { await new Promise(r => setTimeout(r, 200)); app = await (await fetch(`${at}/api/p/${id}`)).json() } while (app.running)
    assert.equal(app.versions.length, 2, JSON.stringify(app.events.slice(-2)))
    // Narrow, because the picture is shown small.
    const p = await (await browser.newContext({ viewport: { width: 720, height: 450 }, deviceScaleFactor: 1.25 })).newPage()
    // One day for every picture, so that making them again changes nothing.
    await p.clock.install({ time: new Date('2026-12-28T09:00:00Z') })
    await p.goto(`${at}/app/${id}`)
    await p.locator('h1').waitFor()
    await scene(p, id)
    await p.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0) })
    const path = join(root, 'examples', name, 'picture.png')
    await p.screenshot({ path })
    console.log(`${name}: ${Math.round(statSync(path).size / 1024)} KB`)
  }
} finally {
  await cleanUp(home, [studio], browser)
}
