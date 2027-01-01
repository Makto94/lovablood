// Uses a finished app as a person would, and says whether it does what the request asked for. Used by
// scripts/measure.mjs. The checks are written from the words of each request, before any app was seen. The model
// never gets them, and they know nothing of its code: a control is found by what it is and how it is named.
//
// There are three results, and the difference between the last two matters:
//   works        every step that the check takes came out right
//   doesn't      the controls were there and were used, and what came of it is wrong
//   unjudged     a control wasn't found, or something else kept the check from knowing. A person has to look
import { createServer } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'

class Wrong extends Error {}
class Unsure extends Error {}
const wrong = why => { throw new Wrong(why) }
const unsure = why => { throw new Unsure(why) }

// What a page has for pressing and typing, with the name that a person or a screen reader gets for each.
function survey(all) {
  const text = n => (n?.innerText ?? n?.textContent ?? '').replace(/\s+/g, ' ').trim()
  return all.map((n, i) => {
    const box = n.getBoundingClientRect(), tag = n.localName, type = tag === 'input' ? n.type : tag
    // A styled radio button or file field is often hidden below its label.
    const label = n.labels?.[0], seen = b => b && b.width > 1 && b.height > 1
    const visible = (n.checkVisibility?.({ visibilityProperty: true }) ?? true) && (seen(box) || seen(label?.getBoundingClientRect()))
    const by = n.getAttribute('aria-labelledby')?.split(/\s+/).map(id => text(document.getElementById(id))).join(' ')
    const own = /^(input|select|textarea)$/.test(tag)
    const name = n.getAttribute('aria-label') || by || (own ? [...n.labels ?? []].map(text).join(' ') || n.placeholder || n.title || '' : text(n) || n.title || n.querySelector('img')?.alt || '')
    const set = n.parentElement?.closest('fieldset,[role=group],[role=radiogroup]')
    const group = set ? set.getAttribute('aria-label') || text(document.getElementById(set.getAttribute('aria-labelledby'))) || text(set.querySelector(':scope > legend')) : ''
    const role = n.getAttribute('role') ?? ''
    return {
      i, tag, type, role, name: name.replace(/\s+/g, ' ').trim(), group, visible, off: !!n.disabled, value: own ? n.value : '',
      href: n.getAttribute('href'), on: n.checked === true || n.getAttribute('aria-pressed') === 'true' || n.getAttribute('aria-checked') === 'true' || n.getAttribute('aria-selected') === 'true',
      options: tag === 'select' ? [...n.options].map(o => ({ value: o.value, text: o.text.trim() })) : [],
      fills: (tag === 'textarea' || tag === 'input' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'hidden', 'image', 'color'].includes(type)),
      presses: tag === 'button' || tag === 'a' || tag === 'summary' || ['button', 'submit', 'checkbox', 'radio'].includes(type) || ['button', 'link', 'radio', 'checkbox', 'switch', 'tab', 'option', 'menuitem', 'menuitemradio'].includes(role),
      ticks: type === 'checkbox' || ['checkbox', 'switch'].includes(role) || n.hasAttribute('aria-pressed'),
    }
  })
}
const CONTROLS = 'input, textarea, select, button, a[href], summary, [role=button], [role=link], [role=radio], [role=checkbox], [role=switch], [role=tab], [role=option], [role=menuitem], [role=menuitemradio]'
const WAIT = 6000

/// One browser page in the hands of one person.
class Hand {
  constructor(page, at) { this.page = page; this.at = at }

  async open(path = '/') {
    await this.page.goto(this.at + path)
    await this.page.waitForFunction(() => document.querySelector('#app *') && (document.querySelector('#app')?.innerText.trim() || document.querySelector('#app input')), null, { timeout: 15000 })
      .catch(() => unsure('The page stayed empty.'))
    await this.calm()
    return this
  }
  /// The same browser once more, in a new tab.
  async another() { return new Hand(await this.page.context().newPage(), this.at).open() }
  /// Waits until the page has stopped changing for a moment.
  async calm() {
    let last
    for (let i = 0; i < 20; i++) {
      const now = await this.page.evaluate(() => document.querySelector('#app')?.innerHTML.length + location.pathname)
      if (await this.page.evaluate(() => document.body.dataset.crashed === 'true')) wrong('The app crashed while it was used.')
      if (now === last) return
      last = now
      await sleep(120)
    }
  }
  async text() { return this.page.evaluate(() => document.body.innerText) }
  async controls() { return (await this.page.locator(CONTROLS).evaluateAll(survey)).filter(c => c.visible) }
  nth(c) { return this.page.locator(CONTROLS).nth(c.i) }

  /// The field that `re` names, by its own name before the name of its group. Nothing when there is none.
  async field(re, not = /$^/) {
    const all = (await this.controls()).filter(c => c.fills && !c.off && !not.test(c.name))
    return all.find(c => re.test(c.name)) ?? all.find(c => re.test(c.group))
  }
  async needField(re, what, not) { return await this.field(re, not) ?? unsure(`No field for ${what} was found.`) }
  async fill(c, text) { await this.nth(c).fill(text, { timeout: WAIT }); await this.calm() }

  async button(re, not = /$^/) {
    const all = (await this.controls()).filter(c => c.presses && !c.off && re.test(c.name) && !not.test(c.name))
    // A whole name says more than a part of one: "Add" before "Add a tip".
    return all.find(c => re.exec(c.name)[0].length === c.name.length) ?? all.find(c => c.tag !== 'a') ?? all[0]
  }
  /// The press is long enough for a button that has to be held.
  async press(c, long = false) {
    const it = this.nth(c)
    // What is hidden below its label is pressed through the label.
    if (['checkbox', 'radio'].includes(c.type)) await it.evaluate(n => { const b = n.getBoundingClientRect(); (b.width > 1 && getComputedStyle(n).opacity !== '0' || !n.labels?.[0] ? n : n.labels[0]).click() })
    else await it.click({ timeout: WAIT, delay: long ? 1200 : 0 })
    await this.calm()
  }
  async needPress(re, what, not) { await this.press(await this.button(re, not) ?? unsure(`No button for ${what} was found.`)) }

