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
let picker, count = 0, fromStudio = false

const keysOf = node => {
  const keys = []
  for (let n = node.closest('[data-key]'); n && root.contains(n); n = n.parentElement?.closest('[data-key]')) keys.unshift(n.dataset.key)
  return keys
}
const oneLine = text => (text ?? '').trim().replace(/\s+/g, ' ').slice(0, TEXT_MAX)
/** What the studio's fields need to change one element without a model. The look that is being tried isn't its own yet. */
function detailsOf(node) {
  const tried = document.getElementById('vein-look')
  if (tried) tried.disabled = true
  const s = getComputedStyle(node), classes = [...node.classList]
  // In the order of LOOKS in studio/look.blood.
  const look = [s.color, s.backgroundColor, s.fontSize, s.paddingTop, s.paddingLeft, s.borderTopLeftRadius]
  if (tried) tried.disabled = false
  const same = classes.length ? root.querySelectorAll(classes.map(name => '.' + CSS.escape(name)).join('')).length : 0
  return { raw: node.childElementCount ? '' : node.textContent, class: classes.join(' '), same, look }
}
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
  if (data === 'veintap:off') (await picker)?.deactivate()
  if (data === 'veintap:pick') {
    window.focus()
    const it = await picker
    fromStudio = true
    it?.activate()
  }
  if (data === 'veintap:comment') {
    window.focus()
    const it = await picker
    fromStudio = true
    // A second call to comment would stop it.
    it?.deactivate()
    it?.comment()
  }
})

// Screen readers keep the arrow keys for reading, except in an application. So the app is one while someone selects in it.
// The page around it is one too: when the focus comes from the studio straight to an application, Orca takes that for a new
// page and may go on reading. To something inside an application it gives the arrow keys.
const OWN = ['role', 'aria-label', 'tabindex', 'style']
addEventListener('veintap:activated', () => {
  document.body.setAttribute('role', 'application')
  document.body.setAttribute('aria-label', 'Selecting in the app')
  root.setAttribute('role', 'application')
  root.setAttribute('aria-label', 'Up and down go out and in, left and right go along, Control and C select, Enter comments, Escape stops')
  root.tabIndex = -1
  root.style.outline = 'none'
  // The keyboard is on the frame then, and has to be inside for a screen reader to notice.
  if (fromStudio) root.focus({ preventScroll: true })
  fromStudio = false
})
addEventListener('veintap:deactivated', async () => {
  const it = await picker
  // What was copied last is told first, and starting to comment stops the picker for a moment.
  setTimeout(() => {
    if (it?.isActive()) return
    for (const name of OWN) root.removeAttribute(name)
    for (const name of ['role', 'aria-label']) document.body.removeAttribute(name)
    tell('unpick')
  }, 50)
})

/** What was copied, as the server can find it. A drag over everything takes what is around the app, which has no key:
 *  then it is about the app's outermost elements. */
const nodesOf = elements => elements.flatMap(({ element }) => keysOf(element).length ? [element]
  : [...element.querySelectorAll('[data-key]')].filter(node => root.contains(node) && keysOf(node).length === 1))

const told = node => ({ ...spotOf(node), text: oneLine(node.innerText ?? node.textContent) })

// What was copied also goes along with the next request, and its comments into the box for it.
addEventListener('veintap:copied', async ({ detail }) => {
  const list = detail.comments.length ? detail.comments : [{ text: '', elements: detail.elements }]
  const found = list.map(({ text, elements }) => ({ text, nodes: nodesOf(elements) })).filter(({ nodes }) => nodes.length)
  const notes = found.map(({ text, nodes }) => ({ text, spots: nodes.map(told) })), all = found.flatMap(({ nodes }) => nodes)
  if (notes.length) tell('pick', { notes, going: (await picker).isActive(), ...all.length === 1 && { one: detailsOf(all[0]) } })
})
