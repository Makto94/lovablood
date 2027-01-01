// What scripts/measure.mjs writes down: where the requests really went, what they cost, and the report as JSON and
// as Markdown. The JSON has everything. The Markdown is made from it, except for the verdicts, which people write there.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

/// The providers' own addresses. Nothing else counts as a real provider, whatever it is called.
const REAL = { 'api.anthropic.com': 'Anthropic', 'api.openai.com': 'OpenAI', 'generativelanguage.googleapis.com': 'Google', 'openrouter.ai': 'OpenRouter' }
/// Programs that run models, by the port each has unless someone changes it.
const PROGRAMS = { 11434: 'Ollama', 1234: 'LM Studio', 8080: 'llama.cpp', 8000: 'vLLM' }

/// What answers at `address`: `real`, `here` (a model on this computer) or `stand-in`. Only the address decides, so nobody
/// can forget to say it. What isn't known counts as a stand-in, because the other mistake would be worse.
export function whereFrom(provider, address) {
  let u
  try { u = new URL(address) } catch { return { kind: 'stand-in', free: false, words: 'a stand-in, or a way that this script doesn\'t know' } }
  const here = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|host\.docker\.internal)$/.test(u.hostname)
  if (u.protocol === 'https:' && !u.port && REAL[u.hostname]) return { kind: 'real', free: false, words: `a real provider, ${REAL[u.hostname]}, at ${u.origin}` }
  if (here && provider === 'local' && PROGRAMS[u.port]) return { kind: 'here', free: true, words: `a model on this computer, at the usual address of ${PROGRAMS[u.port]}, ${u.origin}` }
  return { kind: 'stand-in', free: here, words: `a stand-in, or a server that this script doesn't know, at ${u.origin}` }
}
export const KIND = { real: 'real provider', here: 'model on this computer', 'stand-in': 'stand-in' }

/// The prices per million tokens, from the options or from a file with a date and a source for each model. Nothing without both main ones.
export function pricesFrom(options, model) {
  const given = { in: options['price-in'], out: options['price-out'], cached: options['price-cached'], written: options['price-written'] }
  let p = null
  if (options.prices) {
    const all = JSON.parse(readFileSync(options.prices, 'utf8'))
    const m = all.models?.[model]
    if (!m) throw new Error(`${options.prices} has no prices for ${model}.`)
    p = { ...m, source: m.source ?? options.prices, date: m.date ?? all.date }
    if (!p.date) throw new Error(`The prices for ${model} in ${options.prices} have no date.`)
  } else if (Object.values(given).some(v => v !== undefined)) p = { source: 'given on the command line', date: new Date().toLocaleDateString('sv') }
  if (!p) return null
  for (const k in given) if (given[k] !== undefined) p[k] = Number(given[k])
  for (const k of ['in', 'out', 'cached', 'written']) if (p[k] !== undefined && !(Number.isFinite(p[k]) && p[k] >= 0)) throw new Error(`The price "${k}" isn't a number.`)
  if (p.in === undefined || p.out === undefined) throw new Error('Give both --price-in and --price-out, in dollars per million tokens.')
  return p
}

/// What was used, in dollars, or null when nobody knows. What came from the cache counts in full without a price of its own.
/// Some providers charge more for what goes into the cache and don't say how much that was. Then all that is new counts as that.
export function costOf(s, p) {
  if (!p || !known(s)) return null
  const fresh = s.written ? p.in : Math.max(p.in, p.written ?? 0)
  return ((s.tokens_in - s.cached - s.written) * fresh + s.cached * (p.cached ?? p.in) + s.written * (p.written ?? p.in) + s.tokens_out * p.out) / 1e6
}
/// Whether the numbers are there at all. A provider that gives none for some answers leaves them too low.
export const known = s => s.answers > 0 && s.uncounted < s.answers
export const nothing = () => ({ answers: 0, uncounted: 0, retries: 0, tokens_in: 0, cached: 0, written: 0, tokens_out: 0, models: [] })
export function plus(a, b) {
  const out = { ...a, models: [...new Set([...a.models, ...b.models])] }
  for (const k of ['answers', 'uncounted', 'retries', 'tokens_in', 'cached', 'written', 'tokens_out']) out[k] += b[k]
  return out
}

export const dollars = c => c === null ? 'unknown' : `$${c.toFixed(c < 1 ? 3 : 2)}`
export const grouped = n => String(n).replace(/\B(?=(\d{3})+$)/g, ',')
export const clock = ms => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
const cell = s => String(s).replace(/\s+/g, ' ').replaceAll('|', '\\|').trim()
const NOT_YET = 'not judged yet'

const HEAD = ['Request', 'Who answered', 'Independent check', 'A person\'s verdict', 'Lovablood\'s own checks', 'Repairs', 'Retries', 'Time', 'Tokens in', 'From the cache', 'Tokens out', 'Cost', 'What went wrong', 'Project']
const CHECK = { works: 'works', "doesn't": 'doesn\'t work', unjudged: 'couldn\'t be judged', 'no app': 'no app' }

function row(r) {
  const s = r.spent, least = r.cut || s.uncounted > 0 ? 'at least ' : '', has = known(s)
  const n = k => has ? least + grouped(s[k]) : 'unknown'
  return [
    r.request, KIND[r.kind], CHECK[r.check.result] + (r.check.why && r.passed ? `: ${r.check.why}` : ''), r.verdict ? `${r.verdict.works ? 'yes' : 'no'}${r.verdict.words && `, ${r.verdict.words}`}` : r.passed ? NOT_YET : 'no app',
    r.passed ? 'passed' : 'not passed', r.repairs, s.retries, clock(r.ms), n('tokens_in'), n('cached'), n('tokens_out'), r.cost === null ? 'unknown' : least + dollars(r.cost), r.wrong, r.project,
  ]
}