  /// Chooses what `re` names, in a list, among radio buttons or among ordinary ones. False when it isn't offered.
  async choose(re, group = null) {
    const all = (await this.controls()).filter(c => !c.off)
    const fits = c => !group || group.test(c.group) || group.test(c.name)
    for (const c of all) {
      const o = c.tag === 'select' && (fits(c) || !all.some(x => x.tag === 'select' && fits(x))) && c.options.find(o => re.test(o.text))
      if (o) { await this.nth(c).selectOption(o.value); await this.calm(); return true }
    }
    const offered = all.filter(c => c.presses && c.tag !== 'a' && re.test(c.name))
    const c = offered.find(c => c.type === 'radio' || c.role === 'radio') ?? offered.find(fits) ?? offered[0]
    if (!c) return false
    if (!(c.on && (c.ticks || c.type === 'radio'))) await this.press(c)
    return true
  }
  /// Sets a number: typed, chosen from a list, or counted up and down with two buttons.
  async setNumber(re, n, what, not) {
    const f = await this.field(re, not)
    if (f) { await this.fill(f, String(n)); return }
    if (await this.choose(new RegExp(`^${n}\\b`), re)) return
    const shown = async () => Number((await this.text()).match(/(?:^|\D)(\d{1,3})\s*(?:people|persons?|guests?|ways|friends)\b/i)?.[1] ?? (await this.text()).match(/(?:people|persons|guests)\D{0,12}(\d{1,3})\b/i)?.[1] ?? NaN)
    for (let i = 0; i < 40; i++) {
      const now = await shown()
      if (now === n) return
      if (Number.isNaN(now)) break
      const step = await this.button(now < n ? /\bmore\b|\badd\b|\bplus\b|^\+$|increase|another/i : /\bfewer\b|\bless\b|\bminus\b|^[-−–]$|decrease|remove/i)
      if (!step) break
      await this.press(step)
      if (await shown() === now) break
    }
    unsure(`No way to set ${what} to ${n} was found.`)
  }
  /// Waits for the page to fit, and says whether it did.
  async until(test, ms = WAIT) {
    for (const end = Date.now() + ms; ;) {
      if (await test(await this.text())) return true
      if (Date.now() > end) return false
      await sleep(150)
    }
  }
  sees(words, ms) { return this.until(t => holds(t, words), ms) }

  /// Asks the app's own server directly, as someone could who goes around the page.
  async ask(op, body) {
    return this.page.evaluate(async ([op, body]) => {
      const r = await fetch('/_data/' + op, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify(body) })
      return { ok: r.ok, status: r.status, text: await r.text() }
    }, [op, body])
  }

  /// Fills in a form for a new account and sends it. The same form often has a switch between signing in and up.
  async join(email, password) { await this.enter(email, password, /sign ?up|create|register|join/i, 'sign up') }
  async signIn(email, password) { await this.enter(email, password, /sign ?in|log ?in|^enter$|^continue$|^go$/i, 'sign in') }
  async enter(email, password, go, what) {
    const secret = async () => (await this.controls()).filter(c => c.type === 'password')
    for (const way of [go, /sign ?in|log ?in|account|admin|host|owner|start/i, go]) {
      if ((await secret()).length) break
      const c = await this.button(way)
      if (c) await this.press(c)
    }
    for (let i = 0; i < 3; i++) {
      if (!(await secret()).length) unsure(`No form to ${what} was found.`)
      await this.fill(await this.needField(/e-?mail/i, 'the email address'), email)
      for (const c of await secret()) await this.fill(c, password)
      const c = await this.button(go, /out\b|google|forgot/i)
      if (!c) { if (what === 'sign up') unsure('No button to sign up was found.'); await this.page.keyboard.press('Enter') } else await this.press(c)
      if (await this.until(async () => !(await secret()).length, 2500)) return
    }
    unsure(`It wasn't possible to ${what}. The page says: ${short(await this.text())}`)
  }

  /// The button that belongs to the row which shows `words`: in the smallest part of the page that has both.
  async buttonBeside(words, re) {
    const at = await this.page.locator(CONTROLS).evaluateAll((all, [words, source]) => {
      const re = new RegExp(source, 'i'), low = words.toLowerCase()
      const name = n => (n.getAttribute('aria-label') || n.innerText || n.title || '').trim()
      let best = -1, size = Infinity
      all.forEach((n, i) => {
        if (!re.test(name(n)) || n.disabled || !n.getBoundingClientRect().width) return
        if (name(n).toLowerCase().includes(low)) { best = i; size = 0; return }
        for (let p = n.parentElement; p; p = p.parentElement) {
          if (!p.innerText?.toLowerCase().includes(low)) continue
          if (p.innerText.length < size) { best = i; size = p.innerText.length }
          break
        }
      })
      return best
    }, [words, re.source])
    return at < 0 ? null : { i: at, type: 'button' }
  }
}

