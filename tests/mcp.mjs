// An agent outside Lovablood uses all of it over MCP: it builds an app, fails and repairs, and asks
// for steps that only the person can start. gcloud, gh and the published app are stand-ins, and one
// git server on this computer plays the open internet and GitHub.
//   node tests/mcp.mjs [FOLDER FOR SCREENSHOTS]
// In the Lab: after a change to cli/approvals, cli/connectors, cli/mcp, cli/opening, docs/agents.md, prompts/guide.md
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { fakeModel } from './fake_model.mjs'
import { cleanUp, freePort } from './suite.mjs'
const { chromium } = createRequire(import.meta.url)('playwright')

const root = new URL('..', import.meta.url).pathname
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'lovablood-mcp-'))
const bin = join(home, 'bin'), calls = join(home, 'calls'), sent = join(home, 'sent')
mkdirSync(bin); writeFileSync(calls, ''); writeFileSync(sent, '')
const put = (name, text) => { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755) }
put('gcloud', `#!/bin/sh
echo "$*" >> ${calls}
case "$*" in
  "config list"*) echo '{"core":{"account":"someone@example.com","project":"my-shop-1"}}' ;;
  # Closing without reading would sometimes look like a refusal.
  "secrets versions add"*) cat > /dev/null ;;
  "auth print-identity-token"*) echo me.and-only_me ;;
  "run deploy"*) echo "https://club.example.run.app" ;;
esac
`)
// Only the published app's address is played; everything else is the real curl. Requests that may
// hold a secret come in on standard input.
const curl = execFileSync('which', ['curl'], { encoding: 'utf8' }).trim()
put('curl', `#!/bin/sh
# The app is private: a stranger gets 403, and the person's own sign-in the page.
case "$*" in *%{http_code}*club.example.run.app*) printf 403; exit ;; esac
case "$*" in *club.example.run.app*) echo 'a stranger got in'; exit ;; *"-K -") ;; *) exec ${curl} "$@" ;; esac
config=$(cat)
case "$config" in *club.example.run.app*"Bearer me.and-only_me"*) ;; *club.example.run.app*) exit 1 ;; esac
case "$config" in *club.example.run.app/_manage*) ;; *club.example.run.app*) echo '<meta name="generator" content="lovablood">'; exit ;; *) printf '%s\n' "$config" | ${curl} "$@"; exit ;; esac
cat "$(printf '%s\n' "$config" | sed -n 's/^data-binary = "@\\(.*\\)"$/\\1/p')" >> ${sent}
while [ $# -gt 0 ]; do [ "$1" = -o ] && echo '[]' > "$2"; shift; done
printf '200 application/json'
`)
// `gh` as in tests/github.mjs, which covers more of it.
const hub = join(home, 'hub'), gh_calls = join(home, 'gh-calls'), login = join(home, 'login')
mkdirSync(hub); writeFileSync(gh_calls, ''); writeFileSync(login, '')
put('gh', `#!/bin/sh
echo "$*" >> ${gh_calls}
[ -s ${login} ] || exit 4
case "$1 $2" in
  "api --hostname") cat ${login} ;;
  "repo create") mkdir -p ${hub}/$3.git && git init -q --bare ${hub}/$3.git && git -C ${hub}/$3.git config http.receivepack true ;;
  "repo view") echo "{\\"nameWithOwner\\":\\"$3\\",\\"visibility\\":\\"PRIVATE\\"}" ;;
  *) exit 1 ;;
esac
`)
// Where a host is, is asked through perl. The real one answers.
const perl = execFileSync('which', ['perl'], { encoding: 'utf8' }).trim(), looked_up = join(home, 'looked-up')
writeFileSync(looked_up, '')
put('perl', `#!/bin/sh
case "$*" in *getaddrinfo*) for last; do :; done; echo "$last" >> ${looked_up} ;; esac
exec ${perl} "$@"
`)
const git_in = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', ...a], { cwd, encoding: 'utf8' }).trim()
const asked_git = []
const gitServer = createServer((q, s) => {
  const u = new URL(q.url, 'http://x')
  asked_git.push(q.method + ' ' + u.pathname)
  if (u.pathname.startsWith('/private/')) { s.writeHead(401, { 'www-authenticate': 'Basic realm="x"' }); return s.end() }
  if (u.pathname.startsWith('/moved/')) { s.writeHead(301, { location: q.url.replace('/moved', '') }); return s.end() }
  const c = spawn('git', ['http-backend'], { stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH, HOME: home, GIT_PROJECT_ROOT: hub, GIT_HTTP_EXPORT_ALL: '1', REMOTE_USER: 'someone', PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), REQUEST_METHOD: q.method, CONTENT_TYPE: q.headers['content-type'] || '', HTTP_CONTENT_ENCODING: q.headers['content-encoding'] || '', GIT_PROTOCOL: q.headers['git-protocol'] || '' } })
  c.stdin.on('error', () => {})
  q.pipe(c.stdin)
  const parts = []
  c.stdout.on('data', d => parts.push(d))
  c.stdout.on('end', () => {
    const all = Buffer.concat(parts), end = all.indexOf('\r\n\r\n')
    const lines = all.subarray(0, end).toString().split('\r\n').map(l => l.split(': '))
    for (const [k, v] of lines) if (k !== 'Status') s.setHeader(k, v)
    s.writeHead(parseInt(lines.find(l => l[0] === 'Status')?.[1] ?? '200'))
    s.end(all.subarray(end + 4))
  })
})
const git_port = await freePort(), git_at = `http://127.0.0.1:${git_port}`
gitServer.listen(git_port, '127.0.0.1')
const model = await fakeModel([{ text: 'It is a club page.' }, { text: 'You open at seven.' }])
const port = await freePort(), at = `http://localhost:${port}`
const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOVABLOOD_PORT: String(port), LOVABLOOD_HOME: join(home, 'projects'), XDG_CONFIG_HOME: join(home, 'config'), LOVABLOOD_LOCAL_URL: model.url, ANTHROPIC_API_KEY: 'made-up', LOVABLOOD_ANTHROPIC_URL: model.url, LOVABLOOD_TEST_GIT: git_at, LOVABLOOD_TEST_GITHUB: git_at, GH_TOKEN: '', GITHUB_TOKEN: '' }
/// A square picture. With noise it can't be packed, so its size is about three bytes a dot.
function png(size, noise) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(size); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2
  const rows = noise ? randomBytes(size * (size * 3 + 1)) : Buffer.alloc(size * (size * 3 + 1), 90)
  for (let y = 0; y < size; y++) rows[y * (size * 3 + 1)] = 0
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

