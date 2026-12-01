import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'bun:test'
import {
  assertSingleLineInjection,
  formatDotenvValue,
  parseResolvedVars,
  parseTemplate,
} from './template'

const REF = 'op://scratch-dev/www-cindy-coaching'

describe('parseTemplate', () => {
  test('assigns keys to the target above them', () => {
    const parsed = parseTemplate(
      [
        '# @target operator,worker',
        `SHARED_KEY=${REF}/SHARED_KEY`,
        '# @target operator',
        `COSMIC_READ_KEY=${REF}/COSMIC_READ_KEY`,
      ].join('\n'),
    )
    expect(parsed.byTarget.operator).toEqual(['SHARED_KEY', 'COSMIC_READ_KEY'])
    expect(parsed.byTarget.worker).toEqual(['SHARED_KEY'])
    expect(parsed.keys[1]?.targets).toEqual(['operator'])
  })

  test('rejects a plain value', () => {
    expect(() => parseTemplate(['# @target operator', 'COSMIC_READ_KEY=plain-value'].join('\n'))).toThrow(
      /op:\/\/ reference/,
    )
  })

  test('rejects a key with no target', () => {
    expect(() => parseTemplate(`COSMIC_READ_KEY=${REF}/COSMIC_READ_KEY`)).toThrow(/no "# @target"/)
  })

  test('rejects duplicate keys', () => {
    expect(() =>
      parseTemplate(
        ['# @target operator', `COSMIC_READ_KEY=${REF}/COSMIC_READ_KEY`, `COSMIC_READ_KEY=${REF}/COSMIC_READ_KEY`].join('\n'),
      ),
    ).toThrow(/more than once/)
  })

  test('rejects an unknown target', () => {
    expect(() =>
      parseTemplate(['# @target browser', `COSMIC_READ_KEY=${REF}/COSMIC_READ_KEY`].join('\n')),
    ).toThrow(/unknown target/)
  })

  test('rejects an empty template', () => {
    expect(() => parseTemplate('# nothing here\n')).toThrow(/lists no keys/)
  })
})

describe('parseResolvedVars', () => {
  test('reads injected values and keeps comments out', () => {
    const values = parseResolvedVars(['# @target operator', 'COSMIC_READ_KEY=abc123', ''].join('\n'))
    expect(values.get('COSMIC_READ_KEY')).toBe('abc123')
    expect(values.size).toBe(1)
  })

  test('keeps values containing =', () => {
    const values = parseResolvedVars('COSMIC_READ_KEY=abc=def')
    expect(values.get('COSMIC_READ_KEY')).toBe('abc=def')
  })
})

describe('committed template', () => {
  test('keeps all build-time keys on the operator target', () => {
    const root = join(import.meta.dir, '..', '..')
    const tpl = parseTemplate(readFileSync(join(root, '.dev.vars.tpl'), 'utf8'))
    expect([...tpl.keys.map((key) => key.name)].sort()).toEqual([
      'COSMIC_BUCKET_SLUG',
      'COSMIC_READ_KEY',
      'COSMIC_WRITE_KEY',
    ])
    expect(tpl.byTarget.worker).toEqual([])
    expect(tpl.byTarget.operator.length).toBe(3)
  })
})

describe('assertSingleLineInjection', () => {
  test('accepts 1-to-1 aligned single-line output', () => {
    const tplText = ['# @target worker', `OPERATOR_API_KEY=${REF}/OPERATOR_API_KEY`, ''].join('\n')
    const tpl = parseTemplate(tplText)
    const injected = ['# @target worker', 'OPERATOR_API_KEY=abc123', ''].join('\n')
    expect(() => assertSingleLineInjection(tplText, injected, tpl)).not.toThrow()
  })

  test('rejects multiline secret expansion', () => {
    const tplText = [
      '# @target worker',
      `FIRST_KEY=${REF}/FIRST_KEY`,
      `SECOND_KEY=${REF}/SECOND_KEY`,
    ].join('\n')
    const tpl = parseTemplate(tplText)
    const injected = [
      '# @target worker',
      'FIRST_KEY=line1',
      'SECOND_KEY=injected',
      'SECOND_KEY=real',
    ].join('\n')
    expect(() => assertSingleLineInjection(tplText, injected, tpl)).toThrow(/4 lines, expected 3/)
  })
})

describe('formatDotenvValue', () => {
  test('leaves simple values unquoted', () => {
    expect(formatDotenvValue('KEY', 'phc_abc123=def')).toBe('phc_abc123=def')
    expect(formatDotenvValue('KEY', '')).toBe('')
  })

  test('single-quotes values with #, edge whitespace or a leading quote', () => {
    expect(formatDotenvValue('KEY', 'abc#def')).toBe("'abc#def'")
    expect(formatDotenvValue('KEY', ' padded ')).toBe("' padded '")
    expect(formatDotenvValue('KEY', '"quoted"')).toBe('\'"quoted"\'')
  })

  test('falls back to double quotes, then backticks', () => {
    expect(formatDotenvValue('KEY', "a'b#c")).toBe('"a\'b#c"')
    expect(formatDotenvValue('KEY', 'a\'b"c#d')).toBe('`a\'b"c#d`')
  })

  test('keeps $ and backslashes as plain text for literal readers (.dev.vars)', () => {
    expect(formatDotenvValue('KEY', 'pa$$word\\x')).toBe('pa$$word\\x')
    expect(formatDotenvValue('KEY', 'a$HOME#b')).toBe("'a$HOME#b'")
  })

  test('escapes $ for expanding readers (Bun, dotenv-expand)', () => {
    expect(formatDotenvValue('KEY', 'pa$$word', 'expand')).toBe('pa\\$\\$word')
    expect(formatDotenvValue('KEY', 'a$HOME#b', 'expand')).toBe("'a\\$HOME#b'")
    expect(formatDotenvValue('KEY', 'c:\\dir', 'expand')).toBe('c:\\dir')
    expect(() => formatDotenvValue('KEY', 'a\\$b', 'expand')).toThrow(/expanding/)
  })

  test('rejects values it cannot represent', () => {
    expect(() => formatDotenvValue('KEY', 'line1\nline2')).toThrow(/newline/)
    expect(() => formatDotenvValue('KEY', 'a\'b"c`d#e')).toThrow(/cannot represent/)
    expect(() => formatDotenvValue('KEY', '#trailing\\')).toThrow(/backslash/)
  })
})