const holds = (text, words) => text.toLowerCase().replace(/\s+/g, ' ').includes(words.toLowerCase())
const short = s => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > 160 ? t.slice(0, 160) + '...' : t }
/// Every amount on the page, in cents, with a point or a comma before the cents.
const amounts = text => [...text.matchAll(/\d[\d.,'\u00a0\u202f ]*[.,]\d{2}(?!\d)/g)].map(m => Number(m[0].replace(/\D/g, '')))
const money = c => (c / 100).toFixed(2)
/// The numbers that stand next to one of `words`.
const numbersBeside = (text, words) => [...text.matchAll(new RegExp(`(\\d+)[^\\S\\n]*(?:${words})|(?:${words})[\\s:=]{1,4}(\\d+)`, 'gi'))].map(m => Number(m[1] ?? m[2]))

// The requests

async function tipCalculator(w) {
  const p = await w.visitor()
  const set = async (bill, tip, people) => {
    await p.fill(await p.needField(/bill|check|amount|total|cost|price/i, 'the bill', /tip|people|person|guest/i), money(bill))
    if (!await p.choose(new RegExp(`^${tip}\\s*(%|percent|$)`, 'i'), /tip|percent|%/i)) unsure(`No choice of ${tip} percent was found.`)
    await p.setNumber(/people|persons?\b|guests|split|share|diners|party|how many/i, people, 'the number of people', /bill|tip/i)
    if (!(await p.controls()).some(c => c.fills && amounts(c.value).includes(bill) || c.fills && Number(c.value.replace(/[^\d.]/g, '')) * 100 === bill)) unsure('The bill did not stay in its field.')
    const go = await p.button(/^(calculate|work it out|split( it)?|show( me)?|go|update)\b/i)
    if (go) await p.press(go)
  }
  for (const [bill, tip, people, share] of [[8400, 15, 3, 1260], [5740, 20, 4, 1148]]) {
    await set(bill, tip, people)
    const all = bill + share, each = all / people, want = { 'the tip': share, 'the total': all, 'what each person pays': each }
    const missing = async () => { const has = amounts(await p.text()); return Object.entries(want).filter(([, c]) => !has.includes(c)) }
    if (!await p.until(async () => !(await missing()).length)) {
      const has = amounts(await p.text())
      if (!has.length) unsure('The page shows no amounts.')
      const [what, c] = (await missing())[0]
      wrong(`For a bill of ${money(bill)}, ${tip} percent and ${people} people, ${what} should be ${money(c)}. The page shows ${has.map(money).join(', ')}.`)
    }
  }
  w.did('two bills with the tip, the total and each share to the cent')
  await set(1000, 10, 3)
  if (!await p.until(async () => amounts(await p.text()).includes(1100))) wrong('For a bill of 10.00 and 10 percent the total should be 11.00.')
  const has = amounts(await p.text())
  if (!has.includes(367)) (has.includes(366) ? unsure : wrong)(`11.00 shared by 3 should be 3.67 for each. The page shows ${has.map(money).join(', ')}.`)
  w.did('a bill that does not divide evenly')
}

async function tipMore(w) {
  const p = await w.visitor()
  await p.fill(await p.needField(/bill|check|amount|total|cost|price/i, 'the bill', /tip|people|person|guest/i), '84.00')
  if (!await p.choose(/^25\s*(%|percent|$)/i, /tip|percent|%/i)) wrong('There is no tip of 25 percent to choose.')
  if (!await p.until(t => amounts(t).includes(2100) && amounts(t).includes(10500))) wrong(`For a bill of 84.00 and 25 percent the tip should be 21.00 and the total 105.00. The page shows ${amounts(await p.text()).map(money).join(', ')}.`)
  w.did('a tip of 25 percent')
  await tipCalculator(w)
}

async function notice(w) {
  const p = await w.visitor(), read = t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ')
  // The words are only in the picture. A picture that is merely shown has none that can be read here.
  if (!await p.until(t => read(t).includes('kitchen closes at 21 45') && read(t).includes('cash only on sundays'))) {
    if ((await p.page.locator('img').count()) > 0) unsure('The words of the notice are not there as text. The app may show the picture itself.')
    wrong('The words of the notice in the picture are not on the page.')
  }
  w.did('the words that are only in the picture')
  await tipMore(w)
}

async function focusTimer(w) {
  const p = await w.visitor({ clock: true })
  const times = async () => [...(await p.text()).matchAll(/(?<![\d:])(\d{1,2})\s*:\s*(\d{2})(?![\d:])/g)].map(m => m[1] * 60 + +m[2])
  const near = (all, want, by = 3) => all.some(t => Math.abs(t - want) <= by)
  const run = async s => { for (; s > 0; s -= 60) await p.page.clock.runFor(Math.min(s, 60) * 1000); await p.calm() }
  const START = /^\W*(start|begin|go|play|resume|continue)\b/i, PAUSE = /^\W*(pause|stop|hold)\b/i, RESET = /\breset\b|start over|restart/i
  if (!(await times()).includes(1500)) unsure('The page shows no 25:00.')
  const rounds = async () => numbersBeside((await p.text()).replace(/\d{1,2}\s*:\s*\d{2}/g, ' '), 'rounds?(?: finished| done| completed)?|(?:work )?sessions?(?: finished| done| completed)?|pomodoros?|finished|completed')
  const before = await rounds()
  await p.needPress(START, 'starting')
  await run(60)
  if (!near(await times(), 1440)) wrong(`One minute after the start it should show about 24:00. It shows ${(await times()).map(clock).join(', ')}.`)
  await p.needPress(PAUSE, 'pausing')
  const held = await times()
  await run(40)
  if (!near(await times(), 1440, 5)) wrong(`It went on while it was paused, from ${held.map(clock).join(', ')} to ${(await times()).map(clock).join(', ')}.`)
  await p.needPress(START, 'going on')
  await run(60)
  if (!near(await times(), 1380, 6)) wrong(`After the pause it should go on from where it was. It shows ${(await times()).map(clock).join(', ')}.`)
  await p.needPress(RESET, 'resetting')
  if (!near(await times(), 1500)) wrong(`After a reset it should show 25:00. It shows ${(await times()).map(clock).join(', ')}.`)
  w.did('starting, pausing, going on and resetting')
  const go = await p.button(START)
  if (go) await p.press(go)
  await run(1504)
  // Some begin the break by themselves, and some wait for a press.
  if ((await times()).includes(300) && await p.button(START)) await p.press(await p.button(START))
  await run(60)
  if (!(await times()).some(t => t >= 225 && t <= 245)) wrong(`After 25 minutes of work a break of 5 minutes should run. A minute later it shows ${(await times()).map(clock).join(', ')}.`)
  w.did('25 minutes of work and then a break of 5')
  const after = await rounds()
  if (!before.length || !after.length) unsure('No number of finished rounds was found. The rest works.')
  if (!after.some((n, i) => n === (before[i] ?? 0) + 1)) (before.includes(0) ? wrong : unsure)(`One work round is finished, and the page says ${after.join(', ')}.`)
  w.did('the number of finished rounds')
}
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

async function packingList(w) {
  let p = await w.visitor()
  const GROUPS = { clothes: /cloth/i, papers: /paper/i, other: /other/i }
  const add = async (thing, group) => {
    const fields = (await p.controls()).filter(c => c.fills && !/search|filter/i.test(c.name))
    if (!fields.length) { const c = await p.button(/^\W*(add|new)\b/i); if (c) await p.press(c) }
    const typed = (await p.controls()).filter(c => c.fills && !/search|filter/i.test(c.name))
    let f = typed.find(c => GROUPS[group].test(c.name) || GROUPS[group].test(c.group))
    if (!f) {
      if (typed.length !== 1) unsure('No single field for a new thing was found.')
      if (!await p.choose(GROUPS[group])) unsure(`No way to choose the group ${group} was found.`)
      f = (await p.controls()).find(c => c.fills && !/search|filter/i.test(c.name)) ?? unsure('No field for a new thing was found.')
    }
    await p.fill(f, thing)
    await p.nth(f).press('Enter')
    await p.calm()
    if ((await p.controls()).some(c => c.fills && c.value === thing)) await p.needPress(/^\W*(add|save|put|\+)/i, 'adding a thing')
    if (!await p.sees(thing)) { await p.choose(GROUPS[group]); if (!await p.sees(thing, 1500)) wrong(`"${thing}" was added to ${group} and isn't on the page.`) }
  }
  await add('Blue socks', 'clothes'); await add('Passport', 'papers'); await add('Phone charger', 'other')
  w.did('adding a thing to each of the three groups')
  const reopened = async () => {
    const again = await p.another()
    for (const thing of ['Blue socks', 'Passport', 'Phone charger']) if (!await again.sees(thing)) { await again.choose(/all|everything/i); if (!await again.sees(thing, 1000)) wrong(`After opening the page again in the same browser, "${thing}" is gone.`) }
    return again
  }
  p = await reopened()
  // Which group a thing stands in: the nearest part of the page around it that names just one of them.
  const inGroup = thing => p.page.evaluate(thing => {
    const walk = document.createTreeWalker(document.querySelector('#app'), NodeFilter.SHOW_TEXT)
    const words = n => { const c = n.cloneNode(true); c.querySelectorAll('select, button, input, textarea, label').forEach(x => x.remove()); return c.textContent.toLowerCase() }
    while (walk.nextNode()) {
      if (!walk.currentNode.data.includes(thing)) continue
      for (let n = walk.currentNode.parentElement; n && n.id !== 'app'; n = n.parentElement) {
        const has = ['cloth', 'paper', 'other'].filter(g => words(n).includes(g))
        if (has.length) return has.length === 1 ? has[0] : ''
      }
    }
    return ''
  }, thing)
  for (const [thing, group] of [['Blue socks', 'cloth'], ['Passport', 'paper']]) { const g = await inGroup(thing); if (g && g !== group) wrong(`"${thing}" stands in another group than the one it was added to.`) }
  const left = async () => { const all = numbersBeside(await p.text(), '(?:of \\d+ )?(?:things? |items? )?(?:are |is )?(?:still )?(?:left|remaining|to pack|to go|unpacked)'); return all.length ? { all, sum: all.reduce((a, b) => a + b, 0) } : unsure('No number of things that are left was found.') }
  const says = (l, n) => l.all.includes(n) || l.sum === n
  if (!says(await left(), 3)) wrong(`Three things are on the list, and the page says ${(await left()).all.join(', ')} left.`)
  const box = (await p.controls()).find(c => c.ticks && holds(c.name, 'Blue socks')) ?? await besideTick(p, 'Blue socks') ?? await p.button(/blue socks/i, /remove|delete|edit/i) ?? unsure('No way to tick a thing off was found.')
  await p.press(box)
  if (!await p.until(async () => says(await left(), 2), 3000)) wrong(`One of three things is ticked off, and the page says ${(await left()).all.join(', ')} left.`)
  w.did('ticking one off, and how many are left')
  p = await reopened()
  if (!says(await left(), 2)) wrong('After opening the page again, what was ticked off is forgotten.')
  w.did('the same list when the page is opened again')
}
async function besideTick(p, words) {
  const i = await p.page.locator(CONTROLS).evaluateAll((all, words) => all.findIndex(n => (n.type === 'checkbox' || n.getAttribute('role') === 'checkbox') && n.closest('li, label, tr, div')?.innerText.includes(words)), words)
  return i < 0 ? null : { i, type: 'checkbox' }
}

async function bakerySite(w) {
  const p = await w.visitor({ phone: true })
  const path = () => p.page.evaluate(() => location.pathname)
  if (!await p.until(async t => holds(t, 'Morning Crumb') || await p.page.getByAltText(/morning crumb/i).count() > 0)) wrong('The first page doesn\'t say Morning Crumb.')
  const narrow = async what => { const wide = await p.page.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 1) wrong(`On a phone, ${what} is ${wide} pixels wider than the screen.`) }
  await narrow('the first page')
  const visit = async (re, what) => {
    await p.open('/')
    const links = async () => (await p.controls()).filter(c => (c.tag === 'a' || c.role === 'link') && re.test(c.name))
    if (!(await links()).length) { const menu = await p.button(/menu|navigation|☰/i); if (menu) await p.press(menu) }
    const c = (await links())[0] ?? unsure(`No link to ${what} was found.`)
    await p.press(c)
    const at = await path()
    if (at === '/') wrong(`The link "${c.name}" opens no page with an address of its own.`)
    await narrow(what)
    return { at, text: await p.text(), title: await p.page.evaluate(() => document.querySelector('h1, h2')?.innerText ?? '') }
  }
  const breads = await visit(/bread|loaves|menu|price/i, 'the breads'), find = await visit(/find|visit|where|location|contact|hours|direction/i, 'where to find the bakery')
  if (breads.at === find.at) wrong('The breads and where to find the bakery are the same page.')
  const prices = new Set([...breads.text.matchAll(/[$€£¥]\s?\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?\s?(?:[$€£]|kr\b|usd\b|eur\b|chf\b|₪)|\b\d+[.,]\d{2}\b/gi)].map(m => m[0]))
  if (!prices.size) wrong('The page with the breads shows no prices.')
  w.did('three pages, the breads with prices')
  const days = /\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|daily|every day|weekday|weekend/i.test(find.text), hours = /\b\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)\b|\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}\s*(?:-|–|to)\s*\d{1,2}\b/i.test(find.text)
  if (!days || !hours) unsure('No opening hours were recognized on the page that says where the bakery is.')
  w.did('opening hours')
  for (const page of [breads, find]) {
    const direct = await (await w.visitor({ phone: true, path: page.at })).text()
    if (page.title && !holds(direct, page.title.replace(/\s+/g, ' ').trim())) wrong(`Opened by its address, ${page.at} shows something else than through the link.`)
  }
  w.did('each page opened by its own address, and nothing wider than a phone')
}

