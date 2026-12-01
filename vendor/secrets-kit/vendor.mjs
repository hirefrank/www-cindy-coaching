import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { VERSION } from './version.mjs'

export const STAMP = 'VERSION.json'

/** sha256 of a file, as `sha256-<hex>`. */
export function hashFile(path) {
  return `sha256-${createHash('sha256').update(readFileSync(path)).digest('hex')}`
}

/**
 * Every regular file under the kit directory except the root stamp, as posix-style relative paths, sorted.
 * Symlinks and other non-regular entries are errors; empty subdirectories are ignored.
 */
export function kitFiles(dir) {
  /** @param {string} current @param {string} prefix */
  function walk(current, prefix) {
    const out = []
    for (const e of readdirSync(current, { withFileTypes: true })) {
      if (!prefix && e.name === STAMP) continue
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      const full = join(current, e.name)
      if (e.isSymbolicLink()) throw new Error(`${rel} is a symlink; vendor kit must not contain symlinks`)
      if (e.isDirectory()) {
        out.push(...walk(full, rel))
        continue
      }
      if (!e.isFile()) throw new Error(`${rel} is not a regular file`)
      out.push(rel)
    }
    return out
  }
  return walk(dir, '').sort()
}

/**
 * Check a vendored copy against its VERSION.json stamp: same version, same files, same hashes. Returns the
 * stamp, or null for the unvendored source tree (the kit repo's own src/). A copy under vendor/secrets-kit
 * without a stamp fails.
 * @param {string} dir
 * @param {{ expectVersion?: string | null }} [options] the version the running code must match; null skips
 *   that (bin/vendor.mjs --check compares a pinned older copy against a newer checkout)
 */
export function verifyVendor(dir, { expectVersion = VERSION } = {}) {
  const stampPath = join(dir, STAMP)
  if (!existsSync(stampPath)) {
    if (basename(dir) === 'secrets-kit' && basename(dirname(dir)) === 'vendor') {
      throw new Error(`vendor/secrets-kit has no ${STAMP}; re-vendor it from hirefrank/secrets-kit`)
    }
    return null
  }
  const stamp = JSON.parse(readFileSync(stampPath, 'utf8'))
  const problems = []
  if (expectVersion !== null && stamp.version !== expectVersion) problems.push(`stamp says ${stamp.version} but the code is ${expectVersion}`)
  const expected = Object.keys(stamp.files ?? {}).sort()
  let actual = []
  try {
    actual = kitFiles(dir)
  } catch (error) {
    problems.push(/** @type {Error} */ (error).message)
  }
  for (const name of actual) if (!expected.includes(name)) problems.push(`unexpected file ${name}`)
  for (const name of expected) {
    if (!actual.includes(name)) problems.push(`missing ${name}`)
    else if (hashFile(join(dir, name)) !== stamp.files[name]) problems.push(`${name} was edited`)
  }
  if (problems.length) {
    throw new Error(`vendor/secrets-kit does not match its stamp (${problems.join('; ')}). ` +
      'Do not edit the vendored copy; change hirefrank/secrets-kit and re-vendor.')
  }
  return stamp
}