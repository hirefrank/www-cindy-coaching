import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'

/**
 * Run a command and return its output, or throw an Error that says why it failed. A command that never
 * started (for example `op` missing from PATH) reports that instead of an empty stderr.
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd?: string, input?: string, label?: string }} [options]
 */
export function run(command, args, { cwd, input, label } = {}) {
  const what0 = label ?? `${command} ${args.slice(0, 2).join(' ')}`.trim()
  if (cwd && !existsSync(cwd)) throw new Error(`${what0} failed: working directory ${cwd} does not exist`)
  const result = spawnSync(command, args, { cwd, input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  const what = what0
  if (result.error) {
    const err = /** @type {NodeJS.ErrnoException} */ (result.error)
    if (err.code === 'ENOENT' && command.includes('/')) {
      throw new Error(`${what} failed: ${command} is missing or its interpreter is not installed`)
    }
    if (err.code === 'ENOENT') {
      const hint = command === 'op' ? ' Install the 1Password CLI (https://developer.1password.com/docs/cli) and sign in.' : ''
      throw new Error(`${what} failed: \`${command}\` was not found on PATH.${hint}`)
    }
    throw new Error(`${what} failed to start: ${err.message}`)
  }
  if (result.status !== 0) {
    const why = result.signal ? `killed by ${result.signal}` : `exit ${result.status}`
    const stderr = (result.stderr ?? '').trim()
    throw new Error(`${what} failed (${why})${stderr ? `\n${stderr}` : ''}`)
  }
  return { stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}