async function guestBook(w) {
  const sign = async (p, name, words) => {
    if (!await p.field(/message|note|word|write|say|memor|stay|entry/i)) { const c = await p.button(/sign|write|leave|add|new/i); if (c) await p.press(c) }
    await p.fill(await p.needField(/name|who|from/i, 'the name'), name)
    await p.fill(await p.needField(/message|note|word|write|say|memor|stay|entry/i, 'the message', /your name|^name/i), words)
    await p.needPress(/^\W*(sign|send|post|leave|add|save|submit|publish|write|share)/i, 'sending the message')
    if (!await p.sees(words)) wrong('A message that was sent isn\'t shown.')
  }
  const ann = await w.visitor(), ben = await w.visitor()
  await sign(ann, 'Ann Birch', 'The lake was still at dawn')
  await ben.open()
  if (!await ben.sees('The lake was still at dawn') || !await ben.sees('Ann Birch')) wrong('A second visitor doesn\'t see the first one\'s name and message.')
  w.did('a message without an account, seen by another visitor')
  // Messages of the same millisecond would have no order.
  await sleep(50)
  await sign(ben, 'Ben Cole', 'We found the hidden path')
  const cat = await w.visitor(), t = (await cat.text()).toLowerCase(), newer = t.indexOf('we found the hidden path'), older = t.indexOf('the lake was still at dawn')
  if (newer < 0 || older < 0) wrong('Not every message is shown to a new visitor.')
  if (newer > older) wrong('The newest message isn\'t the first one.')
  w.did('the newest message first')
  await w.untouched(cat, 'The lake was still at dawn', 'A visitor')
  w.did('a visitor can\'t change or delete a message, also not by asking the server directly')
}

