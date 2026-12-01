import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseTemplate } from './template.mjs'

/**
 * Repo settings live in `secrets.config.mjs` next to the template, so the vendored kit is identical in every
 * repo. See README.md for every field.
 * @typedef {{ file: string, reader?: 'literal' | 'expand', preserveLocalConfig?: boolean,
 *   localConfig?: { from: string, keys: string[] } }} TargetFile
 * @typedef {{ target: string, name: string | (() => string), cwd?: string, args?: string[], passName?: boolean }} WorkerConfig
 * @typedef {{ name: string, template?: string, optionalTemplate?: boolean, runner?: string | null,
 *   targets?: Record<string, TargetFile>, forbiddenKeyPrefixes?: string[], requireGitignored?: boolean,
 *   seedFrom?: { file: string, reader?: 'literal' | 'expand' }[], workers?: Record<string, WorkerConfig>,
 *   notes?: Record<string, string> }} Config
 */

/** Directory holding secrets.config.mjs: the vendored kit lives in <root>/vendor/secrets-kit. */
export const kitDir = dirname(fileURLToPath(import.meta.url))
export const defaultRoot = resolve(kitDir, '..', '..')

const FIELDS = new Set(['name', 'template', 'optionalTemplate', 'runner', 'targets', 'forbiddenKeyPrefixes',
  'requireGitignored', 'seedFrom', 'workers', 'notes'])

/** @param {string} root */
export async function loadConfig(root = defaultRoot) {
  const path = join(root, 'secrets.config.mjs')
  if (!existsSync(path)) throw new Error(`no secrets.config.mjs in ${root}`)
  const mod = await import(pathToFileURL(path).href)
  return normalizeConfig(mod.default, root)
}

/**
 * Validate a config object and fill in defaults. Paths are resolved against `root`.
 * @param {Config} raw
 * @param {string} root
 */
export function normalizeConfig(raw, root) {
  if (!raw || typeof raw !== 'object') throw new Error('secrets.config.mjs must `export default` an object')
  for (const key of Object.keys(raw)) if (!FIELDS.has(key)) throw new Error(`secrets.config.mjs: unknown field "${key}"`)
  if (typeof raw.name !== 'string' || !raw.name) throw new Error('secrets.config.mjs: `name` is required')
  const inside = (p, what) => {
    if (typeof p !== 'string' || p === '' || isAbsolute(p)) throw new Error(`secrets.config.mjs: ${what} must be a relative path`)
    const abs = resolve(root, p)
    if (relative(root, abs).startsWith('..')) throw new Error(`secrets.config.mjs: ${what} must stay inside the repo`)
    return abs
  }
  const reader = (r, what) => {
    if (r === undefined) return 'literal'
    if (r !== 'literal' && r !== 'expand') throw new Error(`secrets.config.mjs: ${what}.reader must be "literal" or "expand"`)
    return r
  }
  const targets = {}
  for (const [target, t] of Object.entries(raw.targets ?? {})) {
    if (target === 'operator') throw new Error('secrets.config.mjs: `operator` is built in (shell env only) and has no file')
    if (!/^[a-z][a-z0-9-]*$/.test(target)) throw new Error(`secrets.config.mjs: bad target name "${target}"`)
    if (t.preserveLocalConfig && t.localConfig) throw new Error(`secrets.config.mjs: targets.${target} sets both preserveLocalConfig and localConfig`)
    let localConfig = null
    if (t.localConfig) {
      if (!Array.isArray(t.localConfig.keys) || t.localConfig.keys.length === 0) throw new Error(`secrets.config.mjs: targets.${target}.localConfig.keys must list keys`)
      localConfig = { from: inside(t.localConfig.from, `targets.${target}.localConfig.from`), keys: [...t.localConfig.keys] }
    }
    targets[target] = { file: inside(t.file, `targets.${target}.file`), reader: reader(t.reader, `targets.${target}`),
      preserveLocalConfig: Boolean(t.preserveLocalConfig), localConfig }
  }
  const allTargets = ['operator', ...Object.keys(targets)]
  const workers = {}
  for (const [key, w] of Object.entries(raw.workers ?? {})) {
    if (!allTargets.includes(w.target) || w.target === 'operator') throw new Error(`secrets.config.mjs: workers.${key}.target must be one of ${Object.keys(targets).join(', ') || '(no file targets)'}`)
    if (typeof w.name !== 'string' && typeof w.name !== 'function') throw new Error(`secrets.config.mjs: workers.${key}.name must be a string or function`)
    workers[key] = { target: w.target, name: w.name, cwd: w.cwd ? inside(w.cwd, `workers.${key}.cwd`) : root,
      args: [...(w.args ?? [])], passName: Boolean(w.passName) }
  }
  const first = Object.values(raw.targets ?? {})[0]
  const seedFrom = (raw.seedFrom ?? [{ file: first?.file ?? '.env', reader: first?.reader }]).map((s, i) => ({
    file: inside(s.file, `seedFrom[${i}].file`), reader: reader(s.reader, `seedFrom[${i}]`) }))
  return {
    root,
    name: raw.name,
    template: inside(raw.template ?? '.dev.vars.tpl', 'template'),
    optionalTemplate: Boolean(raw.optionalTemplate),
    runner: raw.runner === undefined ? 'bun run' : raw.runner,
    targets,
    allTargets,
    forbiddenKeyPrefixes: [...(raw.forbiddenKeyPrefixes ?? [])],
    requireGitignored: raw.requireGitignored !== false,
    seedFrom,
    workers,
    notes: { ...(raw.notes ?? {}) },
  }
}

/** @typedef {ReturnType<typeof normalizeConfig>} Settings */

/** How to tell a person to run a subcommand: `bun run secrets:dev`, or the direct cli path when there are no scripts. */
export function command(cfg, sub) {
  return cfg.runner === null ? `node vendor/secrets-kit/cli.mjs ${sub}` : `${cfg.runner} secrets:${sub}`
}

/** Read and parse the template, or return null when it is optional and absent. */
export function loadTemplate(cfg) {
  if (!existsSync(cfg.template)) {
    if (cfg.optionalTemplate) return null
    throw new Error(`${relative(cfg.root, cfg.template)} is missing`)
  }
  const text = readFileSync(cfg.template, 'utf8')
  const tpl = parseTemplate(text, { targets: cfg.allTargets, forbiddenKeyPrefixes: cfg.forbiddenKeyPrefixes,
    file: relative(cfg.root, cfg.template) })
  return { text, tpl }
}
