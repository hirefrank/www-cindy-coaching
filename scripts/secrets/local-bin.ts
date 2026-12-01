import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

/**
 * Find the installed, lockfile-pinned copy of a package binary: `node_modules/.bin/<name>` in `from`
 * or a parent directory, up to and including the git checkout root (the directory holding `.git`).
 * That covers npm, pnpm and Bun, in single packages and in workspaces where the binary is hoisted
 * to the repo root. Returns null when nothing is installed. Callers must then fail instead of
 * falling back to `bunx` / `npx`, which download an unpinned package and would be handed a secret.
 */
export function findLocalBin(name: string, from: string): string | null {
  let dir = resolve(from)
  for (;;) {
    const candidate = join(dir, 'node_modules', '.bin', name)
    if (existsSync(candidate)) return candidate
    if (existsSync(join(dir, '.git'))) return null
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}
