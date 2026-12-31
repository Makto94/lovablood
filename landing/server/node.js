// The server next to the site as a plain Node program, for Cloud Run or any other computer. Node 20 or newer.
//   PORT=8080 node node.js
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import app from './api/index.js'

const server = createServer(async (req, res) => {
  try {
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req)
    const url = new URL('http://localhost')
    const at = req.url.indexOf('?')
    // Set apart, because "//somewhere" would be read as another host.
    url.pathname = at < 0 ? req.url : req.url.slice(0, at)
    url.search = at < 0 ? '' : req.url.slice(at)
    const r = await app.fetch(new Request(url, { method: req.method, headers: new Headers(Object.entries(req.headers).map(([k, v]) => [k, String(v)])), body, duplex: 'half' }))
    const headers = Object.fromEntries(r.headers)
    // What came from the site is already unpacked.
    for (const h of ['content-encoding', 'content-length', 'transfer-encoding', 'connection']) delete headers[h]
    res.writeHead(r.status, headers)
    res.end(Buffer.from(await r.arrayBuffer()))
  } catch (e) {
    console.error(e)
    if (!res.headersSent) res.writeHead(400, { 'content-type': 'application/json' })
    res.end('{"error":{"code":"BAD_REQUEST","message":"That request can\'t be read."}}')
  }
})
server.requestTimeout = 15_000
server.listen(process.env.PORT ?? 8080, () => console.log(`Listening on ${server.address().port}`))
process.on('SIGTERM', () => server.close())
