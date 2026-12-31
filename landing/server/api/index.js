// The server next to the site, on Vercel or anywhere that calls `fetch` with a Request. It reads the
// published site, so it needs no build and no new copy when the site changes.
import { site } from '../site.js'

const answer = site((path) => fetch(new URL(path, 'https://lovablood.dev'), { signal: AbortSignal.timeout(8000) }), 'https://api.lovablood.dev')
export default { fetch: (request) => answer(request) }
