import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { kitDir, loadTemplate } from './config.mjs'
import { parseVarsFile } from './template.mjs'
import { verifyVendor } from './vendor.mjs'

/**
 * CI-safe validation: the vendored kit matches its stamp, the config is sane, and the template parses. Never
 * calls 1Password.
 * @param {import('./config.mjs').Settings} cfg
 * @param {{ log?: (s: string) => void, dir?: string }} [deps]
 */
export function runCheck(cfg, { log = console.log, dir = kitDir } = {}) {
  const stamp = verifyVendor(dir)
  const loaded = loadTemplate(cfg)
  const rel = (p) => relative(cfg.root, p)
  for (const [target, t] of Object.entries(cfg.targets)) {
    if (!t.localConfig) continue
    if (!existsSync(t.localConfig.from)) throw new Error(`targets.${target}.localConfig.from: ${rel(t.localConfig.from)} is missing`)
    const example = parseVarsFile(readFileSync(t.localConfig.from, 'utf8')).values
    const missing = t.localConfig.keys.filter((k) => (example.get(k) ?? '').trim() === '')
    if (missing.length) throw new Error(`${rel(t.localConfig.from)} is missing or blank for local config keys: ${missing.join(', ')}`)
    if (loaded) {
      const overlap = t.localConfig.keys.filter((k) => loaded.tpl.keys.some((key) => key.name === k))
      if (overlap.length) throw new Error(`local config keys must not be in the template: ${overlap.join(', ')}`)
    }
  }
  const kit = stamp ? `secrets-kit ${stamp.version}` : 'secrets-kit (unvendored source)'
  if (!loaded) {
    log(`secrets: ${kit} ok; ${cfg.notes.noTemplate ?? `no ${rel(cfg.template)} yet (nothing to check)`}`)
    return 0
  }
  const counts = cfg.allTargets.map((t) => `${t} ${loaded.tpl.byTarget[t].length}`).join(', ')
  log(`secrets: ${kit} ok; ${rel(cfg.template)} ok — ${loaded.tpl.keys.length} refs (${counts})`)
  return 0
}