function connect(name, given = env) {
  const p = spawn(join(root, 'dist/lovablood'), ['mcp'], { env: given, cwd: given.PWD, stdio: ['pipe', 'pipe', 'inherit'] })
  const waiting = new Map()
  let rest = '', n = 0
  p.stdout.on('data', d => {
    rest += d
    const lines = rest.split('\n'); rest = lines.pop()
    // Anything on standard output that isn't the protocol would break a client.
    for (const l of lines) { const m = JSON.parse(l); waiting.get(m.id)?.(m); waiting.delete(m.id) }
  })
  const meta = version => ({ 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientInfo': { name, version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} })
  const ask = (method, params = {}, version = '2026-07-28') => new Promise(ok => {
    waiting.set(++n, ok)
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params: version ? { ...params, _meta: meta(version) } : params }) + '\n')
  })
  const use = async (tool, args = {}) => {
    const r = (await ask('tools/call', { name: tool, arguments: args })).result
    return { ok: !r.isError, text: r.content[0].text }
  }
  return { p, ask, use }
}
const agent = connect('claude-code')
const status = async app => JSON.parse((await agent.use('app_status', { app })).text)
const answer = async (app, id, text) => fetch(`${at}/api/p/${app}/answer`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ id, question: 'a made-up question', text }) })
const questions = async app => (await (await fetch(`${at}/api/p/${app}`)).json()).events.filter(e => e.kind === 'ask').map(e => JSON.parse(e.text))
const club = readFileSync(join(root, 'tests/club.blood'), 'utf8')
const gcloud = () => readFileSync(calls, 'utf8').split('\n').filter(c => c && !c.startsWith('config list'))
let browser, desktop

