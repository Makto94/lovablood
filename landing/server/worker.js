// lovablood.dev on Cloudflare Workers: the built site as static files, with site.js in front of them.
import { site } from './site.js'

let answer
export default {
  fetch(request, env) {
    answer ??= site((path) => env.ASSETS.fetch(new URL(path, 'https://lovablood.dev')))
    return answer(request)
  },
}
