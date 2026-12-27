// A model asks two questions while it works, and the answers reach it. The model is scripted.
//   node tests/question.mjs [FOLDER FOR SCREENSHOTS]
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from './fake_model.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-question-'))
const demo = f => ({ tool: 'write_file', input: { path: 'app/' + f, content: readFileSync(join(root, 'demo', f), 'utf8') } })
const ask = (question, pick, ...options) => ({ tool: 'ask_person', input: { question, pick, options: options.map(([label, about]) => ({ label, about })) } })
const model = await fakeModel([
  { wait: 1500, text: "I'll build this around quick picks between two options at a time. I'm starting with a list that one person fills in, until you answer the questions below.", ...ask('Who adds the options?', 'One person', ['One person', 'Whoever is holding the phone.'], ['Everyone', 'Each friend adds their own.']) },
  ask('What do you mostly argue about?', 'Anything', ['Where to eat', 'Restaurants and takeout.'], ['What to watch', 'Movies and shows.'], ['Anything', 'A blank list that fits every argument.']),
  { wait: 5000, tool: 'read_file', input: { path: 'app/app.blood' } },
  { wait: 2500, tool: 'blood_guide', input: { topic: 'testing' } },
  { wait: 2500, text: "Got it. I have what I need and I'm writing the app now.", ...demo('app_tests.blood') },
  demo('style.css'), demo('app.blood'),
  { text: 'Your app is ready. Add a few options, then pick between two at a time until one wins.' },
])
const port = 5100 + (process.pid % 90)
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, ANTHROPIC_API_KEY: 'made-up', LOVABLOOD_ANTHROPIC_URL: model.url }, stdio: ['ignore', 'ignore', 'inherit'] })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1600, height: 820 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(30000)
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
try {
  await new Promise(r => setTimeout(r, 400))
  await page.goto(`http://localhost:${port}`)
  await press('Models'); await press('Anthropic'); await press('Done')
  await page.locator('[data-key=draft]').fill('An app that settles arguments with friends: we list the options and it finds the winner')
  await press('Build it')
  await page.getByText('Thinking...').waitFor()
  await shot('talk')
  await page.getByRole('heading', { name: 'Who adds the options?' }).waitFor()
  assert.equal(await page.locator('.stage').count(), 0, 'the preview showed before there was anything in it')
  await page.locator('.option', { hasText: 'Everyone' }).click()
  await shot('question')
  await press('Submit')
  await page.getByRole('heading', { name: 'What do you mostly argue about?' }).waitFor()
  await press('Submit')
  await page.locator('.answer', { hasText: 'Anything' }).waitFor()
  await press('Build'); await shot('modes'); await press('Close the menu')
  await page.locator('.vial').waitFor()
  await shot('split')
  await page.frameLocator('.screen iframe').getByText("Can't decide?").waitFor()
  await page.locator('.event.version').waitFor()
  await shot('done')
  const sent = JSON.stringify(model.seen.at(-1).body.messages)
  assert.match(sent, /The person answered \\+"Who adds the options\?\\+": Everyone/)
  assert.equal(sent.split('The person answered').length, 3, 'an answer was told more than once')
  console.log('ok  two questions were asked and answered while the work went on')
  await page.locator('.event.version').click()
  await page.getByText('Asked: Who adds the options?').waitFor()
  await shot('details')
  console.log('ok  the timeline shows the whole turn')
} catch (e) { await page.screenshot({ path: '/tmp/failed-q.png' }); throw e } finally { await browser.close(); server.kill(); model.close(); await new Promise(r => setTimeout(r, 500)); rmSync(home, { recursive: true, force: true, maxRetries: 5 }) }