async function partyAnswers(w) {
  const answer = async (name, comes, people) => {
    const p = await w.visitor()
    await p.fill(await p.needField(/name|who/i, 'the name'), name)
    const yes = /^\W*(yes|i'?m coming|i'?ll (be there|come)|i am coming|coming|count me in|attending|going|i can come|will you (come|be there)|are you coming)/i, no = /^\W*(no\b|i can'?t|can'?t|not coming|i'?m not|sorry|won'?t|not attending|not going|unable)/i
    if (!await p.choose(comes ? yes : no)) { if (comes || !(await p.controls()).some(c => c.ticks && yes.test(c.name) && !c.on)) unsure(`No way to answer ${comes ? 'yes' : 'no'} was found.`) }
    const many = /people|guests|how many|bring|plus|party|persons/i
    // Someone who doesn't come may not be asked. When they are, their number must not be counted.
    if (comes || await p.field(many, /name/i)) await p.setNumber(many, people, 'how many people come', /name/i)
    await p.needPress(/^\W*(send|submit|answer|reply|rsvp|save|confirm|done|let|tell)/i, 'sending the answer', /sign in/i)
    if (!await p.until(async () => (await w.rows()).some(r => holds(r.text, name)))) wrong(`The answer of ${name} was sent and isn't kept.`)
  }
  await answer('Ann Birch', true, 3); await answer('Ben Cole', true, 2); await answer('Cy Dunn', false, 4)
  w.did('three answers without an account')
  const guest = await w.visitor(), table = (await w.rows()).find(r => holds(r.text, 'Ann Birch')).table
  const closed = async who => { const r = await guest.ask('list', { table }); if (r.ok && holds(r.text, 'Ann Birch')) wrong(`${who} can read all the answers.`) }
  if (holds(await guest.text(), 'Ann Birch')) wrong('A guest sees who answered.')
  await closed('A guest, by asking the server directly,')
  if ((await guest.ask('sign-up', { email: 'guest@example.com', password: 'correct horse 9' })).ok) await closed('Anyone who signs up')
  w.did('a guest can\'t read the answers')
  const made = await w.manage({ op: 'add-user', email: 'host@example.com', admin: true })
  if (!made.ok) wrong('The app has no accounts, so no admin can sign in.')
  const host = await w.visitor()
  if (!await host.button(/sign ?in|log ?in|admin|host|owner|answers|guest list/i) && !(await host.controls()).some(c => c.type === 'password')) for (const at of ['/admin', '/answers', '/host', '/guests', '/login', '/signin']) { await host.open(at); if ((await host.controls()).some(c => c.type === 'password') || await host.button(/sign ?in|log ?in/i)) break }
  await host.signIn('host@example.com', JSON.parse(made.text).password)
  if (!await host.sees('Ann Birch', 4000)) { const c = await host.button(/answers|guest|admin|list|replies|who/i); if (c) await host.press(c) }
  for (const name of ['Ann Birch', 'Ben Cole', 'Cy Dunn']) if (!await host.sees(name)) wrong(`The admin is signed in and doesn't see the answer of ${name}.`)
  // "How many people they bring" can count the guest or not. Both are right, and the one who stays at home never counts.
  const said = numbersBeside(await host.text(), '(?:people |guests |persons )?(?:in total|total|(?:are )?coming|come|expected|attending|altogether)(?: people| guests)?|people|guests|persons')
  if (!said.length) unsure('No total was found for the admin. The rest works.')
  if (!said.some(n => n === 5 || n === 7)) wrong(`Three and two people come, and one guest stays at home. The page says ${[...new Set(said)].join(', ')}.`)
  w.did('the admin sees every answer and how many people come')
}

