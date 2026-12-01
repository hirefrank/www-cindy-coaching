import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseTemplate } from '../vendor/secrets-kit/template.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

describe('committed template', () => {
  test('lists only Cosmic read keys on operator and astro, and not COSMIC_WRITE_KEY', () => {
    const text = readFileSync(join(root, '.dev.vars.tpl'), 'utf8')
    const tpl = parseTemplate(text, { targets: ['operator', 'astro', 'contact-form'] })
    assert.deepEqual([...tpl.keys.map((k) => k.name)].sort(), ['COSMIC_BUCKET_SLUG', 'COSMIC_READ_KEY'])
    assert.deepEqual(tpl.byTarget.operator, ['COSMIC_BUCKET_SLUG', 'COSMIC_READ_KEY'])
    assert.deepEqual(tpl.byTarget.astro, ['COSMIC_BUCKET_SLUG', 'COSMIC_READ_KEY'])
    assert.deepEqual(tpl.byTarget['contact-form'] ?? [], [])
    assert.ok(!tpl.keys.some((k) => k.name === 'COSMIC_WRITE_KEY'))
  })
})
