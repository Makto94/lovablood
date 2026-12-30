// The search inside files in the Code view: what reaches git, what is left out, the limit, answers
// that come late, a result that opens its line, unsaved text, and all of it with the keyboard alone.
//   node tests/search.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/search, studio/search
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-search-'))
// Settings of the person's own git that would change its answer.
writeFileSync(join(home, '.gitconfig'), '[grep]\n column = true\n patternType = perl\n fullName = true\n[color]\n ui = always\n[submodule]\n recurse = true\n')
const port = await freePort()
const at = `http://localhost:${port}`
const server = spawn(join(root, 'dist/lovablood'), [String(port)], { env: { ...process.env, HOME: home, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: home, ANTHROPIC_API_KEY: '' }, stdio: ['ignore', 'ignore', 'inherit'] })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
page.setDefaultTimeout(20000)
const errors = []
page.on('pageerror', e => errors.push(String(e)))
const shot = async name => shots && page.screenshot({ path: join(shots, name + '.png') })
const press = name => page.getByRole('button', { name, exact: true }).click()
const post = (path, body, headers = { 'x-lovablood': '1' }) => fetch(at + path, { method: 'POST', headers, body })
try {
  for (let i = 0; i < 50; i++) { try { await fetch(at + '/api/home'); break } catch { await new Promise(r => setTimeout(r, 100)) } }
  const id = await (await post('/api/projects', JSON.stringify({ text: 'Duel', provider: 'demo' }))).text()
  let p
  for (let i = 0; i < 400; i++) { p = await (await fetch(`${at}/api/p/${id}`)).json(); if (!p.running) break; await new Promise(r => setTimeout(r, 150)) }
  assert.ok(p.preview, JSON.stringify(p.events))
  const dir = join(home, 'projects', id)
  const search = async text => { const r = await post(`/api/p/${id}/search`, text); return r.status === 200 ? r.json() : { refused: r.status, why: await r.text() } }
  const places = async text => (await search(text)).hits.map(h => `${h.path}:${h.line}`)

  const source = readFileSync(join(dir, 'app/app.blood'), 'utf8').split('\n')
  const line = source.findIndex(l => l.includes("Can't decide?")) + 1
  assert.ok(line > 40, 'the text is too near the top to show that the file opens at its line')
  const found = (await search("can't DECIDE?")).hits.find(h => h.path === 'app/app.blood' && h.line === line)
  assert.equal(found.text, source[line - 1].trim())
  assert.equal((await post(`/api/p/${id}/search`, 'let', {})).status, 403, 'another site could search')

  // Whatever is typed is only ever text.
  writeFileSync(join(dir, 'app/odd.md'), 'one a.*b\ntwo axxb\nthree --open-files-in-pager=touch pwned\nfour $(touch pwned) `touch pwned` "; touch pwned; \'\nfive -e\nsix  two  spaces\nseven \\d+ [x\neight caf\u00e9\n')
  for (const [text, want] of [['a.*b', 1], ['--open-files-in-pager=touch pwned', 3], ['$(touch pwned) `touch pwned` "; touch pwned; \'', 4], [' -e', 5], ['  two  ', 6], ['\\d+ [x', 7], ['caf\u00e9', 8]])
    assert.deepEqual((await places(text)).filter(x => x.startsWith('app/odd')), [`app/odd.md:${want}`], text)
  for (const text of ['--open-files-in-pager=touch pwned2', '-O', '-f/etc/passwd', '--no-index', ':/', '--'])
    assert.ok((await search(text)).hits.every(h => !h.path.startsWith('/')), text)
  for (const text of ['', ' x ', 'let\nfn', 'a\0b', 'x'.repeat(201)]) assert.equal((await search(text)).refused, 409, JSON.stringify(text))
  assert.ok(!existsSync(join(dir, 'pwned')) && !existsSync(join(dir, 'pwned2')), 'the typed text ran as a command')
  console.log('ok  what is typed reaches git as one fixed text')

  mkdirSync(join(dir, 'app/pictures'), { recursive: true })
  mkdirSync(join(dir, 'dist'), { recursive: true })
  const needle = 'Zebracrossing'
  writeFileSync(join(dir, 'app/pictures/a.png'), Buffer.concat([Buffer.from([0x89, 80, 78, 71, 0, 0]), Buffer.from(needle)]))
  for (const f of ['app/drawing.SVG', 'dist/out.txt', '.lovablood/note.txt', 'package.lock']) writeFileSync(join(dir, f), (f === 'package.lock' ? readFileSync(join(dir, f), 'utf8') : '') + needle + '\n')
  assert.deepEqual(await places(needle), [])
  writeFileSync(join(dir, 'app/long.md'), `${'\u00e9 '.repeat(5000)}${needle}${' z'.repeat(5000)}\n`)
  writeFileSync(join(dir, 'app/old.md'), Buffer.from(`caf\xe9 ${needle}\n`, 'latin1'))
  const cut = (await search(needle.toLowerCase())).hits
  assert.deepEqual(cut.map(h => h.path), ['app/long.md', 'app/old.md'])
  assert.ok(cut[0].text.length < 130 && cut[0].text.includes(needle) && cut[0].text.startsWith('...') && cut[0].text.endsWith('...'), cut[0].text)
  writeFileSync(join(dir, 'app/many.md'), 'Quagga\n'.repeat(100))
  let many = await search('quagga')
  assert.deepEqual([many.hits.length, many.more], [100, false])
  writeFileSync(join(dir, 'app/many.md'), 'Quagga\n'.repeat(101))
  many = await search('quagga')
  assert.deepEqual([many.hits.length, many.more], [100, true])
  const order = (await places('app')).map(x => x.startsWith('app/')), other = order.indexOf(false)
  assert.ok(order[0] && other > 0 && !order.slice(other).includes(true), 'files outside the app come first')
  console.log('ok  pictures and generated files are left out, long lines are cut, and there is a limit')

  // In the browser, with the keyboard alone from the field on.
  await page.goto(at)
  await page.evaluate(id => localStorage.setItem('vein:place', id), id)
  await page.reload()
  await press('Code')
  const field = page.getByLabel('Search files'), text = page.locator('.source'), note = page.locator('[data-key=found-note]')
  const inView = () => page.evaluate(() => {
    const b = document.querySelector('.found i')?.getBoundingClientRect(), s = document.querySelector('.sheet').getBoundingClientRect(), n = document.querySelector('.numbers')
    const row = n.getBoundingClientRect()
    return { seen: !!b && b.top >= s.top && b.bottom <= s.bottom, row: b && Math.round((b.top - row.top) / (row.height / n.textContent.trimEnd().split('\n').length)) + 1, page: scrollY, left: document.querySelector('.sheet').scrollLeft }
  })
  const opensAt = async (path, n) => {
    await page.locator('[data-key=path]', { hasText: path }).waitFor()
    await page.waitForFunction(() => document.activeElement?.id === 'found-line')
    const v = await inView()
    assert.deepEqual([v.seen, v.row, v.page, v.left], [true, n, 0, 0], `${path}:${n} ${JSON.stringify(v)}`)
  }
  await field.focus()
  await page.keyboard.type("can't dec")
  const hit = page.getByRole('button', { name: `app/app.blood:${line}` })
  await hit.waitFor()
  assert.match(await hit.innerText(), /Can't decide\?/)
  await shot('search')
  for (let i = 0; i < 20 && !(await hit.evaluate(b => b === document.activeElement)); i++) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await opensAt('app/app.blood', line)
  await shot('search-opened')
  await page.emulateMedia({ colorScheme: 'dark' }); await shot('search-opened-dark'); await page.emulateMedia({ colorScheme: 'light' })
  // The arrows scroll from there.
  const top = () => page.locator('.sheet').evaluate(s => s.scrollTop)
  const before = await top()
  await page.keyboard.press('ArrowUp')
  await page.waitForFunction(t => document.querySelector('.sheet').scrollTop < t, before)
  // From the line, Tab goes on into the text.
  await page.keyboard.press('Tab')
  assert.ok(await text.evaluate(t => t === document.activeElement), 'Tab does not lead into the text')
  console.log('ok  a result opens its file at the line, with the keyboard alone')

  // Unsaved text in the open file stays while results open other files.
  const mine = '// not saved yet\n' + await text.inputValue()
  await text.fill(mine)
  assert.equal(await page.locator('.found').count(), 0, 'the band stayed while the text moved')
  await field.fill('two axxb')
  await page.getByRole('button', { name: 'app/odd.md:2' }).click()
  await opensAt('app/odd.md', 2)
  assert.match(await text.inputValue(), /^one a/)
  await field.fill("can't dec")
  await hit.click()
  await opensAt('app/app.blood', line + 1)
  // The results count the lines of the saved file, and one was added above.
  assert.equal(await text.inputValue(), mine, 'the unsaved text is gone')
  await page.getByRole('button', { name: 'Save', exact: true }).waitFor()
  // The same result once more, after scrolling away.
  await page.locator('.sheet').evaluate(s => s.scrollTo(300, 0))
  await hit.click()
  await page.waitForFunction(() => document.querySelector('.sheet')?.scrollTop > 0)
  await opensAt('app/app.blood', line + 1)
  console.log('ok  unsaved text is still there after a result opened another file')

  // The answer for the first text comes after the one for the second.
  let release
  const held = new Promise(r => { release = r })
  await page.route('**/search', async route => { if (route.request().postData() === 'quagga') await held; await route.continue() })
  const slow = page.waitForRequest(r => r.url().endsWith('/search') && r.postData() === 'quagga')
  await field.fill('quagga')
  await slow
  assert.equal(await note.innerText(), 'Searching inside the files.')
  await field.fill('two axxb')
  await note.getByText('1 line has this text.').waitFor()
  const late = page.waitForResponse(r => r.request().postData() === 'quagga')
  release(); await (await late).finished()
  await page.evaluate(() => new Promise(r => setTimeout(r, 100)))
  assert.deepEqual(await page.locator('.hit [data-key=at]').allInnerTexts(), ['app/odd.md:2'])
  await page.unroute('**/search')
  console.log('ok  an answer that comes late is dropped')

  await field.fill('quagga')
  await note.getByText('These are the first 100 lines with this text.').waitFor()
  assert.equal(await page.locator('.hit').count(), 100)
  await field.fill('no such text anywhere')
  await note.getByText('No line in the files has this text.').waitFor()
  await field.fill('app')
  await page.locator('.hit').first().waitFor()
  // Names are still found, before the text.
  assert.ok(await page.locator('[data-key="file-app/app.blood"]').isVisible())
  await shot('search-names')

  await page.setViewportSize({ width: 390, height: 780 })
  await field.fill('zebracrossing')
  await page.getByRole('button', { name: 'app/old.md:1' }).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.files').scrollWidth <= document.querySelector('.files').clientWidth), 'a result is wider than a phone')
  await shot('search-phone')
  await field.fill("can't dec")
  await hit.click()
  await opensAt('app/app.blood', line + 1)
  await shot('search-phone-opened')
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('search-phone-dark')
  await field.fill('')
  assert.equal(await page.locator('.hit').count(), 0)
  assert.deepEqual(errors, [])
  console.log('ok  the limit is said, names are found too, and it fits a phone')
} catch (error) { await page.screenshot({ path: '/tmp/search-failed.png' }).catch(() => {}); throw error } finally { await cleanUp(home, [server], browser) }
