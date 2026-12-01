import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { closeSync, fchmodSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'

/**
 * Write a file that holds secrets with mode 0600, including when the file already existed with looser
 * permissions. The body goes to a new sibling file created 0600 and is renamed into place, so the secrets are
 * never readable under the old mode and an interrupted write leaves the previous file intact.
 * @param {string} path
 * @param {string} body
 * @param {{ tempPath?: string }} [options] test-only: fixed temp path
 */
export function writeSecretFile(path, body, options = {}) {
  const tmp =
    options.tempPath ??
    join(dirname(path), `.${basename(path)}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`)
  /** @type {number | undefined} */
  let fd
  let created = false
  try {
    fd = openSync(tmp, 'wx', 0o600)
    created = true
    fchmodSync(fd, 0o600)
    // writeFileSync on an fd writes the full body (writeSync can return a short write).
    writeFileSync(fd, body)
    closeSync(fd)
    fd = undefined
    renameSync(tmp, path)
  } catch (error) {
    if (fd !== undefined) {
      try {
        closeSync(fd)
      } catch {
        /* ignore */
      }
    }
    if (created) rmSync(tmp, { force: true })
    throw error
  }
}

/**
 * Fail closed before writing a secrets file git would track. Throws unless `git check-ignore` says the path is
 * ignored.
 * @param {string} root
 * @param {string} path
 */
export function assertGitignored(root, path) {
  const rel = relative(root, path)
  const check = spawnSync('git', ['check-ignore', '-q', '--', rel], { cwd: root, encoding: 'utf8' })
  if (check.status === 0) return
  let why
  if (check.error) why = `git could not run (${check.error.message})`
  else if (check.status === 1) why = 'it is not gitignored'
  else why = `git check-ignore failed (exit ${check.status}): ${(check.stderr ?? '').trim() || 'no output'}`
  throw new Error(`refusing to write ${rel}; ${why}. Add it to .gitignore, or set requireGitignored: false in secrets.config.mjs.`)
}