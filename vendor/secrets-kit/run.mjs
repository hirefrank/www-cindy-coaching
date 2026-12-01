import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { basename } from 'node:path'

/** True for the 1Password CLI, whose stdout often holds secret values. */
function isOp(command) {
  return basename(command) === 'op'
}

/**
 * @param {string | undefined} cwd
 * @param {string} what0
 */
function assertCwd(cwd, what0) {
  if (!cwd) return
  if (!existsSync(cwd)) throw new Error(`${what0} failed: working directory ${cwd} does not exist`)
  if (!statSync(cwd).isDirectory()) throw new Error(`${what0} failed: working directory ${cwd} is not a directory`)
}

/**
 * Run a command and return its output, or throw an Error that says why it failed. A command that never
 * started (for example `op` missing from PATH) reports that instead of an empty stderr.
 * Non-zero exits include trimmed stdout and stderr, except stdout from `op` (it may hold secrets).
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd?: string, input?: string, label?: string }} [options]
 */
export function run(command, args, { cwd, input, label } = {}) {
  const what0 = label ?? `${command} ${args.slice(0, 2).join(' ')}`.trim()
  assertCwd(cwd, what0)
  const result = spawnSync(command, args, { cwd, input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  const what = what0
  if (result.error) {
    if (cwd && !existsSync(cwd)) {
      throw new Error(`${what} failed: working directory ${cwd} does not exist`)
    }
    if (cwd && existsSync(cwd) && !statSync(cwd).isDirectory()) {
      throw new Error(`${what} failed: working directory ${cwd} is not a directory`)
    }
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
    const stdout = (result.stdout ?? '').trim()
    const stderr = (result.stderr ?? '').trim()
    const parts = []
    // `op read` / `op inject` write secret values to stdout; never put that in the error.
    if (stdout && !isOp(command)) parts.push(stdout)
    if (stderr) parts.push(stderr)
    throw new Error(`${what} failed (${why})${parts.length ? `\n${parts.join('\n')}` : ''}`)
  }
  return { stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}