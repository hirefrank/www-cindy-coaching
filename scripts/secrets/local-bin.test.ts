import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findLocalBin } from './local-bin'

const base = mkdtempSync(join(tmpdir(), 'local-bin-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

function touch(path: string) {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, '')
}

describe('findLocalBin', () => {
  test('finds the binary installed in the starting directory', () => {
    const repo = join(base, 'single')
    touch(join(repo, '.git', 'HEAD'))
    touch(join(repo, 'node_modules', '.bin', 'wrangler'))
    expect(findLocalBin('wrangler', repo)).toBe(join(repo, 'node_modules', '.bin', 'wrangler'))
  })

  test('prefers the app copy and falls back to one hoisted to the repo root', () => {
    const repo = join(base, 'workspace')
    touch(join(repo, '.git', 'HEAD'))
    touch(join(repo, 'node_modules', '.bin', 'wrangler'))
    touch(join(repo, 'apps', 'web', 'node_modules', '.bin', 'wrangler'))
    mkdirSync(join(repo, 'apps', 'api'), { recursive: true })
    expect(findLocalBin('wrangler', join(repo, 'apps', 'web'))).toBe(
      join(repo, 'apps', 'web', 'node_modules', '.bin', 'wrangler'),
    )
    expect(findLocalBin('wrangler', join(repo, 'apps', 'api'))).toBe(join(repo, 'node_modules', '.bin', 'wrangler'))
  })

  test('stops at the checkout root instead of using a copy outside the repo', () => {
    touch(join(base, 'node_modules', '.bin', 'wrangler'))
    const repo = join(base, 'not-installed')
    touch(join(repo, '.git'))
    mkdirSync(join(repo, 'apps', 'web'), { recursive: true })
    expect(findLocalBin('wrangler', join(repo, 'apps', 'web'))).toBeNull()
  })
})