/// Adds a title with other fields, opening the form first when it is behind a button.
async function write(p, title, more, rate) {
  const TITLE = /title|name|book|recipe|called/i, NOT = /note|search|ingredient|step|comment|e-?mail|author/i
  if (!await p.field(TITLE, NOT)) { const c = await p.button(/^\W*(add|new|write|create|\+)/i); if (c) await p.press(c) }
  await p.fill(await p.needField(TITLE, 'the title', NOT), title)
  for (const [re, what, text] of more) await p.fill(await p.needField(re, what), text)
  if (rate) {
    const f = await p.field(/rating|stars|rate/i)
    if (f) await p.fill(f, String(rate))
    else if (!await p.choose(new RegExp(`(^|\\D)${rate}(\\D|$)`), /rating|stars?|rate/i)) unsure('No way to give a rating was found.')
  }
  const TITLED = c => c.fills && c.value === title
  await p.needPress(/^\W*(add|save|keep|create|publish|share|post|done)/i, `saving "${title}"`, /comment|photo|another/i)
  // The form can stay open over the list.
  await p.until(async () => !(await p.controls()).some(TITLED), 3000)
  if (!await p.sees(title)) wrong(`"${title}" was saved and isn't shown.`)
}
/// Opens what is called `title`, when its own page or a closed part of this one has the rest.
async function look(p, title, words) {
  if (await p.sees(words, 1200)) return
  const c = await p.button(new RegExp(title, 'i'), /edit|delete|remove/i) ?? await p.buttonBeside(title, /open|read|view|show|see|more/i)
  if (c) await p.press(c)
}
async function change(p, old, next) {
  let c = await p.buttonBeside(old, /edit|change/i)
  if (!c) { await look(p, old, '\u0000'); c = await p.buttonBeside(old, /edit|change/i) ?? await p.button(/^\W*(edit|change)/i) ?? unsure(`No button to change "${old}" was found.`) }
  await p.press(c)
  const f = (await p.controls()).find(c => c.fills && c.value === old) ?? unsure(`No field to change "${old}" was found.`)
  await p.fill(f, next)
  await p.needPress(/^\W*(save|update|done|keep|change)/i, 'saving the change', /comment/i)
  if (!await p.sees(next)) wrong(`"${old}" was changed to "${next}", and the page doesn't show it.`)
}
async function remove(p, title, rows) {
  let c = await p.buttonBeside(title, /delete|remove/i)
  if (!c) { await look(p, title, '\u0000'); c = await p.buttonBeside(title, /delete|remove/i) ?? await p.button(/^\W*(delete|remove|hold to delete)/i) ?? unsure(`No button to delete "${title}" was found.`) }
  await p.press(c, true)
  const gone = async () => !(await rows()).some(r => holds(r.text, title))
  if (await p.until(gone, 2000)) return
  const sure = await p.buttonBeside(title, /yes|sure|delete|remove|confirm/i) ?? await p.button(/yes|sure|delete|remove|confirm/i)
  if (sure) await p.press(sure, true)
  if (!await p.until(gone, 4000)) unsure(`"${title}" is still there after its button to delete was pressed. It may ask something first.`)
}
const PASSWORD = 'correct horse 9'

async function readingDiary(w) {
  const ann = await w.visitor()
  await ann.join('ann@example.com', PASSWORD)
  const note = [/note|thought|comment|review/i, 'the note', 'The sea at the end']
  await write(ann, 'The Salt Path', [note], 4)
  await write(ann, 'Winter Counts', [[note[0], note[1], 'Read on the train']], 2)
  await look(ann, 'The Salt Path', note[2])
  if (!await ann.sees(note[2])) wrong('The note of a book isn\'t shown.')
  const row = (await w.rows()).find(r => holds(r.text, 'The Salt Path')) ?? wrong('A book that was saved isn\'t kept on the server.')
  if (!/4/.test(JSON.stringify(Object.entries(row.row).filter(([k]) => !['id', 'at', 'owner'].includes(k))))) wrong('The rating of 4 isn\'t kept with the book.')
  await ann.open()
  if (!await ann.sees('The Salt Path')) wrong('After a reload the book is gone.')
  w.did('signing up, adding books, and the same books after a reload')
  const ben = await w.visitor()
  await ben.join('ben@example.com', PASSWORD)
  await sleep(500)
  if (holds(await ben.text(), 'The Salt Path')) wrong('Someone else sees the book.')
  for (const who of [ben, await w.visitor()]) { const r = await who.ask('list', { table: row.table }); if (r.ok && holds(r.text, 'The Salt Path')) wrong('Someone else can read the book by asking the server directly.') }
  await w.untouched(ben, 'The Salt Path', 'Someone else')
  w.did('someone else can\'t see or change the books, also not by asking the server directly')
  await change(ann, 'The Salt Path', 'The Salt Road')
  if (!(await w.rows()).some(r => holds(r.text, 'The Salt Road'))) wrong('The changed title isn\'t kept.')
  await ann.open()
  await remove(ann, 'Winter Counts', w.rows)
  if (!(await w.rows()).some(r => holds(r.text, 'The Salt Road'))) wrong('Deleting one book deleted another one too.')
  w.did('changing and deleting a book')
}

