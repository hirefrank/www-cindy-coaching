/**
 * Parser for `.dev.vars.tpl`.
 *
 * The template is committed, so every value must be an `op://` reference. A
 * plain value is treated as a leak and fails the parse.
 */

export type SecretTarget = 'operator' | 'worker'

export interface TemplateKey {
  name: string
  targets: SecretTarget[]
  ref: string
  line: number
}

export interface ParsedTemplate {
  keys: TemplateKey[]
  byTarget: Record<SecretTarget, string[]>
}

export const SECRET_TARGETS: SecretTarget[] = ['operator', 'worker']

const TARGET_MARKER = /^#\s*@target\s+(.+?)\s*$/
const KEY_LINE = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/
const OP_REF = /^op:\/\/[A-Za-z0-9_.\-]+\/[A-Za-z0-9_.\-]+\/[A-Za-z0-9_.\-]+$/

export function parseTemplate(text: string): ParsedTemplate {
  const keys: TemplateKey[] = []
  const seen = new Set<string>()
  let targets: SecretTarget[] | null = null

  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? ''
    const line = i + 1
    const trimmed = raw.trim()
    if (trimmed === '') continue

    const marker = TARGET_MARKER.exec(trimmed)
    if (marker) {
      targets = parseTargets(marker[1] ?? '', line)
      continue
    }
    if (trimmed.startsWith('#')) continue

    const match = KEY_LINE.exec(raw)
    if (!match) {
      throw new Error(`.dev.vars.tpl line ${line}: expected KEY=op://...`)
    }
    const name = match[1] ?? ''
    const ref = match[2] ?? ''
    if (!targets) {
      throw new Error(`.dev.vars.tpl line ${line}: ${name} has no "# @target" above it`)
    }
    if (seen.has(name)) {
      throw new Error(`.dev.vars.tpl line ${line}: ${name} is listed more than once`)
    }
    if (!OP_REF.test(ref)) {
      throw new Error(
        `.dev.vars.tpl line ${line}: ${name} must be an op:// reference, not a value`,
      )
    }
    seen.add(name)
    keys.push({ name, targets, ref, line })
  }

  if (keys.length === 0) throw new Error('.dev.vars.tpl lists no keys.')

  const byTarget: Record<SecretTarget, string[]> = { operator: [], worker: [] }
  for (const key of keys) {
    for (const target of key.targets) byTarget[target].push(key.name)
  }
  return { keys, byTarget }
}

function parseTargets(raw: string, line: number): SecretTarget[] {
  const parts = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length === 0) throw new Error(`.dev.vars.tpl line ${line}: "# @target" lists nothing`)
  const targets: SecretTarget[] = []
  for (const part of parts) {
    if (!SECRET_TARGETS.includes(part as SecretTarget)) {
      throw new Error(
        `.dev.vars.tpl line ${line}: unknown target "${part}" (use ${SECRET_TARGETS.join(', ')})`,
      )
    }
    if (!targets.includes(part as SecretTarget)) targets.push(part as SecretTarget)
  }
  return targets
}

/** Values resolved by `op inject`, keyed by variable name. */
export function parseResolvedVars(text: string): Map<string, string> {
  const values = new Map<string, string>()
  for (const raw of text.split('\n')) {
    const trimmed = raw.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const match = KEY_LINE.exec(raw)
    if (!match) continue
    values.set(match[1] ?? '', match[2] ?? '')
  }
  return values
}

/**
 * Verify `op inject` output aligns 1-to-1 with `.dev.vars.tpl` lines so a
 * multiline secret cannot be silently truncated or inject extra `KEY=VALUE` lines.
 */
export function assertSingleLineInjection(
  tplText: string,
  injectedText: string,
  tpl: ParsedTemplate,
): void {
  if (!tplText.includes('\r') && injectedText.includes('\r')) {
    throw new Error(
      'op inject output contains a carriage return; .dev.vars cannot hold multiline values',
    )
  }
  const tplLines = tplText.split('\n')
  const injectedLines = injectedText.split('\n')
  if (injectedLines.length !== tplLines.length) {
    throw new Error(
      `op inject output has ${injectedLines.length} lines, expected ${tplLines.length} ` +
        '(a secret likely contains a newline; .dev.vars cannot hold multiline values)',
    )
  }

  const keyByLine = new Map(tpl.keys.map((key) => [key.line, key.name]))
  for (let i = 0; i < tplLines.length; i += 1) {
    const keyName = keyByLine.get(i + 1)
    const injectedLine = injectedLines[i] ?? ''
    if (keyName) {
      if (!injectedLine.startsWith(`${keyName}=`)) {
        throw new Error(
          `op inject output diverged at line ${i + 1} (expected ${keyName}=...); ` +
            '.dev.vars cannot hold multiline values',
        )
      }
    } else if (injectedLine !== (tplLines[i] ?? '')) {
      throw new Error(
        `op inject output diverged at line ${i + 1}; .dev.vars cannot hold multiline values`,
      )
    }
  }
}

