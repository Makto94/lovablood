// node check.mjs mark APP_FILE               writes each element's own line and column into a copy of the app
// node check.mjs compare HTML_FILE PLACE DIR asks PLACE about every element in the HTML, and compares
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'

const [job, file, place, dir] = process.argv.slice(2)
if (job === 'mark') {
  const text = fs.readFileSync(file, 'utf8')
  const calls = /\bv\.(el|text|press|form|dialog|popup|button|hold|toggle|link|image|field|area|select|files|voice|status|frame)\(/g
  let count = 0
  // `aria` sets an attribute on the next element, and nothing in the app reads this one.
  fs.writeFileSync(file, text.split('\n').map((line, i) => line.replace(calls, (call, _, at) => {
    count++
    return `v.aria("truth", "${i + 1}:${[...line.slice(0, at)].length + 1}"); ${call}`
  })).join('\n'))
  console.log(`marked ${count} calls`)
} else {
  const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }
  const plain = s => s.replace(/&(amp|lt|gt|quot|#39);/g, e => entities[e])
  const seen = new Map(), open = []
  let drawn = 0
  for (const [, end, tag, attrs, own] of fs.readFileSync(file, 'utf8').matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>/g)) {
    if (end) { if (open.pop()?.tag !== tag) throw new Error(`</${tag}> closes nothing`); continue }
    const key = attrs.match(/ data-key="([^"]*)"/)?.[1], truth = attrs.match(/ aria-truth="([^"]*)"/)?.[1]
    open.push({ tag, key: key === undefined ? undefined : plain(key) })
    if (truth) {
      drawn++
      const chain = open.flatMap(n => n.key === undefined ? [] : [n.key]).join('\t')
      if (!seen.has(chain)) seen.set(chain, new Set())
      seen.get(chain).add(truth)
    }
    if (own || ['input', 'img', 'br', 'hr'].includes(tag)) open.pop()
  }
  const chains = [...seen.keys()]
  const { stdout, status, stderr } = spawnSync(place, [dir, '--many'], { input: chains.join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 26 })
  if (status) throw new Error(stderr)
  const answers = stdout.trimEnd().split('\n')
  if (answers.length !== chains.length) throw new Error(`${answers.length} answers for ${chains.length} elements`)
  let exact = 0, several = 0
  const wrong = [], lines = new Set()
  chains.forEach((chain, i) => {
    const [places, missing] = answers[i].split(' '), got = places.split(','), truths = [...seen.get(chain)]
    truths.forEach(t => lines.add(t))
    if (missing !== '0' || !truths.every(t => got.includes(t))) wrong.push(`${chain.replaceAll('\t', ' > ')}: ${truths} but got ${answers[i]}`)
    else if (got.length === 1) exact++
    else several++
  })
  console.log(`${drawn} elements drawn by ${lines.size} calls, with ${chains.length} different chains of keys`)
  console.log(`${exact} exact, ${several} with more than one place, ${wrong.length} wrong`)
  if (wrong.length) { console.log(wrong.slice(0, 20).join('\n')); process.exit(1) }
  if (chains.length < 100) { console.log('Too few elements to mean anything'); process.exit(1) }
}
