#!/usr/bin/env node
// `npx lovablood` runs the Lovablood on this computer. `npx lovablood install` installs it first.
import { spawnSync } from 'node:child_process'
import { command, installed } from './index.js'

const INSTALLER = 'https://lovablood.dev/install.sh'
const args = process.argv.slice(2)

function end(done) {
  if (done.error) { console.error(done.error.message); process.exit(1) }
  process.exit(done.status ?? 1)
}

if (args[0] === 'install') {
  let script
  try {
    const r = await fetch(INSTALLER)
    if (!r.ok) throw new Error(`status ${r.status}`)
    script = await r.text()
  } catch (e) {
    console.error(`The installer didn't download from ${INSTALLER}: ${e.cause?.message ?? e.message}`)
    process.exit(1)
  }
  end(spawnSync('bash', ['-c', script, 'install.sh', ...args.slice(1)], { stdio: 'inherit' }))
}
if (!installed()) {
  console.error(`Lovablood isn't installed on this computer yet. To install it:

  npx lovablood install

That runs ${INSTALLER}. A Mac needs Docker Desktop, and Linux may ask for your password to install packages.`)
  process.exit(1)
}
end(spawnSync(command, args, { stdio: 'inherit' }))
