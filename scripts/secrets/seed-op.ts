/**
 * Seed the `www-cindy-coaching` item in 1Password from the legacy local `.env`.
 *
 *   bun run secrets:seed --dry-run
 *   bun run secrets:seed
 *   bun run secrets:seed --from path/to/other.vars
 *
 * Use this to rebuild the item on a new machine or after a vault rebuild. Blank
 * placeholders are skipped, so a key that was never filled in locally is
 * reported, not seeded as an empty string. Values are passed as `[password]`
 * fields. Key names are printed; values never are.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseTemplate } from './template'

const root = join(import.meta.dir, '..', '..')
const ITEM = 'www-cindy-coaching'
const VAULT = 'scratch-dev'

const argv = process.argv.slice(2)
const usage = 'usage: bun run secrets:seed [--dry-run] [--from <file>]'
let dryRun = false
const sources: string[] = []
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i]
  if (arg === '--dry-run') {
    dryRun = true
    continue
  }
  if (arg === '--from') {
    const next = argv[i + 1]
    if (!next || next.startsWith('-')) {
      console.error('--from needs a file path')
      console.error(usage)
      process.exit(1)
    }
    sources.push(next)
    i += 1
    continue
  }
  if (arg.startsWith('-')) {
    console.error(`unknown flag "${arg}"`)
    console.error(usage)
    process.exit(1)
  }
  console.error(`unexpected argument "${arg}"`)
  console.error(usage)
  process.exit(1)
}
if (sources.length === 0) {
  sources.push(join(root, '.env'))
}

const tpl = parseTemplate(readFileSync(join(root, '.dev.vars.tpl'), 'utf8'))
const tplNames = new Set(tpl.keys.map((key) => key.name))

const collected = new Map<string, string>()
const conflicts: string[] = []
const empty = new Set<string>()
for (const source of sources) {
  const path = resolve(source)
  if (!existsSync(path)) {
    console.error(`secrets: skipping missing ${source}`)
    continue
  }
  for (const [name, value] of parseVarsFile(readFileSync(path, 'utf8'))) {
    if (value.trim() === '') {
      empty.add(name)
      continue
    }
    if (collected.has(name) && collected.get(name) !== value) conflicts.push(name)
    if (!collected.has(name)) collected.set(name, value)
  }
}

if (collected.size === 0) {
  console.error(
    'secrets: no values found. Pass --from <file> pointing at a file with real values.',
  )
  process.exit(1)
}

const unknown = [...collected.keys()].filter((name) => !tplNames.has(name))
const absent = [...tplNames].filter((name) => !collected.has(name) && !empty.has(name))

console.log(`secrets: ${collected.size} values from ${sources.length} file(s)`)
if (conflicts.length > 0) {
  console.log(`secrets: conflicting copies, kept the first: ${conflicts.join(', ')}`)
}
if (empty.size > 0) {
  const blank = [...empty].filter((name) => !collected.has(name)).sort()
  if (blank.length > 0) console.log(`secrets: blank in every local file, skipped: ${blank.join(', ')}`)
}
if (unknown.length > 0) {
  console.log(`secrets: not in .dev.vars.tpl (skipped): ${unknown.join(', ')}`)
}
if (absent.length > 0) {
  console.log(`secrets: in .dev.vars.tpl but in no local file: ${absent.join(', ')}`)
}

const fields = [...collected.entries()]
  .filter(([name]) => tplNames.has(name))
  .map(([name, value]) => `${name}[password]=${value}`)

if (dryRun) {
  console.log(`secrets: would write ${fields.length} fields to ${VAULT}/${ITEM}`)
  process.exit(0)
}

const list = Bun.spawnSync(['op', 'item', 'list', '--vault', VAULT, '--format', 'json'], {
  stdout: 'pipe',
  stderr: 'pipe',
})
if (list.exitCode !== 0) {
  console.error(`secrets: op item list failed\n${new TextDecoder().decode(list.stderr).trim()}`)
  process.exit(1)
}

const items = JSON.parse(new TextDecoder().decode(list.stdout)) as { id: string; title: string }[]
const matches = items.filter((item) => item.title === ITEM)
if (matches.length > 1) {
  console.error(
    `secrets: multiple items titled "${ITEM}" found in ${VAULT}; remove duplicates before seeding`,
  )
  process.exit(1)
}

const existing = matches[0]
const command = existing
  ? ['op', 'item', 'edit', existing.id, '--vault', VAULT, ...fields]
  : ['op', 'item', 'create', '--vault', VAULT, '--category', 'API Credential', '--title', ITEM, ...fields]

const result = Bun.spawnSync(command, { stdout: 'pipe', stderr: 'pipe' })
if (result.exitCode !== 0) {
  console.error(`secrets: op failed\n${new TextDecoder().decode(result.stderr).trim()}`)
  process.exit(1)
}
console.log(`secrets: ${existing ? 'updated' : 'created'} ${VAULT}/${ITEM}`)
console.log('secrets: commit .dev.vars.tpl if the key list changed')

function parseVarsFile(text: string): Map<string, string> {
  const values = new Map<string, string>()
  for (const raw of text.split('\n')) {
    const trimmed = raw.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const at = raw.indexOf('=')
    if (at <= 0) continue
    const name = raw.slice(0, at).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue
    values.set(name, unquote(raw.slice(at + 1).trim()))
  }
  return values
}

function unquote(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) return value.slice(1, -1)
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1)
  return value
}