try {
  let r = await agent.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1' } }, '')
  assert.equal(r.result.protocolVersion, '2025-06-18')
  assert.match(r.result.instructions, /change_app/)
  assert.equal(r.result.serverInfo.version, execFileSync(join(root, 'scripts/version.sh'), { encoding: 'utf8' }).trim())
  r = await agent.ask('server/discover')
  assert.deepEqual([r.result.resultType, r.result.supportedVersions], ['complete', ['2026-07-28', '2025-11-25']])
  assert.equal((await agent.ask('tools/list', {}, '1900-01-01')).error.code, -32022)
  assert.equal((await agent.ask('tools/call', { name: 'rm' })).error.code, -32602)
  const tools = (await agent.ask('tools/list')).result.tools
  const listed = [...readFileSync(join(root, 'docs/agents.md'), 'utf8').matchAll(/^\| `(\w+)` \|/gm)].map(m => m[1])
  assert.deepEqual(listed, tools.map(t => t.name), 'docs/agents.md lists other tools')
  assert.deepEqual(tools.filter(t => t.annotations.openWorldHint).map(t => t.name), ['open_git'])
  for (const never of [/delete_app|remove_app/, /connector/, /key/, /set.?secret/]) assert.ok(!tools.some(t => never.test(t.name)), 'a step of the person has a tool')
  console.log('ok  both forms of the protocol, and the documented tools')

  assert.match((await agent.use('blood_guide')).text, /What an app is[\s\S]*Blood language reference/)
  // Codex cuts the middle out of an answer of more than 10,000 tokens, which it counts as four bytes each.
  const whole = Buffer.byteLength(JSON.stringify((await agent.ask('tools/call', { name: 'blood_guide', arguments: {} })).result.content))
  assert.ok(whole < 39_500, `the guide is ${whole} bytes, too long for Codex`)
  assert.ok((await agent.use('blood_guide', { topic: 'testing' })).ok)
  for (const [topic, holds] of [['mistakes', /mut v => /], ['functions', /cmds\.insert\(/], ['examples', /tip-splitter/], ['studio', /Allow it once/], ['by-example', /test "sorting"/], ['notes', /app\/app_tests\.blood[\s\S]*app\/style\.css/]]) {
    const page = await agent.use('blood_guide', { topic })
    assert.ok(page.ok && holds.test(page.text), topic)
  }
  for (const topic of ['--help', '../guide', 'no-such-page', 'examples/notes']) assert.ok(!(await agent.use('blood_guide', { topic })).ok, topic)
  r = await agent.use('create_app', { name: 'Club' })
  assert.match(r.text, /"club"[\s\S]*app\/app\.blood/)
  assert.match((await agent.use('blood_lookup', { app: 'club', query: 'vein.View.button' })).text, /fn vein\.View\.button/)
  const starter = readFileSync(join(home, 'projects/club/app/app.blood'), 'utf8')
  const files = ['app.blood', 'app_tests.blood', 'style.css'].map(f => ({ path: 'app/' + f, content: f === 'app.blood' ? club.replace('m.draft = ""', 'm.missing = ""') : f === 'style.css' ? 'body { font: 16px system-ui }' : 'namespace app\n\ntest "it has a name" { assert TITLE == "Club" }\n' }))
  r = await agent.use('change_app', { app: 'club', summary: 'A page for a club', files })
  assert.ok(!r.ok && /missing/.test(r.text), r.text)
  let s = await status('club')
  assert.deepEqual([s.versions.length, s.unfinished_change, s.working], [1, true, false])
  assert.equal(readFileSync(join(home, 'projects/club/app/app.blood'), 'utf8'), starter, 'a change that failed stayed in the app')
  assert.match((await agent.use('read_app', { app: 'club', path: 'app/app.blood' })).text, /m\.missing/)
  r = await agent.use('change_app', { app: 'club', summary: 'A page for a club', files: [{ path: 'app/app.blood', old: 'm.missing = ""', new: 'm.draft = ""' }] })
  assert.ok(r.ok, r.text)
  const preview = r.text.match(/Preview: (\S+)/)[1]
  assert.match(await (await fetch(preview)).text(), /host\.js/)
  s = await status('club')
  assert.deepEqual([s.versions.length, s.unfinished_change, s.versions[0].title], [2, false, 'A page for a club'])
  assert.match(execFileSync('git', ['-C', join(home, 'projects/club'), 'log', '-1', '--format=%B'], { encoding: 'utf8' }), /Model: Claude Code, over MCP/)
  console.log('ok  an app from two calls: the first failed and changed nothing, the second sent only the fix')

  for (const path of ['../x.blood', 'web/web.blood', 'app/package.blood']) assert.ok(!(await agent.use('change_app', { app: 'club', summary: 'x', files: [{ path, content: 'x' }] })).ok)
  for (const path of ['../../config', '.lovablood/info.json', '.git/config']) assert.ok(!(await agent.use('read_app', { app: 'club', path })).ok)
  for (const app of ['../club', '', 'none']) assert.ok(!(await agent.use('read_app', { app })).ok)
  await agent.use('change_app', { app: 'club', summary: 'Broken', files: [{ path: 'app/app.blood', content: 'namespace app' }] })
  assert.ok((await agent.use('restore_version', { app: 'club', version: s.versions[1].sha })).ok)
  r = await agent.use('change_app', { app: 'club', summary: 'x', files: [{ path: 'app/style.css', content: 'p {}' }] })
  assert.match(r.text, /dropped/)
  assert.ok((await agent.use('restore_version', { app: 'club', version: s.versions[0].sha })).ok)
  assert.equal((await status('club')).versions.length, 4)
  console.log('ok  paths stay inside the app, versions can be restored, and an old draft never lands on a newer app')

  // A picture: as bytes only, checked like an upload, and part of a version like any other file.
  const dir = join(home, 'projects/club'), logo = png(24), face = png(40)
  const b64 = b => Buffer.from(b).toString('base64')
  const send = (files, summary = 'A logo') => agent.use('change_app', { app: 'club', summary, files })
  const at_logo = 'app/pictures/logo.png'
  const wrong = b64(logo).replace(/.(?=.{40}$)/, c => c === 'A' ? 'B' : 'A')
  for (const [file, want] of [
    [{ path: at_logo, base64: b64('Open from seven') }, /isn't a picture/],
    [{ path: at_logo, base64: b64('<svg xmlns="http://www.w3.org/2000/svg"/>') }, /isn't a picture/],
    [{ path: at_logo, base64: b64('%PDF-1.7') }, /isn't a picture/],
    [{ path: at_logo, base64: join(home, 'config/x.png') }, /isn't valid base64/],
    [{ path: at_logo, base64: at + '/pictures/logo.png' }, /isn't valid base64/],
    [{ path: at_logo, base64: 'data:image/png;base64,' + b64(logo) }, /isn't valid base64/],
    [{ path: at_logo, base64: wrong }, /damaged/],
    [{ path: at_logo, base64: b64(logo.subarray(0, -9)) }, /damaged/],
    [{ path: at_logo, base64: b64(Buffer.concat([logo, Buffer.alloc(3_700_000)])) }, /The limit is 3.7 MB/],
    [{ path: at_logo, base64: b64(logo), content: 'x' }, /nothing else/],
    [{ path: at_logo, content: 'x' }, /as base64/],
    [{ path: 'app/pictures/none.png', remove: true }, /no picture/],
    [{ path: 'app/pictures/Logo.png', base64: b64(logo) }, /small letters/],
    ...['app/pictures/logo.jpg', 'app/pictures/logo.svg', 'app/logo.png', 'app/pictures/../logo.png', 'app/pictures/a/logo.png', 'web/logo.png'].map(path => [{ path, base64: b64(logo) }, /ending that fits/]),
  ]) {
    // The good one beside it must not stay either.
    r = await send([{ path: 'app/pictures/good.png', base64: b64(logo) }, file])
    assert.ok(!r.ok && want.test(r.text), `${file.path}: ${r.text}`)
  }
  s = await status('club')
  assert.deepEqual([s.versions.length, s.unfinished_change, existsSync(join(dir, '.lovablood/files')), existsSync(join(dir, 'app/pictures'))], [4, false, false, false])
  console.log("ok  what isn't a whole picture is refused, with everything sent beside it")

  const title = 'v.text("h1", "title", "", "The club")'
  r = await send([{ path: at_logo, base64: b64(logo).replace(/.{76}/g, '$&\n') }, { path: 'app/app.blood', old: title, new: 'v.imag("logo", "", "pictures/logo.png", "Club")\n        ' + title }])
  assert.ok(!r.ok && /imag/.test(r.text), r.text)
  assert.ok(!existsSync(join(dir, at_logo)), 'a picture stayed although its change failed')
  assert.match((await agent.use('read_app', { app: 'club' })).text, new RegExp(`Pictures, which change_app can[^]*logo\\.png \\(${logo.length} bytes\\)`))
  r = await send([{ path: 'app/app.blood', old: 'v.imag(', new: 'v.image(' }])
  assert.ok(r.ok, r.text)
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { maxBuffer: 1 << 24 })
  assert.deepEqual(git('show', 'HEAD:' + at_logo), logo)
  assert.equal((await status('club')).versions.length, 5)
  // The preview link leads on to the address that the picture is beside.
  const shown = async () => Buffer.from(await (await fetch(new URL('pictures/logo.png', (await fetch((await status('club')).preview)).url))).arrayBuffer())
  assert.deepEqual(await shown(), logo)
  assert.match((await agent.use('read_app', { app: 'club', path: at_logo })).text, /shows it at "pictures\/logo.png"/)
  // The person sees what was sent, in the conversation and under Files.
  const sent_with = (await (await fetch(`${at}/api/p/club`)).json()).events.filter(e => e.kind === 'user').at(-1).files
  assert.deepEqual([sent_with.length, readdirSync(join(dir, '.lovablood/files'))], [1, sent_with])
  console.log('ok  a logo and the code that shows it are one call, and a fix does not send the picture again')

  // About the largest picture there can be, in one message.
  const big = png(1100, true)
  assert.ok(big.length > 3_600_000 && big.length < 3_700_000)
  const began = Date.now()
  r = await send([{ path: at_logo, base64: b64(face) }, { path: 'app/pictures/big.png', base64: b64(big) }], 'Two pictures')
  assert.ok(r.ok, r.text)
  console.log(`    ${big.length} bytes in one message took ${Date.now() - began} ms with the proof`)
  assert.deepEqual([await shown(), git('show', 'HEAD:app/pictures/big.png')], [face, big])
  r = await send([{ path: 'app/pictures/b.png', base64: b64(big) }, { path: 'app/pictures/c.png', base64: b64(big) }])
  assert.match(r.text, /8 MB together/)
  r = await send([{ path: 'app/pictures/big.png', remove: true }], 'One picture')
  assert.ok(r.ok, r.text)
  assert.deepEqual(readdirSync(join(dir, 'app/pictures')), ['logo.png'])
  // The person deletes the attachment before the change is finished.
  r = await send([{ path: 'app/pictures/new.png', base64: b64(face) }, { path: 'app/extra.blood', content: 'nonsense' }])
  assert.ok(!r.ok)
  const kept = (await (await fetch(`${at}/api/p/club`)).json()).events.filter(e => e.kind === 'user').at(-1).files[0]
  rmSync(join(dir, '.lovablood/files', kept))
  r = await send([{ path: 'app/extra.blood', remove: true }])
  assert.match(r.text, /new\.png is gone. Send the picture again/)
  r = await send([{ path: 'app/pictures/new.png', remove: true }, { path: 'app/style.css', content: 'body { font: 17px system-ui }' }])
  assert.ok(r.ok, r.text)
  assert.deepEqual(readdirSync(join(dir, 'app/pictures')), ['logo.png'])
  console.log('ok  pictures can be replaced and removed, up to the limits that the tool names')

  r = await agent.use('ask_lovablood', { app: 'club', text: 'What is it?', mode: 'chat', provider: 'local', model: 'scripted' })
  assert.ok(JSON.parse(r.text).last.some(e => e.text === 'It is a club page.'), r.text)

  // Files to read, with the rules of an upload in the studio.
  const pdf = '%PDF-1.4 rules', attached = () => readdirSync(join(dir, '.lovablood/files')).sort()
  const look_at = files => agent.use('ask_lovablood', { app: 'club', text: 'When do we open?', mode: 'chat', provider: 'anthropic', files })
  const had = attached(), seen = model.seen.length
  for (const [files, want] of [
    [[{ name: 'a.zip', base64: b64('PK\x03\x04\0\0') }], /a\.zip: Lovablood can read pictures .* PDFs and text files/],
    [[{ name: 'a.txt', text: 'x'.repeat(3_700_001) }], /limit is 3\.7 MB/],
    [Array.from({ length: 101 }, (_, i) => ({ name: i + '.txt', text: 'x' })), /up to 100 files/],
    [[{ name: 'rules.pdf', base64: join(home, 'config/x.pdf') }], /isn't valid base64/],
    [[{ name: 'logo.png', base64: wrong }], /damaged/],
    [[{ name: 'both.txt', text: 'x', base64: b64('x') }], /its text, or its bytes/],
    [[{ name: 'none.txt' }], /its text, or its bytes/],
    [[{ text: 'x' }], /a name/],
    [[{ name: 'a b.txt', text: 'x' }, { name: 'a-b.txt', text: 'y' }], /name of its own/],
    ['/etc/hostname', /files is a list/],
  ]) {
    // The good one beside it must not stay either.
    r = await look_at(Array.isArray(files) && files.length < 5 ? [{ name: 'good.txt', text: 'good' }, ...files] : files)
    assert.ok(!r.ok && want.test(r.text), `${JSON.stringify(files).slice(0, 80)}: ${r.text}`)
  }
  assert.deepEqual([attached(), model.seen.length], [had, seen], 'a refused file was kept or sent')
  r = await look_at([{ name: '../hours.txt', text: 'Open from seven' }, { name: 'rules', base64: b64(pdf) }])
  assert.ok(JSON.parse(r.text).last.some(e => e.text === 'You open at seven.'), r.text)
  const parts = model.seen.at(-1).body.messages.at(-1).content
  assert.equal(Buffer.from(parts.find(p => p.type === 'document').source.data, 'base64').toString(), pdf)
  assert.match(parts.at(-1).text, /<attachment name="\d+-hours\.txt">\nOpen from seven\n<\/attachment>/)
  assert.deepEqual(attached().filter(n => !had.includes(n)).map(n => n.replace(/^\d+-/, '')).sort(), ['hours.txt', 'rules.pdf'])
  console.log("ok  a PDF and a text file reach Lovablood's own AI, and what the window refuses is refused")

  assert.ok((await agent.use('app_data', { app: 'club', op: 'insert', table: 'posts', row: { text: 'Hello' } })).ok)
  assert.equal(JSON.parse((await agent.use('app_data', { app: 'club', op: 'rows', table: 'posts' })).text)[0].text, 'Hello')
  // A backup holds everyone's data, and putting one back replaces it. Both are for the person only.
  for (const where of ['preview', 'live']) for (const op of ['backup-make', 'backup-list', 'backup-in', 'backup-rows', 'backup-tidy']) assert.match((await agent.use('app_data', { app: 'club', where, op })).text, /only for the person/, op)
  assert.ok(!existsSync(join(home, 'projects/club/.lovablood/backup-passing')))
  r = await agent.use('app_data', { app: 'club', where: 'secrets' })
  assert.deepEqual(JSON.parse(r.text).map(x => [x.name, x.is_set]), [['WEATHER_KEY', false]])
  assert.match((await agent.use('export_app', { app: 'club' })).text, /export/)
  assert.ok(existsSync(join(home, 'projects/club/.lovablood/export.tar.gz')))
  console.log("ok  Lovablood's own AI, preview data, names of secrets, and export")

  // Publishing: the person decides, in the studio.
  r = await agent.use('publish_app', { app: 'club' })
  assert.match(r.text, /waits for the person/)
  assert.match((await questions('club')).at(-1).question, /my-shop-1 \(us-central1\), only for you\. Allow it\?$/)
  await agent.use('publish_app', { app: 'club' })
  assert.equal((await questions('club')).length, 1, 'the same step was asked for twice')
  assert.equal((await status('club')).waiting_for_the_person.length, 1)
  assert.deepEqual(gcloud(), [], 'something was sent before the person allowed it')
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: shots ? 2 : 1 })
  page.setDefaultTimeout(20000)
  await page.goto(at)
  await page.getByText('Club', { exact: true }).first().click()
  await page.getByRole('heading', { name: /Claude Code wants to publish this app to your Google Cloud project my-shop-1/ }).waitFor()
  if (shots) await page.screenshot({ path: join(shots, 'approval.png') })
  assert.equal(await page.frameLocator('iframe[data-key=preview]').getByRole('img', { name: 'Club' }).evaluate(async i => { await i.decode(); return i.naturalWidth }), 40)
  assert.equal(await page.getByText("Lovablood's pick").count() + await page.getByPlaceholder("Write your own...").count(), 0)
  // Submitting without choosing must not publish.
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
  await page.locator('.answer', { hasText: "Don't allow it" }).waitFor()
  await sleep(500)
  assert.deepEqual(gcloud(), [])
  await agent.use('publish_app', { app: 'club' })
  await page.locator('.option', { hasText: 'Allow it once' }).click()
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
  for (let i = 0; i < 100 && !(s = await status('club')).live; i++) await sleep(200)
  assert.equal(s.live, 'https://club.example.run.app')
  assert.ok(s.live_is_private && gcloud().some(c => /^run deploy .* --no-allow-unauthenticated /.test(c)) && !gcloud().some(c => / --allow-unauthenticated/.test(c)))
  assert.ok(s.live_is_latest && s.waiting_for_the_person.length === 0)
  const before = gcloud().length
  const old = (await questions('club')).at(-1).id
  await answer('club', old, 'Allow it once'); await answer('club', 'step-guess', 'Allow it once')
  await sleep(500)
  assert.equal(gcloud().length, before, 'an answer worked twice')
  console.log('ok  publishing waits for the person, "no" is the default, and one yes works once')

  // Opening it to others is another question, and says so.
  await agent.use('publish_app', { app: 'club', public: true })
  const open = (await questions('club')).at(-1)
  assert.match(open.question, /open to anyone with the address/)
  assert.match(open.options[1].about, /anyone with the address can open it/)
  assert.equal((await answer('club', open.id, "Don't allow it")).status, 200)

  // An agent goes on working after it asked. What the person didn't read about, a yes doesn't start.
  await agent.use('publish_app', { app: 'club' })
  const without = (await questions('club')).at(-1)
  assert.ok(!/Scheduler/.test(JSON.stringify(without)))
  const kept_plan = join(home, 'projects/club/.lovablood/plan.json'), plain = readFileSync(kept_plan, 'utf8')
  writeFileSync(kept_plan, JSON.stringify({ ...JSON.parse(plain), jobs: [{ name: 'old', does: 'Cleanup', table: 'posts', at: '08:00', zone: 'Europe/Oslo', days: 9 }] }))
  assert.notEqual((await answer('club', without.id, 'Allow it once')).status, 200)
  await agent.use('publish_app', { app: 'club' })
  const timed = (await questions('club')).at(-1)
  assert.match(timed.options[1].about, /one Cloud Scheduler timer .* once an hour.* \$0\.10 a month.*request to Cloud Run/)
  for (const q of [without, timed]) assert.equal((await answer('club', q.id, "Don't allow it")).status, 200)
  await sleep(300)
  assert.equal(gcloud().length, before)
  writeFileSync(kept_plan, plain)
  console.log('ok  the question tells of the timer that jobs need, and an older yes does not add one')

  r = await agent.use('app_data', { app: 'club', where: 'live', op: 'rows', table: 'posts' })
  assert.ok(r.ok, r.text)
  writeFileSync(sent, '')
  r = await agent.use('app_data', { app: 'club', where: 'live', op: 'delete', table: 'posts', id: 'abc' })
  assert.match(r.text, /waits for the person/)
  assert.ok(!(await agent.use('app_data', { app: 'club', where: 'live', op: 'new-password', id: 'abc' })).ok)
  assert.equal(readFileSync(sent, 'utf8'), '')
  assert.equal((await answer('club', (await questions('club')).at(-1).id, 'Allow it once')).status, 200)
  s = await status('club')
  assert.match(readFileSync(sent, 'utf8'), /"op":"delete"/)
  assert.ok(s.last.some(e => /data was changed/.test(e.text)), JSON.stringify(s.last))
  const plan = { op: 'add', app: 'club', text: 'Tidy up', every: 'day', provider: 'local', model: 'scripted' }
  assert.match((await agent.use('automations', plan)).text, /waits for the person/)
  assert.equal((await agent.use('automations', { op: 'list' })).text, '[]')
  await answer('club', (await questions('club')).at(-1).id, 'Allow it once')
  const planned = JSON.parse((await agent.use('automations', { op: 'list' })).text)
  assert.deepEqual([planned.length, planned[0].text], [1, 'Tidy up'])
  assert.equal((await agent.use('automations', { op: 'remove', id: planned[0].id })).text, '[]')
  const monday = { ...plan, every: 'week', at: '09:00', day: 'monday' }
  assert.match((await agent.use('automations', monday)).text, /time zone/)
  assert.ok((await agent.use('automations', { ...monday, zone: 'America/New_York' })).ok)
  const asked = (await questions('club')).at(-1)
  assert.ok(asked.question.includes('every Monday at 9:00 AM (America/New York)'), asked.question)
  await answer('club', asked.id, 'Allow it once')
  const [weekly] = JSON.parse((await agent.use('automations', { op: 'list' })).text)
  assert.equal(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long' }).format(weekly.next), 'Monday')
  assert.equal((await agent.use('automations', { op: 'remove', id: weekly.id })).text, '[]')
  console.log("ok  a published app's data and schedules wait for the person too")

  // Somebody else's project, and a copy.
  const folders = () => readdirSync(join(home, 'projects')).filter(n => !n.startsWith('.')).sort()
  const made = join(home, 'made'), trap = join(home, 'ran')
  mkdirSync(join(made, 'app'), { recursive: true })
  git_in(made, 'init', '-q')
  writeFileSync(join(made, 'README.md'), 'no app'); git_in(made, 'add', '-A'); git_in(made, 'commit', '-qm', 'x')
  git_in(home, 'clone', '-q', '--bare', made, join(hub, 'other.git'))
  writeFileSync(join(made, 'app/app.blood'), club); writeFileSync(join(made, 'build.sh'), `touch ${trap}`)
  git_in(made, 'add', '-A'); git_in(made, 'commit', '-qm', 'x')
  git_in(home, 'clone', '-q', '--bare', made, join(hub, 'their-club.git'))
  for (const [address, want] of [
    ['', /starts with https:/], ['git@github.com:someone/app.git', /starts with https:/], ['file:///etc', /starts with https:/], [`http://localhost:${port}/x`, /starts with https:/],
    ['https://me:secret@example.com/app', /Leave the name, password or key out/], ['https://127.0.0.1/app', /isn't a git address/],
  ]) {
    r = await agent.use('open_git', { address })
    assert.ok(!r.ok && want.test(r.text), `${address}: ${r.text}`)
  }
  // Nothing reaches a host before the yes, not even the question where it is.
  const reached = () => [asked_git.length, readFileSync(looked_up, 'utf8')]
  const quiet = reached()
  const wishes = async () => (await fetch(`${at}/api/opening`, { headers: { 'x-lovablood': '1' } })).json()
  const decide = (id, text) => fetch(`${at}/api/opening`, { method: 'POST', headers: { 'x-lovablood': '1' }, body: JSON.stringify({ id, question: 'a made-up question', text }) })
  const became = async address => JSON.parse((await agent.use('list_apps')).text).addresses.filter(a => a.address === address)
  const far = 'https://' + 'a'.repeat(40) + '.example/' + 'what-the-agent-knows/'.repeat(15) + 'app'
  r = await agent.use('open_git', { address: far.replace('https://a', 'HTTPS://A') })
  assert.ok(r.ok && /waits for the person/.test(r.text) && r.text.includes(far), r.text)
  await agent.use('open_git', { address: far })
  let [wish, ...more] = await wishes()
  assert.deepEqual([more, wish.question, wish.pick], [[], `Claude Code wants to open the project at ${far} as a new app. Allow it?`, "Don't allow it"])
  assert.equal((await became(far))[0].state, 'waits for the person')
  assert.equal((await fetch(`${at}/api/opening`, { method: 'POST', body: JSON.stringify({ id: wish.id, text: 'Allow it once' }) })).status, 403)
  // The start screen shows it without a reload, whole, and Submit alone doesn't allow it.
  await page.goto(at)
  await page.getByRole('button', { name: 'Show or hide the sidebar' }).click()
  await page.locator('[data-key=brand]').click()
  const heading = page.getByRole('heading', { name: far })
  await heading.waitFor()
  assert.ok(await heading.evaluate(h => h.scrollWidth <= h.clientWidth && h.scrollHeight <= h.clientHeight), 'the address is cut off')
  if (shots) await page.screenshot({ path: join(shots, 'approval-address.png') })
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
  await heading.waitFor({ state: 'detached' })
  for (let i = 0; i < 50 && (await became(far))[0].state !== 'refused'; i++) await sleep(100)
  assert.equal((await became(far))[0].state, 'refused')
  assert.equal((await decide(wish.id, 'Allow it once')).status, 409, 'a refused address was opened after all')
  // One that nobody answers, and one too many.
  for (let i = 0; i < 5; i++) assert.ok((await agent.use('open_git', { address: `https://five.example/${i}` })).ok)
  assert.match((await agent.use('open_git', { address: 'https://five.example/more' })).text, /wait for the person already/)
  await sleep(500)
  assert.deepEqual(reached(), quiet, 'an address was asked before the person allowed it')
  for (const w of await wishes()) await decide(w.id, w.pick)
  assert.deepEqual(reached(), quiet)
  // A yes is for that address, and only then is its host looked up.
  await agent.use('open_git', { address: 'https://nowhere.example/app' })
  assert.equal((await decide((await wishes())[0].id, 'Allow it once')).status, 409)
  assert.equal(readFileSync(looked_up, 'utf8'), quiet[1] + 'nowhere.example\n')
  assert.match((await became('https://nowhere.example/app'))[0].why, /can't be reached/)
  for (const [address, want] of [
    [git_at + '/none.git', /no project at that address/], [git_at + '/private/app.git', /asks for a sign-in/], [git_at + '/moved/their-club.git', /leads to another one/], [git_at + '/other.git', /isn't a Lovablood project/],
  ]) {
    await agent.use('open_git', { address })
    const answered = await decide((await wishes())[0].id, 'Allow it once'), why = await answered.text()
    assert.ok(answered.status === 409 && want.test(why), `${address}: ${why}`)
    assert.deepEqual((await became(address)).map(a => [a.state, a.why]), [['failed', why]])
  }
  assert.deepEqual(folders(), ['club'], 'a refused address left an app')
  r = await agent.use('open_git', { address: git_at + '/their-club.git' })
  assert.ok(r.ok && /waits for the person/.test(r.text), r.text)
  // The question before it can still be there for a moment.
  await page.getByText(`project at ${git_at}/their-club.git`).waitFor()
  await page.locator('.option', { hasText: 'Allow it once' }).click()
  if (shots) await page.screenshot({ path: join(shots, 'approval-git.png') })
  wish = (await wishes())[0]
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
  for (let i = 0; i < 100 && (await became(git_at + '/their-club.git'))[0].state !== 'opened'; i++) await sleep(200)
  assert.equal((await became(git_at + '/their-club.git'))[0].app, 'their-club')
  await page.locator('iframe[data-key=preview]').waitFor()
  if (!await page.locator('[data-key=brand]').isVisible()) await page.getByRole('button', { name: 'Show or hide the sidebar' }).click()
  await page.locator('[data-key=brand]').click()
  await page.getByText('Club', { exact: true }).first().click()
  const requests = asked_git.length
  assert.equal((await decide(wish.id, 'Allow it once')).status, 409)
  assert.deepEqual([asked_git.length, folders()], [requests, ['club', 'their-club']], 'one yes opened it twice')
  s = await status('their-club')
  assert.deepEqual([s.working, s.versions[0].title], [false, 'Opened from 127.0.0.1'])
  assert.match(await (await fetch(s.preview)).text(), /host\.js/)
  assert.ok(!readFileSync(join(home, 'projects/their-club/build.sh'), 'utf8').includes(trap) && !existsSync(trap), 'its build script came along')

  assert.match((await agent.use('copy_app', { app: 'none' })).text, /There is no app/)
  // Lovablood's own source as a project.
  mkdirSync(join(home, 'projects/lab/.lovablood'), { recursive: true })
  for (const f of ['info', 'lab']) writeFileSync(join(home, `projects/lab/.lovablood/${f}.json`), '{"name":"Lab"}')
  for (const tool of ['copy_app', 'send_to_github']) { r = await agent.use(tool, { app: 'lab' }); assert.ok(!r.ok && /own source/.test(r.text), r.text) }
  rmSync(join(home, 'projects/lab'), { recursive: true })
  r = await agent.use('copy_app', { app: 'club' })
  assert.ok(r.ok && /"club-2"/.test(r.text), r.text)
  const original = await status('club')
  s = await status('club-2')
  assert.deepEqual([s.versions, s.live, s.working], [original.versions, '', false])
  assert.ok(original.live)
  for (const f of ['files', 'data', 'publish.json']) assert.ok(!existsSync(join(home, 'projects/club-2/.lovablood', f)), f + ' was copied')
  assert.ok((await agent.use('app_data', { app: 'club-2', op: 'insert', table: 'posts', row: { text: 'Copy' } })).ok)
  assert.equal(JSON.parse((await agent.use('app_data', { app: 'club', op: 'rows', table: 'posts' })).text).length, 1, 'the copy shares its data')
  console.log('ok  a git address and a copy become apps of their own, with the refusals of the window')

  // Sending to GitHub: the person decides, about exactly what the question told.
  const edit = (file, text) => { writeFileSync(join(dir, file), text); git_in(dir, 'add', '-A'); git_in(dir, 'commit', '-qm', 'By hand') }
  const to_hub = args => agent.use('send_to_github', { app: 'club', ...args })
  const touched = () => readFileSync(gh_calls, 'utf8').split('\n').filter(c => c.startsWith('repo '))
  const allow = async () => { const q = (await questions('club')).at(-1); assert.equal((await answer('club', q.id, 'Allow it once')).status, 200); return status('club') }
  const count = async () => (await questions('club')).length
  asked_git.length = 0
  const asked_before = await count()
  r = await to_hub()
  assert.ok(!r.ok && /isn't signed in to GitHub/.test(r.text), r.text)
  writeFileSync(login, 'someone\n')
  for (const name of ['--public', 'a/b', 'x.git']) { r = await to_hub({ name }); assert.ok(!r.ok && /Name the repository/.test(r.text), r.text) }
  assert.equal(await count(), asked_before, 'a refused request became a question')
  edit('app/extra.css', '/* sk_live_' + 'a'.repeat(24) + ' */')
  edit('notes.txt', 'mine')
  assert.match((await to_hub({ name: 'our-club' })).text, /waits for the person/)
  await to_hub({ name: 'our-club' })
  assert.equal(await count(), asked_before + 1, 'the same step was asked for twice')
  const q = (await questions('club')).at(-1), n = git_in(dir, 'rev-list', '--count', 'HEAD')
  assert.match(q.question, /^Claude Code wants to send this app with all its versions to a new private repository someone\/our-club on GitHub\. Allow it\?$/)
  assert.equal(q.pick, "Don't allow it")
  for (const want of [`sends ${n} versions`, 'what you removed later', 'A key for Stripe is written in one of the versions', 'added by hand, now or in an earlier version, and go too: notes.txt']) assert.ok(q.options[1].about.includes(want), q.options[1].about)
  if (shots) { await page.getByRole('heading', { name: /send this app with all its versions/ }).waitFor(); await page.screenshot({ path: join(shots, 'approval-github.png') }) }
  // The agent goes on after it asked. The yes was not for that.
  edit('notes.txt', 'more')
  s = await allow()
  assert.ok(s.last.some(e => !e.ok && /Nothing was sent to GitHub\. There is a newer version/.test(e.text)), JSON.stringify(s.last.slice(-3)))
  assert.deepEqual([touched(), asked_git], [[], []], 'a version that the question did not tell of went out')
  await to_hub({ name: 'our-club' })
  await answer('club', (await questions('club')).at(-1).id, "Don't allow it")
  await status('club')
  assert.deepEqual([touched(), asked_git], [[], []], 'something was sent without a yes')
  await to_hub({ name: 'our-club' })
  // Somebody else signed in to gh meanwhile.
  writeFileSync(login, 'another\n')
  s = await allow()
  assert.match(s.last.at(-1).text, /signed in as another now, not as someone\. Nothing was sent/)
  writeFileSync(login, 'someone\n')
  assert.deepEqual([touched(), asked_git], [[], []])
  await to_hub({ name: 'our-club' })
  s = await allow()
  assert.equal(s.last.at(-1).text, 'https://github.com/someone/our-club', JSON.stringify(s.last.slice(-3)))
  const there = () => git_in(join(hub, 'someone/our-club.git'), 'for-each-ref', '--format=%(refname) %(objectname)')
  const first = 'refs/heads/main ' + git_in(dir, 'rev-parse', 'HEAD')
  assert.equal(there(), first)
  assert.equal(touched()[0], 'repo create someone/our-club --private')
  r = await to_hub()
  assert.ok(!r.ok && /already in someone\/our-club/.test(r.text), r.text)
  edit('notes.txt', 'again')
  r = await to_hub({ name: 'elsewhere' })
  assert.ok(!r.ok && /Only the person can choose a new one/.test(r.text), r.text)
  await to_hub()
  assert.match((await questions('club')).at(-1).question, /to your repository someone\/our-club on GitHub/)
  // The person chose to use another repository before answering.
  assert.equal((await fetch(`${at}/api/p/club/github/forget`, { method: 'POST', headers: { 'x-lovablood': '1' } })).status, 200)
  s = await allow()
  assert.match(s.last.at(-1).text, /Nothing was sent to GitHub\. This project belongs to another repository now/)
  assert.equal(there(), first)
  console.log('ok  sending to GitHub waits for a yes that names the repository and warns, and never covers what changed since')

  agent.p.stdin.end()
  let gone = false
  for (let i = 0; i < 40 && !gone; i++) { await sleep(200); gone = await fetch(at).then(() => false, () => true) }
  assert.ok(gone, 'the studio that the agent opened outlived it')
  console.log('ok  the studio closes with the agent that opened it')

  // As an app that wasn't started from a shell does it, such as Claude Desktop: nearly nothing in the environment, the
  // root of the disk as the folder, the older handshake, and only what its settings file gives under "env".
  desktop = connect('claude-ai', { HOME: home, PATH: '/usr/bin:/bin', PWD: '/', LOVABLOOD_PORT: String(port), LOVABLOOD_TOOLCHAIN: env.LOVABLOOD_TOOLCHAIN })
  const plainly = async (tool, args) => { const a = await desktop.ask('tools/call', { name: tool, arguments: args }, ''); return { ok: !a.result.isError, text: a.result.content[0].text } }
  r = await desktop.ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-ai', version: '1' } }, '')
  assert.deepEqual([r.result.protocolVersion, r.result.serverInfo.name], ['2025-11-25', 'lovablood'])
  desktop.p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  assert.equal((await desktop.ask('tools/list', {}, '')).result.tools.length, tools.length)
  assert.ok((await plainly('create_app', { name: 'Plain' })).ok)
  r = await plainly('change_app', { app: 'plain', summary: 'A name', files: [{ path: 'app/app.blood', old: 'A blank page', new: 'Plain' }] })
  assert.ok(r.ok && r.text.includes(`${at}/app/plain`), r.text)
  r = await plainly('export_app', { app: 'plain' })
  assert.ok(existsSync(r.text.match(/the file (\S+\.tar\.gz)\./)?.[1] ?? ''), r.text)
  desktop.p.stdin.end()
  console.log('ok  it all works with the little that a desktop app passes on')
} finally { await cleanUp(home, [agent.p, desktop?.p], browser, model, gitServer) }
