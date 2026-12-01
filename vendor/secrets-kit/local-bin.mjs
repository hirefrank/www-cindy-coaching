import { existsSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/**
 * Find an installed package binary (`node_modules/.bin/<name>`) from `from` up to the git checkout root, so
 * scripts never fall back to downloading one. Covers npm, pnpm and Bun, including hoisted workspace bins.
 * @param {string} name
 * @param {string} from
 * @returns {string | null}
 */
export function findLocalBin(name, from) {
  const start = resolve(from)
  if (!existsSync(start)) throw new Error(`working directory ${start} does not exist`)
  if (!statSync(start).isDirectory()) throw new Error(`working directory ${start} is not a directory`)
  let dir = start
  for (;;) {
    const candidate = join(dir, 'node_modules', '.bin', name)
    if (existsSync(candidate)) return candidate
    if (existsSync(join(dir, '.git'))) return null
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}