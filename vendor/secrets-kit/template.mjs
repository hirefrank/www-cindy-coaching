// secrets-kit: parse `.dev.vars.tpl` and read/write dotenv files. Plain ESM so it runs under Node 18+ and Bun.

/** @typedef {{ name: string, targets: string[], ref: string, line: number }} TemplateKey */
/** @typedef {{ keys: TemplateKey[], byTarget: Record<string, string[]> }} ParsedTemplate */
/** @typedef {'literal' | 'expand'} DotenvReader */

const TARGET_MARKER = /^#\s*@target\s+(.+?)\s*$/
const KEY_LINE = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/
// Segments may not start with `-`, so a vault, item or field can never be read as a command-line flag.
const OP_REF = /^op:\/\/([A-Za-z0-9_.][A-Za-z0-9_.-]*)\/([A-Za-z0-9_.][A-Za-z0-9_.-]*)\/([A-Za-z0-9_.][A-Za-z0-9_.-]*)$/

/** Split text into lines, treating CRLF like LF. */
export function splitLines(text) {
  return text.replace(/\r\n?/g, '\n').split('\n')
}

/**
 * Parse a committed template. Every value must be an `op://vault/item/field` reference; a plain value is
 * treated as a leak and fails the parse.
 * @param {string} text
 * @param {{ targets: string[], forbiddenKeyPrefixes?: string[], file?: string }} options
 * @returns {ParsedTemplate}
 */
export function parseTemplate(text, { targets: allowed, forbiddenKeyPrefixes = [], file = '.dev.vars.tpl' }) {
  /** @type {TemplateKey[]} */
  const keys = []
  const seen = new Set()
  /** @type {string[] | null} */
  let targets = null
  const lines = splitLines(text)
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const line = i + 1
    const trimmed = raw.trim()
    if (trimmed === '') continue
    const marker = TARGET_MARKER.exec(trimmed)
    if (marker) {
      targets = parseTargets(marker[1], allowed, file, line)
      continue
    }
    if (trimmed.startsWith('#')) continue
    const match = KEY_LINE.exec(raw)
    if (!match) throw new Error(`${file} line ${line}: expected KEY=op://...`)
    const [, name, ref] = match
    if (!targets) throw new Error(`${file} line ${line}: ${name} has no "# @target" above it`)
    if (seen.has(name)) throw new Error(`${file} line ${line}: ${name} is listed more than once`)
    const prefix = forbiddenKeyPrefixes.find((p) => name.startsWith(p))
    if (prefix) throw new Error(`${file} line ${line}: ${name} starts with ${prefix}, which this repo keeps out of 1Password`)
    if (!OP_REF.test(ref)) throw new Error(`${file} line ${line}: ${name} must be an op:// reference, not a value`)
    seen.add(name)
    keys.push({ name, targets, ref, line })
  }
  if (keys.length === 0) throw new Error(`${file} lists no keys.`)
  /** @type {Record<string, string[]>} */
  const byTarget = Object.fromEntries(allowed.map((t) => [t, []]))
  for (const key of keys) for (const target of key.targets) byTarget[target].push(key.name)
  return { keys, byTarget }
}

function parseTargets(raw, allowed, file, line) {
  const parts = raw.split(',').map((p) => p.trim()).filter(Boolean)
  if (parts.length === 0) throw new Error(`${file} line ${line}: "# @target" lists nothing`)
  const targets = []
  for (const part of parts) {
    if (!allowed.includes(part)) {
      throw new Error(`${file} line ${line}: unknown target "${part}" (use ${allowed.join(', ')})`)
    }
    if (!targets.includes(part)) targets.push(part)
  }
  return targets
}

/**
 * Split an `op://vault/item/field` reference. Field and item are what 1Password calls them, which can
 * differ from the variable name (e.g. CLOUDFLARE_API_TOKEN=op://dev/app/CF_API_TOKEN).
 * @param {string} ref
 */
export function parseOpRef(ref) {
  const match = OP_REF.exec(ref)
  if (!match) throw new Error(`not an op://vault/item/field reference: ${ref}`)
  return { vault: match[1], item: match[2], field: match[3] }
}

/**
 * The text handed to `op inject`: the template with every comment line blanked, so an `op://` mentioned in a
 * comment is never resolved (or fails the run). When `keep` is given, key lines for other keys are blanked
 * too, so only the secrets being written are read. Line numbers stay the same.
 * @param {string} tplText
 * @param {ParsedTemplate} [tpl]
 * @param {Set<string>} [keep]
 */