/// What counts in the end for one app: a person's word before the check's.
export const final = r => r.verdict ? (r.verdict.works ? 'works' : "doesn't") : r.check.result

export function summary(run) {
  const done = run.rows, whole = done.filter(r => !r.budget), n = f => whole.filter(f).length, of = (k, many) => `${k} ${k === 1 ? 'app' : 'apps'} ${many}`
  const said = whole.filter(r => r.verdict).length, sum = done.reduce((a, r) => plus(a, r.spent), nothing())
  const costs = done.map(r => r.cost), cost = costs.length && !costs.includes(null) ? costs.reduce((a, b) => a + b, 0) : null, least = done.some(r => r.cut || r.spent.uncounted) ? 'at least ' : ''
  const out = [
    `**${n(r => final(r) === 'works')} of ${whole.length} do what was asked**, ${n(r => ["doesn't", 'no app'].includes(final(r)))} don't, and ${n(r => final(r) === 'unjudged')} couldn't be judged. ${said ? `A person judged ${said} of them, and that counts more than the independent check.` : 'This is what the independent checks found. No person has judged an app yet.'}`,
    `${n(r => r.passed)} of ${whole.length} passed Lovablood's own checks. That only means that an app compiles, passes the tests that the model wrote, and builds.`,
    `Together: ${known(sum) ? `${least}${grouped(sum.tokens_in)} tokens in, ${grouped(sum.cached)} of them from the cache, and ${grouped(sum.tokens_out)} out` : 'unknown tokens'}. Cost: ${cost === null ? 'unknown' : least + dollars(cost)}. Repairs: ${done.reduce((a, r) => a + r.repairs, 0)}. Requests sent again: ${sum.retries}.`,
  ]
  if (done.length > whole.length) out.push(`${of(done.length - whole.length, 'had to stop because the budget was used up')}, and count neither way.`)
  if (run.ended) out.push(run.ended)
  return out
}

export function markdown(run) {
  const p = run.prices, s = run.settings
  const facts = [
    ['Date', `${run.date}, ${run.started} to ${run.finished || 'not finished yet'}`],
    ['Who answered', run.where],
    ['Provider and model', `${run.label}, asked for \`${run.model}\`${run.models.length ? `, and the answers name ${run.models.map(m => `\`${m}\``).join(', ')}` : ''}`],
    ['Lovablood', `${run.lovablood.version}, built from ${run.lovablood.commit || 'an unknown commit'}. This script: ${run.script || 'unknown commit'}`],
    ['Blood', run.lovablood.blood],
    ['Computer that ran this script', run.machine],
    ['Settings', `${s.minutes} minutes at most for each app. Effort: ${s.effort || 'Lovablood\'s own choice'}. Budget: ${[s.budget && `${grouped(s.budget)} tokens`, s.dollars && `$${s.dollars}`].filter(Boolean).join(', ') || 'none'}`],
    ['Prices for a million tokens', p ? `$${p.in} in, $${p.out} out, ${p.cached === undefined ? 'what comes from the cache counted in full' : `$${p.cached} from the cache`}, ${p.written === undefined ? 'what goes into the cache counted like the rest' : `$${p.written} into the cache`}. ${p.date}, ${p.source}${run.provider === 'claude-code' ? '. Claude Code with a subscription isn\'t billed like this: it counts towards the plan' : ''}` : 'not given, so the cost is unknown'],
  ]
  if (run.note) facts.push(['Note', run.note])
  return `# ${run.date}, ${cell(run.model)} through ${run.label}

${run.kind === 'stand-in' ? '**This is not a real run.** A stand-in answered, or a server that the script doesn\'t know. It says nothing about a model.\n\n' : ''}| | |
|---|---|
${facts.map(f => `| ${f.map(cell).join(' | ')} |`).join('\n')}

| ${HEAD.join(' | ')} |
|${'---|'.repeat(HEAD.length)}
${run.rows.map(r => `| ${row(r).map(cell).join(' | ')} |\n`).join('')}
${summary(run).join('\n\n')}

Made by \`scripts/measure.mjs\`, format ${run.format}. The same with more detail is in the JSON file beside this one. [What the columns mean](../measure.md).
`
}

/// The verdicts that people wrote into the table, by project and request. Each is `yes` or `no`, and words if they like.
function verdicts(file) {
  const out = new Map()
  if (!existsSync(file)) return out
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const c = line.slice(2, -2).split(/(?<!\\) \| /)
    if (!line.startsWith('| ') || c.length !== HEAD.length) continue
    const m = c[3].trim().match(/^(yes|no)\b(?! app)[\s,.:]*(.*)$/i)
    if (m) out.set(`${c[13].trim()} ${c[0].trim()}`, { works: m[1].toLowerCase() === 'yes', words: m[2].replaceAll('\\|', '|') })
  }
  return out
}

const beside = file => file.replace(/\.md$/, '') + '.json'
const put = (file, text) => { writeFileSync(file + '.new', text); renameSync(file + '.new', file) }
/// Writes both files. What someone wrote into the column for verdicts meanwhile stays.
export function save(file, run) {
  const said = verdicts(file)
  for (const r of run.rows) r.verdict = said.get(`${r.project} ${r.request}`) ?? null
  put(beside(file), JSON.stringify(run, null, 2) + '\n')
  put(file, markdown(run))
}
export const load = file => JSON.parse(readFileSync(beside(file), 'utf8'))
export const taken = file => existsSync(file) || existsSync(beside(file))