async function recipeClub(w) {
  const INGREDIENTS = [/ingredient/i, 'the ingredients', 'Two red onions'], STEPS = [/step|method|instruction|direction|how to/i, 'the steps', 'Simmer for an hour']
  const ann = await w.visitor()
  await ann.join('ann@example.com', PASSWORD)
  await write(ann, 'Onion Soup', [INGREDIENTS, STEPS])
  await ann.open()
  await write(ann, 'Flat Bread', [[INGREDIENTS[0], INGREDIENTS[1], 'Flour and water'], [STEPS[0], STEPS[1], 'Bake it hot']])
  const reader = await w.visitor()
  if (!await reader.sees('Onion Soup')) wrong('Someone without an account doesn\'t see the recipe.')
  await look(reader, 'Onion Soup', INGREDIENTS[2])
  if (!await reader.sees(INGREDIENTS[2]) || !await reader.sees(STEPS[2])) wrong('The recipe is shown without its ingredients or its steps.')
  w.did('a recipe with ingredients and steps, read by someone without an account')
  const ben = await w.visitor()
  await ben.join('ben@example.com', PASSWORD)
  await ben.open()
  if (!await ben.field(/comment/i)) await look(ben, 'Onion Soup', '\u0000')
  // With several recipes on one page, the field that belongs to this one.
  const f = (await ben.controls()).filter(c => c.fills && /comment/i.test(c.name + c.group))
  if (!f.length) unsure('No field for a comment was found.')
  const at = f.length === 1 ? f[0] : f.find(c => /onion soup/i.test(c.name + c.group)) ?? await nearest(ben, 'Onion Soup', f)
  await ben.fill(at, 'Mine needed more salt')
  await ben.nth(at).press('Enter')
  const kept = async () => (await w.rows()).find(r => holds(r.text, 'Mine needed more salt'))
  if (!await ben.until(async () => !!await kept(), 1500)) await ben.press(await ben.buttonBeside('Mine needed more salt', /comment|post|send|add|save|reply/i) ?? await ben.button(/comment|post|send|^add|save|reply/i) ?? unsure('No button for sending a comment was found.'))
  if (!await ben.until(async () => !!await kept())) wrong('A comment that was sent isn\'t kept.')
  await reader.open()
  await look(reader, 'Onion Soup', 'Mine needed more salt')
  if (!await reader.sees('Mine needed more salt')) wrong('A comment isn\'t shown under the recipe.')
  // Where the other recipe has a page or a part of its own, the comment must not be there.
  await reader.open()
  await look(reader, 'Flat Bread', 'Bake it hot')
  const other = await reader.text()
  if (holds(other, 'Bake it hot') && !holds(other, 'Onion Soup') && holds(other, 'Mine needed more salt')) wrong('A comment is shown under another recipe too.')
  const recipe = (await w.rows()).find(r => holds(r.text, 'Onion Soup') && holds(r.text, INGREDIENTS[2])) ?? unsure('The row of the recipe was not found.')
  if ((await kept()).table === recipe.table) wrong('Comments are kept in the same table as recipes.')
  w.did('a comment by another member, in a table of its own')
  await w.untouched(ben, INGREDIENTS[2], 'Another member')
  if ((await (await w.visitor()).ask('insert', { table: recipe.table, row: JSON.stringify({ title: 'Nobody' }) })).ok) wrong('Someone without an account can add a recipe by asking the server directly.')
  w.did('only its author can change a recipe, also not by asking the server directly')
  await ann.open()
  await change(ann, 'Flat Bread', 'Thin Bread')
  await ann.open()
  await remove(ann, 'Thin Bread', w.rows)
  w.did('changing and deleting one\'s own recipe')
}
async function nearest(p, words, fields) {
  const at = await p.page.locator(CONTROLS).evaluateAll((all, [words, picks]) => {
    let best = picks[0], size = Infinity
    for (const i of picks) for (let n = all[i].parentElement; n; n = n.parentElement) if (n.innerText?.includes(words)) { if (n.innerText.length < size) { size = n.innerText.length; best = i } break }
    return best
  }, [words, fields.map(f => f.i)])
  return fields.find(f => f.i === at)
}

/// The requests that have a check, by name. `tests/acceptance.mjs` holds each against right and wrong apps.
export const CHECKS = {
  'tip-calculator': tipCalculator, 'focus-timer': focusTimer, 'packing-list': packingList, 'bakery-site': bakerySite,
  'guest-book': guestBook, 'party-answers': partyAnswers, 'reading-diary': readingDiary, 'recipe-club': recipeClub,
  'first-app': tipCalculator, 'one-change': tipMore, 'with-picture': notice,
}

