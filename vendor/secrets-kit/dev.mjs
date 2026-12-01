import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { command, loadTemplate } from './config.mjs'
import { assertGitignored, writeSecretFile } from './files.mjs'
import { run as defaultRun } from './run.mjs'
import {
  assertSingleLineInjection, buildInjectInput, formatDotenvValue, parseOpRef, parseResolvedVars, parseVarsFile,
  preservedConfigLines,
} from './template.mjs'
import { VERSION } from './version.mjs'
import { runCheck } from './check.mjs'

const FLAGS = new Set(['--check', '--dry-run', '--allow-empty'])

/**
 * Materialize each file target (`.dev.vars`, app `.env`, ...) from 1Password via `op inject`.
 * @param {import('./config.mjs').Settings} cfg
 * @param {string[]} argv
 * @param {{ log?: (s: string) => void, run?: typeof defaultRun }} [deps]
 */
export function runDev(cfg, argv, { log = console.log, run = defaultRun } = {}) {
  const usage = `usage: ${command(cfg, 'dev')} [--check] [--dry-run] [--allow-empty]`
  for (const arg of argv) {
    if (!FLAGS.has(arg)) throw new Error(`${arg.startsWith('-') ? `unknown flag "${arg}"` : `unexpected argument "${arg}"`}\n${usage}`)
  }
  if (argv.includes('--check')) return runCheck(cfg, { log })
  const dryRun = argv.includes('--dry-run')
  const loaded = loadTemplate(cfg)
  if (!loaded) {
    const note = cfg.notes.noTemplate ?? 'no .dev.vars.tpl yet; add one when the first secret arrives (see docs/secrets.md)'
    if (dryRun) { log(`secrets: ${note}`); return 0 }
    throw new Error(note)
  }
  const { text, tpl } = loaded
  const owned = new Set(tpl.keys.map((k) => k.name))
  const rel = (p) => relative(cfg.root, p)

  const plans = []
  for (const [target, t] of Object.entries(cfg.targets)) {
    const names = tpl.byTarget[target]
    const configKeys = t.localConfig ? t.localConfig.keys : []
    if (names.length === 0 && configKeys.length === 0) {
      plans.push({ target, t, names, skip: true })
      continue
    }
    const kept = t.preserveLocalConfig && existsSync(t.file) ? preservedConfigLines(readFileSync(t.file, 'utf8'), owned) : []
    plans.push({ target, t, names, configKeys, kept, skip: false })
  }
  const operator = tpl.byTarget.operator

  if (dryRun) {
    for (const p of plans) {
      if (p.skip) { log(`${rel(p.t.file)} <- nothing (${p.target} has no keys; file not written)`); continue }
      log(`${rel(p.t.file)} <- ${p.names.length} keys (${p.target}): ${p.names.join(', ') || '-'}`)
      if (p.configKeys.length) log(`  + local config from ${rel(p.t.localConfig.from)}: ${p.configKeys.join(', ')}`)
      if (p.kept.length) log(`  + local config kept from the current file: ${p.kept.map((l) => l.split('=')[0].replace(/^export\s+/, '').trim()).join(', ')}`)
    }
    log(`operator (shell env via op run, never written): ${operator.length ? operator.join(', ') : '-'}`)
    return 0
  }

  const writes = plans.filter((p) => !p.skip)
  if (writes.length === 0) {
    log(`secrets: no file-targeted keys; nothing to write. ${operator.length} operator keys reach commands through \`op run --env-file=${rel(cfg.template)} -- <command>\`.`)
    return 0
  }
  if (cfg.requireGitignored) for (const p of writes) assertGitignored(cfg.root, p.t.file)

  const examples = new Map()
  for (const p of writes) {
    if (!p.t.localConfig) continue
    const overlap = p.configKeys.filter((k) => owned.has(k))
    if (overlap.length) throw new Error(`local config keys must not be in the template: ${overlap.join(', ')}`)
    const example = parseVarsFile(readFileSync(p.t.localConfig.from, 'utf8')).values
    const blank = p.configKeys.filter((k) => (example.get(k) ?? '').trim() === '')
    if (blank.length) throw new Error(`blank or missing local config in ${rel(p.t.localConfig.from)}: ${blank.join(', ')}`)
    examples.set(p.target, example)
  }

  // Read only the secrets this run writes: operator keys and keys for skipped targets stay in 1Password.
  const needed = new Set(writes.flatMap((p) => p.names))
  const neededKeys = tpl.keys.filter((k) => needed.has(k.name))
  const values = new Map()
  if (neededKeys.length) {
    const input = buildInjectInput(text, tpl, needed)
    const vaults = [...new Set(neededKeys.map((k) => parseOpRef(k.ref).vault))].join(', ')
    let injected
    try {
      injected = run('op', ['inject'], { input, label: 'op inject' }).stdout
    } catch (error) {
      throw new Error(/not found on PATH/.test(error.message) ? error.message : `${error.message}\nIs \`op\` signed in with access to ${vaults}?`)
    }
    assertSingleLineInjection(input, injected, { keys: neededKeys, byTarget: tpl.byTarget })
    for (const [k, v] of parseResolvedVars(injected)) if (needed.has(k)) values.set(k, v)
    const missing = neededKeys.filter((k) => !values.has(k.name)).map((k) => k.name)
    if (missing.length) throw new Error(`1Password returned nothing for ${missing.join(', ')}`)
    const blank = neededKeys.filter((k) => (values.get(k.name) ?? '').trim() === '').map((k) => k.name)
    if (blank.length && !argv.includes('--allow-empty')) {
      throw new Error(`blank in 1Password: ${blank.join(', ')}\nFill them in, or pass --allow-empty for a partial local setup.`)
    }
  }

  for (const p of writes) {
    const reader = p.t.reader
    const secretLines = p.names.map((n) => `${n}=${formatDotenvValue(n, values.get(n) ?? '', reader)}`)
    const example = examples.get(p.target)
    const configLines = p.configKeys.map((k) => `${k}=${formatDotenvValue(k, example.get(k), reader)}`)
    const body = [
      `# Generated by \`${command(cfg, 'dev')}\` from ${rel(cfg.template)} (secrets-kit ${VERSION}).`,
      '# Do not edit. Change secrets in 1Password, then re-run.',
      '',
      ...(configLines.length ? [`# Local config from ${rel(p.t.localConfig.from)} (not in 1Password)`, ...configLines, ''] : []),
      ...(p.kept.length ? ['# Local config kept from the previous file (not in 1Password)', ...p.kept, ''] : []),
      ...(configLines.length || p.kept.length ? ['# Secrets from 1Password'] : []),
      ...secretLines,
      '',
    ].join('\n')
    writeSecretFile(p.t.file, body)
    const extra = configLines.length + p.kept.length
    log(`secrets: wrote ${rel(p.t.file)} (${p.names.length} secrets${extra ? `, ${extra} local config` : ''}, mode 600)`)
  }
  for (const p of plans) if (p.skip) log(`secrets: ${p.target} has no keys; ${rel(p.t.file)} not written`)
  log(`secrets: ${operator.length} operator keys stay in the shell env (op run), never in a file`)
  return 0
}
