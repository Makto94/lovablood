// Google Cloud Storage and the metadata server, as much of them as a published app uses.
// In the Lab: never, because it is a part of other suites
import { createServer } from 'node:http'

// A bucket with the one promise that everything rests on: with ifGenerationMatch=0, a name is made once.
export async function fakeBucket(TOKEN = 'token-of-the-server') {
  const blobs = new Map(), state = { blobs, loseNext: false, down: false }
  const bucket = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const u = new URL(req.url, 'http://x'), say = (status, body = '') => res.writeHead(status, { 'content-type': 'application/json' }).end(body)
    if (u.pathname.startsWith('/computeMetadata/')) return req.headers['metadata-flavor'] === 'Google' ? say(200, JSON.stringify({ access_token: TOKEN, expires_in: 3600 })) : say(403)
    if (req.headers.authorization !== 'Bearer ' + TOKEN) return say(401)
    if (state.down) return say(503)
    const list = u.pathname.match(/^\/storage\/v1\/b\/[^/]+\/o$/), one = u.pathname.match(/^\/storage\/v1\/b\/[^/]+\/o\/([^/]+)$/)
    if (u.pathname.startsWith('/upload/')) {
      const name = u.searchParams.get('name')
      if (u.searchParams.get('ifGenerationMatch') !== '0') return say(400)
      if (blobs.has(name)) return say(412)
      blobs.set(name, Buffer.concat(chunks))
      await state.onPut?.(name)
      // It was kept, but the server never hears so.
      if (state.loseNext) { state.loseNext = false; return res.destroy() }
      return say(200, '{}')
    }
    if (list) {
      // Two names at a time, so that later pages are read too.
      const all = [...blobs.keys()].filter(n => n.startsWith(u.searchParams.get('prefix'))).sort(), from = Number(u.searchParams.get('pageToken') || 0)
      return say(200, JSON.stringify({ items: all.slice(from, from + 2).map(name => ({ name })), nextPageToken: from + 2 < all.length ? String(from + 2) : undefined }))
    }
    const name = one && decodeURIComponent(one[1])
    if (!name || !blobs.has(name)) return say(404)
    if (req.method === 'DELETE') { blobs.delete(name); return say(204) }
    res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(blobs.get(name))
  })
  await new Promise(r => bucket.listen(0, '127.0.0.1', r))
  state.url = `http://127.0.0.1:${bucket.address().port}`
  state.close = () => { bucket.closeAllConnections(); bucket.close() }
  return state
}