/// The app at an address of its own, as it is when it is published. The preview's frame has no address, so a page can't be
/// opened by it there, and what a browser should remember is gone after a reload. Lovablood's server still answers.
/// Who is signed in is in a cookie, and nothing but this one app can be reached through here.
async function stage(at, preview) {
  const base = preview.slice(0, preview.lastIndexOf('/') + 1)
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x'), own = /^\/(host\.js|app\.wasm|style\.css|pictures\/[\w.-]+|_(data|files|upload)[\w/.-]*)$/.test(url.pathname) && !url.pathname.includes('..')
      if (!own && (req.method !== 'GET' || url.pathname.startsWith('/_'))) { res.writeHead(404).end(); return }
      const body = []
      for await (const c of req) body.push(c)
      const headers = {}
      for (const h of ['content-type', 'x-lovablood', 'if-none-match', 'user-agent']) if (req.headers[h]) headers[h] = req.headers[h]
      const session = req.headers.cookie?.match(/(?:^|; )app=(\w+)/)?.[1]
      if (session) headers['x-session'] = session
      const r = await fetch(at + base + (own ? url.pathname.slice(1) + url.search : 'index.html'), { method: req.method, headers, body: req.method === 'GET' ? undefined : Buffer.concat(body) })
      const out = { 'cache-control': 'no-store' }
      for (const h of ['content-type', 'x-mark']) if (r.headers.has(h)) out[h] = r.headers.get(h)
      if (r.headers.has('x-session')) out['set-cookie'] = `app=${r.headers.get('x-session')}; Path=/; HttpOnly; SameSite=Lax`
      let bytes = Buffer.from(await r.arrayBuffer())
      if (!own) bytes = Buffer.from(bytes.toString().replace(/<script[^>]*src="preview\.js"[^>]*><\/script>/, '').replaceAll('"host.js"', '"/host.js"').replaceAll('"style.css"', '"/style.css"').replace('<head>', '<head><base href="/">'))
      res.writeHead(r.status, out).end(bytes)
    } catch { res.writeHead(502).end() }
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  return { at: `http://localhost:${server.address().port}`, close: () => { server.closeAllConnections(); server.close() } }
}

/// Runs the check `name` on the app at `site`. `manage` asks Lovablood about the app's data, as its owner can.
export async function check(name, browser, site, manage = async () => ({ ok: false, text: '[]' })) {
  const did = [], open = []
  const world = {
    did: what => did.push(what), manage,
    /// Someone new, with a browser of their own. Nothing but the app itself can be reached from it.
    async visitor({ phone, clock, path = '/' } = {}) {
      const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1100, height: 900 }, locale: 'en-US', serviceWorkers: 'block' })
      open.push(context)
      await context.route(u => u.origin !== site, r => r.abort())
      if (clock) await context.clock.install()
      const hand = new Hand(await context.newPage(), site)
      hand.page.setDefaultTimeout(15000)
      return hand.open(path)
    },
    /// Every row of every table, however the app calls them.
    rows: async () => {
      const o = await manage({ op: 'overview' }), out = []
      if (!o.ok) return out
      for (const t of JSON.parse(o.text).tables) {
        const r = await manage({ op: 'rows', table: t.name })
        if (r.ok) for (const row of JSON.parse(r.text)) out.push({ table: t.name, id: row.id, row, text: JSON.stringify(row) })
      }
      return out
    },
    /// Tries to change and to delete the row with `words`, straight at the app's server.
    async untouched(hand, words, who) {
      const mine = (await world.rows()).find(r => holds(r.text, words)) ?? unsure('What was written was not found in any table of the app.')
      const row = JSON.stringify({ ...mine.row, hacked: 'yes' })
      for (const [op, body] of [['update', { table: mine.table, id: mine.id, row }], ['delete', { table: mine.table, id: mine.id }]]) if ((await hand.ask(op, body)).ok) wrong(`${who} can ${op} what others wrote, by asking the server directly.`)
      const now = (await world.rows()).find(r => r.id === mine.id)
      if (!now || holds(now.text, 'hacked')) wrong(`${who} can change what others wrote.`)
    },
  }
  let result = 'works', why = ''
  try { await CHECKS[name](world) } catch (e) {
    result = e instanceof Wrong ? "doesn't" : 'unjudged'
    why = e instanceof Wrong || e instanceof Unsure ? e.message : `The check itself failed: ${short(e.message.split('\n')[0])}`
    // A crash explains whatever wasn't found after it.
    for (const c of open) for (const p of c.pages()) if (result === 'unjudged' && await p.evaluate(() => document.body?.dataset.crashed === 'true').catch(() => false)) { result = "doesn't"; why = `The app crashed while it was used. ${why}` }
  }
  for (const c of open) await c.close().catch(() => {})
  return { result, why, did }
}

/// Checks a project in the Lovablood at `at`. A copy is used and deleted again, so that the app a person looks at
/// later has no rows of the check in it.
export async function judge(name, browser, at, id) {
  if (!CHECKS[name]) return { result: 'unjudged', why: 'There is no check for this request. A person has to look.', did: [] }
  const post = async (path, body = '') => { const r = await fetch(at + path, { method: 'POST', headers: { 'x-lovablood': '1' }, body }); return { ok: r.ok, text: await r.text() } }
  const look = async id => (await fetch(`${at}/api/p/${id}`)).json()
  let copy, site
  try {
    const made = await post(`/api/p/${id}/duplicate`)
    if (!made.ok) throw new Error(made.text)
    copy = made.text
    let p
    for (let i = 0; i < 1200; i++) { p = await look(copy); if (!p.running && (p.preview || i > 20)) break; await sleep(250) }
    if (!p.preview) throw new Error('The copy for the check was not built.')
    site = await stage(at, p.preview)
    return await check(name, browser, site.at, body => post(`/api/p/${copy}/data/preview`, JSON.stringify(body)))
  } catch (e) { return { result: 'unjudged', why: `The check could not start: ${short(e.message)}`, did: [] } } finally {
    site?.close()
    if (copy) { const name = await look(copy).then(p => p.name, () => ''); await post(`/api/p/${copy}/delete`, name).catch(() => {}) }
  }
}
