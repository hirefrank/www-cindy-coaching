/**
 * Push a Worker secret from 1Password without putting the value in the shell
 * history or the transcript.
 *
 *   bun run secrets:push <KEY> website|contact-form [--dry-run]
 *
 * Both Workers are named in this repo. No key is `worker`-targeted today, so a
 * push is refused until a genuine Worker secret is added to `.dev.vars.tpl`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseTemplate, type SecretTarget } from './template'
import { findLocalBin } from './local-bin'

const root = join(import.meta.dir, '..', '..')

const WORKERS: Record<
  'website' | 'contact-form',
  { target: SecretTarget; name: string; cwd: string; args: string[] }
> = {
  website: { target: 'worker', name: 'mindful-balance-website', cwd: root, args: [] },
  'contact-form': {
    target: 'worker',
    name: 'mindful-balance-contact-form',
    cwd: join(root, 'workers', 'contact-form'),
    args: [],
  },
}

const argv = process.argv.slice(2)
let dryRun = false
const positional: string[] = []
for (const arg of argv) {
  if (arg === '--dry-run') {
    dryRun = true
    continue
  }
  if (arg.startsWith('-')) {
    console.error(`unknown flag "${arg}"`)
    console.error('usage: bun run secrets:push <KEY> website|contact-form [--dry-run]')
    process.exit(1)
  }
  positional.push(arg)
}

if (positional.length !== 2) {
  console.error('usage: bun run secrets:push <KEY> website|contact-form [--dry-run]')
  process.exit(1)
}
const [name, workerKey] = positional

if (!name || !workerKey) {
  console.error('usage: bun run secrets:push <KEY> website|contact-form [--dry-run]')
  process.exit(1)
}
if (!Object.hasOwn(WORKERS, workerKey)) {
  console.error(`unknown worker "${workerKey}" (use website, contact-form)`)
  process.exit(1)
}

const worker = WORKERS[workerKey as keyof typeof WORKERS]
const tpl = parseTemplate(readFileSync(join(root, '.dev.vars.tpl'), 'utf8'))
const key = tpl.keys.find((entry) => entry.name === name)

if (!key) {
  console.error(`${name} is not in .dev.vars.tpl. Add it to the template first.`)
  process.exit(1)
}
if (!key.targets.includes(worker.target)) {
  console.error(
    `${name} is targeted at ${key.targets.join(', ')}, not ${worker.target}. Refusing.`,
  )
  process.exit(1)
}

console.log(`secrets: ${worker.name} <- ${name} (${key.ref})`)
const wrangler = findLocalBin('wrangler', worker.cwd)
if (!wrangler) {
  console.error(
    `secrets: no installed wrangler under ${worker.cwd}. Run the package install first; refusing to download one.`,
  )
  process.exit(1)
}
if (dryRun) process.exit(0)

const read = Bun.spawnSync(['op', 'read', key.ref], { stdout: 'pipe', stderr: 'pipe' })
if (read.exitCode !== 0) {
  console.error(`secrets: op read failed\n${new TextDecoder().decode(read.stderr).trim()}`)
  process.exit(1)
}
const value = new TextDecoder().decode(read.stdout).replace(/\n$/, '')
if (value.trim() === '') {
  console.error(`secrets: ${name} is empty in 1Password. Refusing to push an empty secret.`)
  process.exit(1)
}

const put = Bun.spawnSync([wrangler, 'secret', 'put', name, ...worker.args], {
  cwd: worker.cwd,
  stdin: new TextEncoder().encode(value),
  stdout: 'pipe',
  stderr: 'pipe',
})
const output = new TextDecoder().decode(put.stdout) + new TextDecoder().decode(put.stderr)
if (put.exitCode !== 0) {
  console.error(`secrets: wrangler failed\n${output.trim()}`)
  process.exit(1)
}
console.log(`secrets: set ${name} on ${worker.name}`)
