import { command, loadTemplate } from './config.mjs'
import { findLocalBin } from './local-bin.mjs'
import { run as defaultRun } from './run.mjs'

/**
 * Push one Worker secret from 1Password with the repo's installed wrangler, so the value never lands in shell
 * history or a transcript and no wrangler is downloaded.
 * @param {import('./config.mjs').Settings} cfg
 * @param {string[]} argv
 * @param {{ log?: (s: string) => void, run?: typeof defaultRun, findBin?: typeof findLocalBin }} [deps]
 */
export function runPush(cfg, argv, { log = console.log, run = defaultRun, findBin = findLocalBin } = {}) {
  const names = Object.keys(cfg.workers)
  const usage = `usage: ${command(cfg, 'push')} <KEY> <${names.join('|') || 'worker'}> [--dry-run]`
  let dryRun = false
  const positional = []
  for (const arg of argv) {
    if (arg === '--dry-run') { dryRun = true; continue }
    if (arg.startsWith('-')) throw new Error(`unknown flag "${arg}"\n${usage}`)
    positional.push(arg)
  }
  if (names.length === 0) throw new Error('this repo has no Workers configured in secrets.config.mjs')
  if (positional.length !== 2) throw new Error(usage)
  const [name, workerKey] = positional
  if (!Object.hasOwn(cfg.workers, workerKey)) throw new Error(`unknown worker "${workerKey}" (use ${names.join(', ')})`)
  const worker = cfg.workers[workerKey]
  const loaded = loadTemplate(cfg)
  if (!loaded) throw new Error(cfg.notes.noTemplate ?? 'no .dev.vars.tpl yet; add one when the first secret arrives (see docs/secrets.md)')
  const key = loaded.tpl.keys.find((k) => k.name === name)
  if (!key) throw new Error(`${name} is not in the template. Add it there first.`)
  if (!key.targets.includes(worker.target)) throw new Error(`${name} is targeted at ${key.targets.join(', ')}, not ${worker.target}. Refusing.`)
  const workerName = typeof worker.name === 'function' ? worker.name() : worker.name
  if (typeof workerName !== 'string' || workerName === '') throw new Error(`workers.${workerKey}.name did not give a Worker name`)

  log(`secrets: ${workerName} <- ${name} (${key.ref})`)
  const wrangler = findBin('wrangler', worker.cwd)
  if (!wrangler) throw new Error(`no installed wrangler under ${worker.cwd}. Run the package install first; refusing to download one.`)
  if (dryRun) return 0

  const value = run('op', ['read', key.ref], { label: 'op read' }).stdout.replace(/\r?\n$/, '')
  if (value.trim() === '') throw new Error(`${name} is empty in 1Password. Refusing to push an empty secret.`)
  const args = ['secret', 'put', name, ...(worker.passName ? ['--name', workerName] : []), ...worker.args]
  run(wrangler, args, { cwd: worker.cwd, input: value, label: 'wrangler secret put' })
  log(`secrets: set ${name} on ${workerName}`)
  return 0
}