export function buildInjectInput(tplText, tpl, keep) {
  const drop = new Set(tpl && keep ? tpl.keys.filter((k) => !keep.has(k.name)).map((k) => k.line) : [])
  return splitLines(tplText)
    .map((line, i) => (line.trim().startsWith('#') || drop.has(i + 1) ? '' : line))
    .join('\n')
}

/**
 * Values resolved by `op inject`, keyed by variable name.
 * @param {string} text
 */
export function parseResolvedVars(text) {
  const values = new Map()
  for (const raw of text.split('\n')) {
    const trimmed = raw.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const match = KEY_LINE.exec(raw)
    if (match) values.set(match[1], match[2])
  }
  return values
}

/**
 * Verify `op inject` output lines up 1-to-1 with its input, so a multiline secret cannot be silently
 * truncated or add extra KEY=VALUE lines.
 * @param {string} inputText what was passed to `op inject` (see buildInjectInput)
 * @param {string} injectedText
 * @param {ParsedTemplate} tpl
 */
export function assertSingleLineInjection(inputText, injectedText, tpl) {
  if (!inputText.includes('\r') && injectedText.includes('\r')) {
    throw new Error('op inject output contains a carriage return; .dev.vars cannot hold multiline values')
  }
  const inLines = inputText.split('\n')
  const outLines = injectedText.split('\n')
  if (outLines.length !== inLines.length) {
    throw new Error(
      `op inject output has ${outLines.length} lines, expected ${inLines.length} ` +
        '(a secret likely contains a newline; .dev.vars cannot hold multiline values)',
    )
  }
  const keyByLine = new Map(tpl.keys.map((key) => [key.line, key.name]))
  for (let i = 0; i < inLines.length; i += 1) {
    const keyName = keyByLine.get(i + 1)
    const out = outLines[i]
    if (keyName) {
      if (!out.startsWith(`${keyName}=`)) {
        throw new Error(`op inject output diverged at line ${i + 1} (expected ${keyName}=...); .dev.vars cannot hold multiline values`)
      }
    } else if (out !== inLines[i]) {
      throw new Error(`op inject output diverged at line ${i + 1}; .dev.vars cannot hold multiline values`)
    }
  }
}

/**
 * Render a value for a dotenv line. `literal` is wrangler `.dev.vars` (dotenv.parse, no expansion); `expand`
 * is a `.env` read by Bun or dotenv-expand, where `$VAR` expands even inside single quotes and `\$` is a
 * literal `$`. Plain values stay unquoted; values with `#`, edge whitespace or a leading quote are quoted.
 * Values no quoting style can hold are rejected rather than mangled.
 * @param {string} name
 * @param {string} value
 * @param {DotenvReader} [reader]
 */
export function formatDotenvValue(name, value, reader = 'literal') {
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
  const safeUnquoted = !value.includes('#') && value.trim() === value && !/^['"`]/.test(value)
  if (safeUnquoted) return value
  if (value.endsWith('\\')) throw new Error(`${name} ends with a backslash, which .dev.vars cannot represent when quoted`)
  if (!value.includes("'")) return `'${value}'`
  if (!value.includes('"') && !value.includes('\\n') && !value.includes('\\r')) return `"${value}"`
  if (!value.includes('`')) return `\`${value}\``
  throw new Error(`${name} mixes quote characters that .dev.vars cannot represent`)
}

// dotenv 16's line grammar (lib/main.js `LINE`): optional `export`, then an unquoted value that ends at the
// first `#`, or a single-, double- or backtick-quoted value followed by optional whitespace and a `# comment`.
const DOTENV_LINE =
  /(?:^|^)\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`(?:\\`|[^`])*`|[^#\r\n]+)?\s*(?:#.*)?(?:$|$)/gm

// An unescaped `$` before a name character or `{`, which Bun and dotenv-expand replace with another variable.
const EXPANDABLE_REF = /(?<!\\)\$[A-Za-z0-9_{]/

/**
 * Read a dotenv file back the way `reader` does; the inverse of formatDotenvValue. A value the reader would
 * expand (`$NAME`, `$1`, `${...}`) is listed in `unresolved` instead of being returned as text.
 * @param {string} text
 * @param {DotenvReader} [reader]
 * @returns {{ values: Map<string, string>, unresolved: string[] }}
 */
export function parseVarsFile(text, reader = 'literal') {
  const values = new Map()
  const unresolved = new Set()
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

/**
 * Plain `KEY=value` lines from an existing generated file whose key the template does not own, kept as local
 * (non-secret) config when the file is regenerated.
 * @param {string} text
 * @param {Set<string>} owned
 */
export function preservedConfigLines(text, owned) {
  const kept = []
  for (const raw of splitLines(text)) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)
    if (!match || owned.has(match[1])) continue
    kept.push(line)
  }
  return kept
}
