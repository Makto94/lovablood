// Uses the studio with the screen reader Orca and prints what Orca says, as text. No voice is heard, and no
// suite needs this. On Ubuntu 24.04 it wants: apt install orca at-spi2-core speech-dispatcher xvfb openbox
// xdotool dbus. It also wants Playwright's Chromium, as the suites do, and dist/lovablood. The model is scripted.
//   node scripts/orca.mjs < STEPS
// A step is a line: `Tab`, `shift+Tab 3`, `type some words`, `Tab until Publish`, `wait for Finished`.
// PYTHON names the Python that has Ubuntu's `gi`, when /usr/bin/python3 is another one.
import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeModel } from '../tests/fake_model.mjs'
import { cleanUp, freePort } from '../tests/suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname, home = mkdtempSync(join(tmpdir(), 'lovablood-orca-'))
const steps = readFileSync(0, 'utf8').split('\n').map(s => s.trim()).filter(Boolean)
const demo = f => ({ tool: 'write_file', input: { path: 'app/' + f, content: readFileSync(join(root, 'demo', f), 'utf8') } })
const question = { question: 'Who adds the options?', pick: 'One person', options: [{ label: 'One person', about: 'Whoever is holding the phone.' }, { label: 'Everyone', about: 'Each friend adds their own.' }] }
// The first request asks something and makes an app. The next one fails.
const model = await fakeModel([{ wait: 1200, tool: 'ask_person', input: question }, { wait: 1200, ...demo('app_tests.blood') }, demo('style.css'), demo('app.blood'), { text: 'Your app is ready.' }, { wait: 800, status: 400, message: 'this key was refused' }])
const later = ms => new Promise(done => setTimeout(done, ms))
const log = join(home, 'orca.log'), run = join(home, 'run'), started = []
mkdirSync(run, { mode: 0o700 })
writeFileSync(log, '')
const env = { PATH: process.env.PATH, LANG: 'C.UTF-8', HOME: home, XDG_RUNTIME_DIR: run }
const start = (name, args, stdio = 'ignore', more = env) => { const p = spawn(name, args, { env: more, stdio }); p.on('error', e => { console.error(`${name}: ${e.message}`); process.exitCode = 1 }); started.push(p); return p }
const firstLine = p => new Promise((done, bad) => { p.stdout.once('data', d => done(String(d).trim())); p.on('error', bad) })
let browser

const spoken = () => [...readFileSync(log, 'utf8').matchAll(/SPEECH OUTPUT: '(.*)' \{'established': False, 'family/g)].map(m => m[1])
let told = 0
/// What Orca said since the last time, once it has been quiet for a moment. The names of the keys are left out.
async function heard(quiet = 700) {
  for (let n = -1, since = Date.now(); Date.now() - since < quiet; await later(80)) { const now = spoken().length; if (now !== n) { n = now; since = Date.now() } }
  const all = spoken(), news = all.slice(told)
  told = all.length
  return news
}
const print = (step, words) => console.log(`${step}: ${words.map(w => `"${w}"`).join(' ') || '(nothing)'}`)

try {
  const port = await freePort(), at = `http://localhost:${port}`
  start(join(root, 'dist/lovablood'), [String(port)], ['ignore', 'ignore', 'inherit'], { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, ANTHROPIC_API_KEY: '', LOVABLOOD_LOCAL_URL: model.url })
  env.DISPLAY = ':' + await firstLine(start('Xvfb', ['-displayfd', '1', '-screen', '0', '1400x950x24', '-nolisten', 'tcp'], ['ignore', 'pipe', 'ignore']))
  env.DBUS_SESSION_BUS_ADDRESS = await firstLine(start('dbus-daemon', ['--session', '--nofork', '--print-address'], ['ignore', 'pipe', 'ignore']))
  start('openbox', [])
  // Orca reads a new page aloud to its end. Without a voice it never gets there, and keeps the arrow keys for reading until then.
  mkdirSync(join(home, '.local/share/orca'), { recursive: true })
  writeFileSync(join(home, '.local/share/orca/orca-customizations.py'), 'import orca.settings\norca.settings.sayAllOnLoad = False\n')
  // Orca writes its log in big pieces. With a line at a time, it can be read while it runs.
  const lines = 'import builtins, runpy, sys; real = open; builtins.open = lambda f, m="r", *a, **k: real(f, m, 1) if m == "w" and not a and not k else real(f, m, *a, **k); sys.argv = sys.argv[1:]; runpy.run_path(sys.argv[0], run_name="__main__")'
  start(process.env.PYTHON ?? '/usr/bin/python3', ['-c', lines, '/usr/bin/orca', '--replace', '--debug-file', log], ['ignore', 'inherit', 'inherit'])
  for (let i = 0; !spoken().length; i++) { if (i > 100) throw new Error('Orca said nothing in 20 seconds'); await later(200) }
  // Not headless, because Orca needs a window. Links to other sites lead nowhere.
  browser = await chromium.launchPersistentContext(join(home, 'browser'), { headless: false, viewport: null, env, args: ['--force-renderer-accessibility', '--window-size=1360,900', '--window-position=0,0', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] })
  const page = browser.pages()[0]
  for (let i = 0; i < 50; i++) { try { await fetch(at + '/api/home'); break } catch { await later(100) } }
  await page.goto(at)
  // Choosing the model is the same for every walk, so it is done here.
  await page.getByRole('button', { name: 'Models', exact: true }).click()
  await page.getByRole('button', { name: 'Local model' }).click()
  await page.getByLabel('Search models and providers').fill('scripted')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  print('open', await heard(1500))
  const press = async (key, quiet) => { execFileSync('xdotool', ['key', '--clearmodifiers', key], { env }); return heard(quiet) }
  for (const step of steps) {
    const [, words] = step.match(/^type (.*)$/) ?? [], [, awaited] = step.match(/^wait for (.*)$/) ?? [], [, key, goal] = step.match(/^(\S+) until (.*)$/) ?? []
    if (words) { execFileSync('xdotool', ['type', '--delay', '40', words], { env }); print(step, await heard()); continue }
    if (awaited) {
      const got = []
      for (const end = Date.now() + 120000; !got.join(' ').includes(awaited);) { if (Date.now() > end) throw new Error('Orca never said ' + awaited); got.push(...await heard(300)) }
      print(step, got)
      continue
    }
    const [name, times] = goal ? [key, 90] : step.split(' ')
    for (let i = 0; i < Number(times ?? 1); i++) {
      const got = await press(name, goal ? 450 : 700)
      print(name, got)
      if (goal && got.join(' ').includes(goal)) break
      if (goal && i === 89) throw new Error('Orca never said ' + goal)
    }
  }
} finally { await cleanUp(home, started, browser, model) }
