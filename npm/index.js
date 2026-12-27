// The tools of the Lovablood on this computer, for a program. `lovablood use` does the work.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Where install.sh puts the command. Not ~/.local/bin/lovablood: npm's own command could be there. */
export const command = join(homedir(), '.local/share/lovablood/scripts/lob.sh')
export const installed = () => existsSync(command)

function run(args, input = '') {
  return new Promise((resolve, reject) => {
    if (!installed()) return reject(new Error("Lovablood isn't installed on this computer. To install it: npx lovablood install"))
    const child = spawn(command, ['use', ...args], { stdio: ['pipe', 'pipe', 'pipe'] })
    const out = [], err = []
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => err.push(d))
    child.on('error', reject)
    // It may answer before it has read everything.
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    child.on('close', (code) => {
      const text = Buffer.concat(out).toString().trim()
      if (code === 0) resolve(text)
      else reject(new Error(Buffer.concat(err).toString().trim() || text || `lovablood use ended with ${code}`))
    })
  })
}

/** All tools and what they do, as text. */
export const tools = () => run([])

/** Uses one tool, such as `use('create_app', { name: 'Tip splitter' })`, and gives its answer as text. */
export const use = (tool, input = {}) => run([tool, '-'], JSON.stringify(input))
