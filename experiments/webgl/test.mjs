// Drives the built experiment in a real browser: drags the cube, presses a key, checks the canvas
// (and its WebGL context) survives the redraw, and checks the WebGL2-unavailable message.
// Needs Playwright (same as tests/*.mjs) or PLAYWRIGHT_MODULE pointing at playwright-core, and
// optionally CHROME for the browser executable.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
if (!existsSync(join(here, 'dist', 'public', 'app.wasm'))) {
  console.error('No build found. Run: sh experiments/webgl/build.sh')
  process.exit(1)
}
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const port = 20000 + Math.floor(Math.random() * 12000)
const server = spawn(process.execPath, [join(here, 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] })
await new Promise((done, fail) => {
  let out = ''
  server.stdout.on('data', chunk => { out += chunk; if (out.includes(`http://127.0.0.1:${port}`)) done() })
  server.on('exit', code => fail(new Error(`server exited ${code}`)))
})
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 850 } })
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForFunction(() => {
    const c = document.querySelector('canvas')
    return c && c.width > 300 && c.height > 100 && !document.querySelector('.fallback')
  })
  await page.evaluate(() => {
    window.__scene = document.querySelector('canvas')
    window.__sceneCtx = window.__scene.getContext('webgl2')
  })
  assert.ok(await page.evaluate(() => window.__sceneCtx instanceof WebGL2RenderingContext), 'WebGL2 context was not created')
  const shot = async () => await page.locator('canvas').screenshot()
  const start = await shot()
  assert.ok(start.length > 1000, 'the first frame looks empty')

  // Mouse drag turns the cube.
  const box = await page.locator('canvas').boundingBox()
  const x = box.x + box.width * 0.5, y = box.y + box.height * 0.5
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 120, y + 70, { steps: 12 })
  await page.mouse.up()
  await page.waitForTimeout(80)
  const dragged = await shot()
  assert.ok(!start.equals(dragged), 'the picture did not change after a mouse drag')
  assert.ok(await page.evaluate(() => window.__scene === document.querySelector('canvas') && window.__scene.isConnected), 'the canvas was replaced by the redraw')
  assert.ok(await page.evaluate(() => window.__scene.getContext('webgl2') === window.__sceneCtx), 'the WebGL context was replaced by the redraw')

  // A key also turns it.
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(80)
  const keyed = await shot()
  assert.ok(!dragged.equals(keyed), 'the picture did not change after a key')

  // Reset restores the starting view.
  await page.getByRole('button', { name: 'Reset view' }).click()
  await page.waitForTimeout(80)
  const reset = await shot()
  assert.ok(!keyed.equals(reset), 'Reset view did not repaint')

  // A touch drag turns it too (CDP touch events become pointer events in Chromium).
  const touchPage = await browser.newPage({ viewport: { width: 1100, height: 850 }, hasTouch: true })
  touchPage.on('pageerror', e => errors.push(String(e)))
  touchPage.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await touchPage.goto(`http://127.0.0.1:${port}/`)
  await touchPage.waitForFunction(() => {
    const c = document.querySelector('canvas')
    return c && c.width > 300 && !document.querySelector('.fallback')
  })
  const touchStart = await touchPage.locator('canvas').screenshot()
  const tbox = await touchPage.locator('canvas').boundingBox()
  const tx = tbox.x + tbox.width * 0.5, ty = tbox.y + tbox.height * 0.5
  const cdp = await touchPage.context().newCDPSession(touchPage)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty, id: 1 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: tx + 110, y: ty + 60, id: 1 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await touchPage.waitForTimeout(100)
  const touchEnd = await touchPage.locator('canvas').screenshot()
  assert.ok(!touchStart.equals(touchEnd), 'the picture did not change after a touch drag')
  await touchPage.close()

  // Without WebGL2 the page says so and does not throw.
  const fallback = await browser.newPage({ viewport: { width: 1100, height: 850 } })
  fallback.on('pageerror', e => errors.push(String(e)))
  fallback.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await fallback.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      if (kind === 'webgl2') return null
      return original.call(this, kind, ...rest)
    }
  })
  await fallback.goto(`http://127.0.0.1:${port}/`)
  await fallback.getByText('This scene needs WebGL2, which this browser does not provide.').waitFor()
  assert.equal(await fallback.locator('canvas').count(), 1)
  assert.equal(errors.length, 0, `console/page errors: ${errors.join('; ')}`)
  console.log('ok  drag, touch, key, reset, canvas/context survival, WebGL2 fallback')
} finally {
  await browser.close()
  server.kill()
}