/**
 * How the generated file is read back:
 * - `literal`: wrangler `.dev.vars` (dotenv.parse, no expansion), so `$` and backslashes are plain text.
 * - `expand`: `.env` files read by Bun or by wrangler's dotenv-expand, where `$VAR` expands even inside
 *   single quotes and `\$` is a literal `$`.
 */
export type DotenvReader = 'literal' | 'expand'

/**
 * Render a value for a `.dev.vars` line. Plain values stay unquoted; values with
 * `#`, edge whitespace or a leading quote are quoted so dotenv reads them back
 * unchanged. Values no quoting style can hold are rejected rather than mangled.
 */
export function formatDotenvValue(name: string, value: string, reader: DotenvReader = 'literal'): string {
  if (value.includes('\n') || value.includes('\r')) {
    throw new Error(`${name} contains a newline, which .dev.vars cannot represent`)
  }
  if (value === '') return ''
  if (reader === 'expand') {
    if (value.includes('\\$')) {
      throw new Error(`${name} contains "\\$", which an expanding .env reader cannot represent unambiguously`)
    }
    value = value.replaceAll('$', '\\$')
  }
  const safeUnquoted =
    !value.includes('#') && value.trim() === value && !/^['"`]/.test(value)
  if (safeUnquoted) return value
  if (value.endsWith('\\')) {
    throw new Error(`${name} ends with a backslash, which .dev.vars cannot represent when quoted`)
  }
  if (!value.includes("'")) return `'${value}'`
  if (!value.includes('"') && !value.includes('\\n') && !value.includes('\\r')) return `"${value}"`
  if (!value.includes('`')) return `\`${value}\``
  throw new Error(`${name} mixes quote characters that .dev.vars cannot represent`)
}

// dotenv 16's line grammar (lib/main.js `LINE`): optional `export`, then an unquoted value that ends at
// the first `#`, or a single-, double- or backtick-quoted value followed by an optional ` # comment`.
const DOTENV_LINE =
  /(?:^|^)\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`(?:\\`|[^`])*`|[^#\r\n]+)?\s*(?:#.*)?(?:$|$)/gm

// An unescaped `$` before a name character or `{`, which Bun and dotenv-expand replace with another
// variable's value (`a$$b` reads as `a$` plus `$b`; `$9` and `${}` expand too). A `$` before anything else stays.
const EXPANDABLE_REF = /(?<!\\)\$[A-Za-z0-9_{]/

/**
 * Read a `.dev.vars` / `.env` file back the way `reader` does; the inverse of formatDotenvValue.
 * Parsing follows dotenv: inline `#` comments are stripped from unquoted values, a `# comment` after a
 * closing quote is ignored, and `\n` / `\r` inside double quotes become newlines. For `expand`,
 * `\$` becomes `$`. A value with an unescaped `$NAME`, `$1` or `${...}` would be replaced by the reader,
 * so its key is listed in `unresolved` instead of being returned as text.
 */
export function parseVarsFile(
  text: string,
  reader: DotenvReader = 'literal',
): { values: Map<string, string>; unresolved: string[] } {
  const values = new Map<string, string>()
  const unresolved = new Set<string>()
  const lines = text.replace(/\r\n?/g, '\n')
  for (const match of lines.matchAll(DOTENV_LINE)) {
    const name = match[1]
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue
    let value = (match[2] ?? '').trim()
    const quote = value[0]
    value = value.replace(/^(['"`])([\s\S]*)\1$/, '$2')
    if (quote === '"') value = value.replace(/\\n/g, '\n').replace(/\\r/g, '\r')
    if (reader === 'expand') {
      if (EXPANDABLE_REF.test(value)) {
        unresolved.add(name)
        values.delete(name)
        continue
      }
      value = value.replaceAll('\\$', '$')
    }
    unresolved.delete(name)
    values.set(name, value)
  }
  return { values, unresolved: [...unresolved].sort() }
}
