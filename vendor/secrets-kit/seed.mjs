import { existsSync, readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { command, loadTemplate } from './config.mjs'
import { run as defaultRun } from './run.mjs'
import { parseOpRef, parseVarsFile } from './template.mjs'

const OP_ID = /^[a-z0-9]{26}$/

/**
 * Seed 1Password from local files. Each value goes to the vault, item and field named by its template
 * reference (`KEY=op://vault/item/field`), so the variable name and the 1Password field can differ.
 * @param {import('./config.mjs').Settings} cfg
 * @param {string[]} argv
 * @param {{ log?: (s: string) => void, run?: typeof defaultRun, cwd?: string }} [deps]
 */
export function runSeed(cfg, argv, { log = console.log, run = defaultRun, cwd = process.cwd() } = {}) {
  const usage = `usage: ${command(cfg, 'seed')} [--dry-run] [--overwrite] [--from <file>] [--from-expand <file>]`
  let dryRun = false
  let overwrite = false
  const sources = []
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--dry-run') { dryRun = true; continue }
    if (arg === '--overwrite') { overwrite = true; continue }
    if (arg === '--from' || arg === '--from-expand') {
      const next = argv[i + 1]
      if (!next || next.startsWith('-')) throw new Error(`${arg} needs a file path\n${usage}`)
      sources.push({ file: resolve(cwd, next), reader: arg === '--from-expand' ? 'expand' : 'literal' })
      i += 1
      continue
    }
    throw new Error(`${arg.startsWith('-') ? `unknown flag "${arg}"` : `unexpected argument "${arg}"`}\n${usage}`)
  }
  if (sources.length === 0) sources.push(...cfg.seedFrom)

  const loaded = loadTemplate(cfg)
  if (!loaded) {
    const note = cfg.notes.noTemplate ?? 'no .dev.vars.tpl yet; add one when the first secret arrives (see docs/secrets.md)'
    if (dryRun) { log(`secrets: ${note}`); return 0 }
    throw new Error(note)
  }
  const { tpl } = loaded
  const tplNames = new Set(tpl.keys.map((k) => k.name))
  const rel = (p) => relative(cfg.root, p) || p

  const collected = new Map()
  const conflicts = []
  const empty = new Set()
  const opRefs = new Set()
  const forbidden = new Set()
  let read = 0
  for (const { file, reader } of sources) {
    if (!existsSync(file)) { log(`secrets: skipping missing ${rel(file)}`); continue }
    read += 1
    const parsed = parseVarsFile(readFileSync(file, 'utf8'), reader)
    if (parsed.unresolved.length) log(`secrets: ${rel(file)}: $ references the reader would expand, skipped: ${parsed.unresolved.join(', ')}`)
    for (const [name, value] of parsed.values) {
      if (cfg.forbiddenKeyPrefixes.some((p) => name.startsWith(p))) { forbidden.add(name); continue }
      if (value.trim() === '') { empty.add(name); continue }
      if (value.startsWith('op://')) { opRefs.add(name); continue }
      if (collected.has(name) && collected.get(name) !== value) conflicts.push(name)
      if (!collected.has(name)) collected.set(name, value)
    }
  }
  if (forbidden.size) log(`secrets: never seeded (${cfg.forbiddenKeyPrefixes.join(', ')}): ${[...forbidden].sort().join(', ')}`)
  if (opRefs.size) log(`secrets: op:// references, not values (skipped): ${[...opRefs].sort().join(', ')}`)
  if (collected.size === 0) throw new Error('no values found. Pass --from <file> pointing at a file with real values.')

  const unknown = [...collected.keys()].filter((n) => !tplNames.has(n))
  const absent = [...tplNames].filter((n) => !collected.has(n) && !empty.has(n) && !opRefs.has(n))
  log(`secrets: ${collected.size} values from ${read} file(s)`)
  if (conflicts.length) log(`secrets: conflicting copies, kept the first: ${conflicts.join(', ')}`)
  const blank = [...empty].filter((n) => !collected.has(n)).sort()
  if (blank.length) log(`secrets: blank in every local file, skipped: ${blank.join(', ')}`)
  if (unknown.length) log(`secrets: not in the template (skipped): ${unknown.join(', ')}`)
  if (absent.length) log(`secrets: in the template but in no local file: ${absent.join(', ')}`)

  // Group by 1Password item; two keys pointing at one field must agree.
  const items = new Map()
  for (const key of tpl.keys) {
    if (!collected.has(key.name)) continue
    const { vault, item, field } = parseOpRef(key.ref)
    const id = `${vault}/${item}`
    if (!items.has(id)) items.set(id, { vault, item, fields: new Map() })
    const fields = items.get(id).fields
    const value = collected.get(key.name)
    const prior = fields.get(field)
    if (prior && prior.value !== value) throw new Error(`${prior.name} and ${key.name} both point at ${id}/${field} with different values`)
    if (!prior) fields.set(field, { name: key.name, value })
  }

  if (dryRun) {
    for (const { vault, item, fields } of items.values()) {
      log(`secrets: would write to ${vault}/${item} (fields already filled are kept unless --overwrite):`)
      for (const [field, { name }] of fields) log(`  ${name} -> ${field}`)
    }
    return 0
  }

  // Values go to `op` as an item JSON on stdin (op 2.23+), never as command-line arguments, which other
  // processes on the machine can read.
  for (const { vault, item, fields } of items.values()) {
    const list = JSON.parse(run('op', ['item', 'list', '--vault', vault, '--format', 'json'], { label: 'op item list' }).stdout || '[]')
    const matches = list.filter((x) => x.title === item || x.id === item)
    if (matches.length > 1) throw new Error(`multiple items titled "${item}" in ${vault}; remove duplicates before seeding`)
    const existing = matches[0]
    if (!existing && OP_ID.test(item)) throw new Error(`no item with id ${item} in ${vault}; fix the template reference`)
    if (!existing) {
      const doc = { title: item, category: 'API_CREDENTIAL',
        fields: [...fields].map(([field, { value }]) => ({ label: field, type: 'CONCEALED', value })) }
      run('op', ['item', 'create', '-', '--vault', vault], { input: JSON.stringify(doc), label: 'op item create' })
      log(`secrets: created ${vault}/${item} (${fields.size} fields)`)
      continue
    }
    const doc = JSON.parse(run('op', ['item', 'get', existing.id, '--vault', vault, '--format', 'json'], { label: 'op item get' }).stdout)
    doc.fields = doc.fields ?? []
    const kept = []
    let changed = 0
    for (const [field, { value }] of fields) {
      // A three-part op:// reference names a field outside any section.
      const current = doc.fields.find((f) => !f.section && (f.label === field || f.id === field))
      if (current && typeof current.value === 'string' && current.value.trim() !== '' && !overwrite) { kept.push(field); continue }
      if (current) current.value = value
      else doc.fields.push({ label: field, type: 'CONCEALED', value })
      changed += 1
    }
    if (kept.length) log(`secrets: already filled in ${vault}/${item}, kept (pass --overwrite to replace): ${kept.join(', ')}`)
    if (changed === 0) { log(`secrets: nothing to write to ${vault}/${item}`); continue }
    run('op', ['item', 'edit', existing.id, '--vault', vault], { input: JSON.stringify(doc), label: 'op item edit' })
    log(`secrets: updated ${vault}/${item} (${changed} fields)`)
  }
  log(`secrets: commit ${rel(cfg.template)} if the key list changed`)
  return 0
}
