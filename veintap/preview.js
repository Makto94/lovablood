// Runs Veintap's picker in the preview, for the page around it. Only Lovablood's server gives this out, and
// only with a preview: nothing of it gets into an app, its export or what is published.
// The picker reads where an element is written from `data-veintap`. Here the server says it, from the keys of
// the element, and the attribute is only on the open page.
const root = document.getElementById('app')
const TEXT_MAX = 300
const AT_ONCE = 500
const tell = (vein, more) => parent.postMessage(JSON.stringify({ vein, ...more }), '*')
/** What the server said, by keys, or by keys and text where the text decides between two places. */
const known = new Map()
const asked = new Map()
let picker, count = 0

const keysOf = node => {
  const keys = []
  for (let n = node.closest('[data-key]'); n && root.contains(n); n = n.parentElement?.closest('[data-key]')) keys.unshift(n.dataset.key)
  return keys
}
const oneLine = text => (text ?? '').trim().replace(/\s+/g, ' ').slice(0, TEXT_MAX)
const spotOf = (node, keys = keysOf(node)) => ({ keys, tag: node.localName, text: oneLine(node.childElementCount ? '' : node.textContent) })

/** Writes on each element where it is written, and asks about those that are new. */
function label() {
  const fresh = []
  for (const node of root.querySelectorAll('[data-key]')) {
    const spot = spotOf(node), byKeys = JSON.stringify(spot.keys), byText = JSON.stringify([spot.keys, spot.text])
    const place = known.get(byKeys) ?? known.get(byText)
    if (place && node.getAttribute('data-veintap') !== place) node.setAttribute('data-veintap', place)
    if (place !== undefined || asked.has(byText)) continue
    asked.set(byText, 0)
    fresh.push({ spot, byKeys, byText })
  }
  for (let i = 0; i < fresh.length; i += AT_ONCE) {
    const some = fresh.slice(i, i + AT_ONCE)
    asked.set(++count, some)
    tell('marks', { text: JSON.stringify({ id: count, spots: some.map(one => one.spot) }) })
  }
}

/** The answer has a line for each element. One that begins with `=` holds only for this text. */
function answered(text) {
  const [id, ...places] = text.split('\n'), some = asked.get(Number(id))
  if (!some) return
  asked.delete(Number(id))
  some.forEach(({ byKeys, byText }, i) => {
    const place = places[i] ?? ''
    if (place.startsWith('=')) known.set(byText, place.slice(1))
    else known.set(byKeys, place)
  })
  label()
}

function start() {
  picker ??= import('./veintap.js').then(it => it.ready)
  // Each new drawing of the app takes the attributes away.
  new MutationObserver(label).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-key', 'data-veintap'] })
  label()
}

addEventListener('message', async ({ source, data }) => {
  if (source !== parent || parent === window || typeof data !== 'string') return
  if (data === 'veintap:on' && !picker) start()
  if (data.startsWith('marks:')) answered(data.slice(6))
  if (data === 'veintap:pick') { window.focus(); (await picker)?.activate() }
  if (data === 'veintap:comment') {
    window.focus()
    const it = await picker
    // A second call to comment would stop it.
    it?.deactivate()
    it?.comment()
  }
})

/** What was copied, as the server can find it. A drag over everything takes what is around the app, which has no key:
 *  then it is about the app's outermost elements. */
const spotsOf = elements => elements.flatMap(({ element }) => keysOf(element).length ? [element]
  : [...element.querySelectorAll('[data-key]')].filter(node => root.contains(node) && keysOf(node).length === 1))
  .map(node => ({ ...spotOf(node), text: oneLine(node.innerText ?? node.textContent) }))

// What was copied also goes along with the next request, and its comments into the box for it.
addEventListener('veintap:copied', async ({ detail }) => {
  const list = detail.comments.length ? detail.comments : [{ text: '', elements: detail.elements }]
  const notes = list.map(({ text, elements }) => ({ text, spots: spotsOf(elements) })).filter(({ spots }) => spots.length)
  if (notes.length) tell('pick', { notes, going: (await picker).isActive() })
})
