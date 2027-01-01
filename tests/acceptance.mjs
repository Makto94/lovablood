// The checks of scripts/acceptance.mjs against apps that are known to be right, and against the same apps broken on
// purpose. Each of them compiles and passes the tests that came with it, as a model's own would. Two pages without
// Blood look quite different from ours, so that a check doesn't only fit one way to build an app.
//   node tests/acceptance.mjs [REQUEST ... or other]
// In the Lab: after a change to scripts/acceptance, tests/measured/, vein/, starter/heart/
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CHECKS, check, judge } from '../scripts/acceptance.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const home = mkdtempSync(join(tmpdir(), 'lovablood-acceptance-'))
const port = await freePort(), at = `http://localhost:${port}`
const env = { ...process.env, LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_PORT: String(port) }
const program = join(root, 'dist/lovablood')
const use = (tool, input) => new Promise(done => {
  const p = spawn(program, ['use', tool, '-'], { env })
  let text = ''
  for (const s of [p.stdout, p.stderr]) s.on('data', d => { text += d })
  p.on('close', code => done({ ok: code === 0, text }))
  p.stdin.end(JSON.stringify(input))
})

// Each way to break an app: what it is, the text and what takes its place, and what the check has to say.
const BROKEN = {
  'tip-calculator': [
    ['each pays without the tip', 'each_of(bill + tip, people)', 'each_of(bill, people)', /what each person pays should be 32\.20/],
    ['the tip is taken from the total', '(bill * tip + 50) / 100', '(bill * tip + 50) / (100 + tip)', /the tip should be 12\.60/],
    ['a field that nobody could name', '"Bill", m.bill', '"Zzz", m.bill', null],
  ],
  'focus-timer': [
    ['the break is as long as the work', 'if m.resting { BREAK } else { WORK }', 'WORK', /a break of 5 minutes should run/],
    ['a pause doesn\'t pause', '.Pause => m.running = false', '.Pause => m.running = true', /went on while it was paused/],
    ['no round is counted', 'm.rounds += 1', 'm.rounds += 0', /One work round is finished/],
  ],
  'packing-list': [
    ['nothing is kept', 'cmds.save("things", std.json.encode(m.things))\n        }\n        .Tick', '}\n        .Tick', /opening the page again/],
    ['what is ticked off still counts', 'if !t.packed { n += 1 }', 'n += if t.packed { 1 } else { 1 }', /One of three things is ticked off/],
    ['everything lands in one group', 'group: m.group.clone()', 'group: "Clothes"', /another group/],
  ],
  'bakery-site': [
    ['no prices', '"${b.0} ${b.1}"', '"${b.0}${if b.1.len() > 90 { b.1.clone() } else { "" }}"', /no prices/],
    ['a page that only its link knows', 'm.page = cmds.reply.body.clone(); m.lost = cmds.reply.status == 404', 'm.page = if m.seen { cmds.reply.body.clone() } else { "/" }; m.seen = true; m.lost = false', /Opened by its address/],
  ],
  'guest-book': [
    ['the oldest message first', 'for e in m.all {', 'for i in 0..m.all.len() { let e = m.all[m.all.len() - 1 - i].clone()', /newest message isn't the first/],
    ['only the owner can read', 'rule: .Wall', 'rule: .Inbox', /isn't shown/],
  ],
  'party-answers': [
    ['everyone can read the answers', 'rule: .Inbox', 'rule: .Wall', /can read all the answers/],
    ['who stays at home is counted', 'if a.comes { n += a.people }', 'n += a.people', /one guest stays at home/],
  ],
  'reading-diary': [
    ['everyone sees all books', 'rule: .Private', 'rule: .Posts', /Someone else sees the book/],
    ['the rating is dropped', '.Rating(s) => m.form.rating = std.num.parse_u64(s) ?? 3', '.Rating(_) => m.form.rating = 3', /rating of 4/],
  ],
  'recipe-club': [
    ['any member can change a recipe', 'name: "recipes", rule: .Posts', 'name: "recipes", rule: .Team', /Someone without an account doesn't see/],
    ['comments under every recipe', 'if c.recipe == r.id {', 'if c.recipe.len() > 0 {', /under another recipe too/],
  ],
}
// Other right ways to build the same app, which the check has to find its way through.
const ALSO = {
  // A model built it so: the whole form in a fieldset, to switch it off while it saves, and in there a fieldset of stars.
  // The name of the inner one says nothing about the title.
  'reading-diary': [
    ['the stars in a fieldset inside the form\'s own', [
      ['v.form("book", "", .Save) { mut v =>', 'v.form("book", "", .Save) { mut v => v.el("fieldset", "all", "") { mut v =>'],
      [/v\.select\("rating".*\n/, 'v.el("fieldset", "stars", "") { mut v =>\n v.text("legend", "name", "", "Rating")\n for n in ["1", "2", "3", "4", "5"] { v.button("star-$n", "", "$n stars", .Rating(n.clone())) }\n }\n'],
      ['{ "Add book" }, .Save)\n', '{ "Add book" }, .Save)\n }\n'],
    ]],
  ],
}
const good = name => readFileSync(join(root, 'tests/measured', name + '.blood'), 'utf8')
const only = process.argv.slice(2), names = Object.keys(BROKEN).filter(n => !only.length || only.includes(n))

const server = spawn(program, [String(port)], { env, stdio: 'ignore' })
const step = async (name, run) => { const t = Date.now(); await run(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }
let browser
try {
  for (let i = 0; i < 100 && !await fetch(at).catch(() => 0); i++) await new Promise(r => setTimeout(r, 100))
  browser = await chromium.launch()
  const build = async (app, files) => {
    const r = await use('change_app', { app, summary: 'A try', files: Object.entries(files).map(([path, content]) => ({ path: 'app/' + path, content })) })
    assert.ok(r.ok, r.text)
  }
  const verdict = async (app, name, want, why = /^$/) => {
    const r = await judge(name, browser, at, app)
    assert.equal(r.result, want, JSON.stringify(r)); assert.match(r.why, why)
    return r
  }
  const projects = async () => (await (await fetch(at + '/api/home')).json()).projects.map(p => p.id)

  for (const name of names) {
    await step(name, async () => {
      const made = await use('create_app', { name })
      assert.ok(made.ok, made.text)
      const [app] = await projects(), source = good(name)
      // The tests that a model wrote for its own mistake pass too.
      await build(app, { 'app.blood': source, 'app_tests.blood': 'namespace app\n\ntest "it has a title" { assert TITLE.len() > 0 }\n' })
      const r = await verdict(app, name, 'works')
      assert.ok(r.did.length > 0)
      for (const [what, changes] of ALSO[name] ?? []) {
        let other = source
        for (const [from, to] of changes) { assert.equal(other.split(from).length, 2, `${what}: the text to change isn't there once`); other = other.replace(from, () => to) }
        await build(app, { 'app.blood': other })
        await verdict(app, name, 'works')
      }
      for (const [what, from, to, why] of BROKEN[name]) {
        assert.equal(source.split(from).length, 2, `${what}: the text to break isn't there once`)
        await build(app, { 'app.blood': source.replace(from, to).replace('pub lost: bool = false }', to.includes('m.seen') ? 'pub lost: bool = false, pub seen: bool = false }' : 'pub lost: bool = false }') })
        await verdict(app, name, why ? "doesn't" : 'unjudged', why ?? /No field for the bill/)
      }
      // The copies are gone, and the app that a person looks at has nothing of the check in it.
      assert.deepEqual(await projects(), [...new Set(await projects())].filter(id => !id.endsWith('-2')))
      const data = await (await fetch(`${at}/api/p/${app}/data/preview`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: '{"op":"overview"}' })).json()
      assert.ok(data.tables.every(t => t.rows === 0) && data.users === 0, 'the check left rows in the project')
    })
  }

  if (!only.length || only.includes('other')) await step('a request without a check, and an app that isn\'t there, can\'t be judged', async () => {
    assert.equal((await judge('quiz', browser, at, 'nothing')).result, 'unjudged')
    assert.match((await judge('guest-book', browser, at, 'nothing')).why, /could not start/)
  })

  // Pages that look nothing like ours: radio buttons, a stepper and a button to calculate; three fields with checkboxes.
  if (!only.length || only.includes('other')) await step('other ways to build the same thing', async () => {
    const TIP = bug => `<div id=app><h1>Dinner</h1><label>Check amount <input id=b inputmode=decimal></label>
      <fieldset><legend>How good was it?</legend>${[10, 15, 20].map(t => `<label><input type=radio name=t value=${t}> ${t} %</label>`).join('')}</fieldset>
      <p><button id=l aria-label="Fewer people">−</button> <span id=n>2</span> people <button id=m aria-label="More people">+</button></p><button id=g>Calculate</button><dl id=o></dl></div>
      <script>const $=i=>document.getElementById(i);let n=2;const d=()=>{$('n').textContent=n};$('l').onclick=()=>{n=Math.max(1,n-1);d()};$('m').onclick=()=>{n++;d()}
      $('g').onclick=()=>{const b=Math.round(parseFloat($('b').value)*100),t=Math.round(b*document.querySelector('[name=t]:checked').value/100),f=c=>(c/100).toFixed(2).replace('.',',')+' €'
      $('o').innerHTML='<dt>Tip<dd>'+f(t)+'<dt>Together<dd>'+f(b+t)+'<dt>Per head<dd>'+f(${bug ? 'Math.round(b/n)+t' : 'Math.ceil((b+t)/n)'})}</script>`
    const PACK = bug => `<div id=app><h1>Trip</h1>${['Clothes', 'Papers', 'Other'].map(g => `<section><h2>${g}</h2><form data-g=${g}><input aria-label="Add to ${g}"><button>+</button></form><ul></ul></section>`).join('')}<p id=c></p></div>
      <script>let all=JSON.parse(${bug ? 'sessionStorage' : 'localStorage'}.all??'[]');const draw=()=>{for(const f of document.forms)f.nextElementSibling.innerHTML=all.map((x,i)=>x.g===f.dataset.g?'<li><label><input type=checkbox data-i='+i+(x.d?' checked':'')+'> '+x.n+'</label></li>':'').join('')
      document.getElementById('c').textContent='Still to pack: '.replace('Still to pack','Remaining')+all.filter(x=>!x.d).length;${bug ? 'sessionStorage' : 'localStorage'}.all=JSON.stringify(all)}
      onsubmit=e=>{e.preventDefault();const i=e.target[0];all.push({g:e.target.dataset.g,n:i.value});i.value='';draw()};onchange=e=>{if(e.target.dataset.i){all[e.target.dataset.i].d=e.target.checked;draw()}};draw()</script>`
    const EMPTY = '<div id=app><h1>Hello</h1><p>Soon.</p></div>'
    let html = ''
    const site = createServer((_, res) => res.setHeader('content-type', 'text/html; charset=utf-8').end('<!doctype html>' + html))
    await new Promise(r => site.listen(0, '127.0.0.1', r))
    try {
      for (const [name, page, want, why] of [
        ['tip-calculator', TIP(false), 'works', /^$/], ['tip-calculator', TIP(true), "doesn't", /what each person pays should be 32\.20/],
        ['packing-list', PACK(false), 'works', /^$/], ['packing-list', PACK(true), "doesn't", /is gone/],
        ...Object.keys(CHECKS).filter(n => !['bakery-site', 'with-picture'].includes(n)).map(n => [n, EMPTY, 'unjudged', /found|shows no/]),
        ['bakery-site', EMPTY, "doesn't", /Morning Crumb/],
      ]) {
        html = page
        const r = await check(name, browser, `http://localhost:${site.address().port}`)
        assert.equal(r.result, want, `${name}: ${JSON.stringify(r)}`); assert.match(r.why, why, name)
      }
    } finally { site.closeAllConnections(); site.close() }
  })
} finally { await browser?.close(); await cleanUp(home, [server]) }
