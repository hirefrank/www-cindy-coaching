#!/usr/bin/env node
// secrets-kit command line: check | dev | seed | push | version. Repo settings: <root>/secrets.config.mjs.
import { runCheck } from './check.mjs'
import { loadConfig } from './config.mjs'
import { runDev } from './dev.mjs'
import { runPush } from './push.mjs'
import { runSeed } from './seed.mjs'
import { VERSION } from './version.mjs'

const [sub, ...rest] = process.argv.slice(2)
const commands = {
  check: (cfg) => runCheck(cfg),
  dev: (cfg) => runDev(cfg, rest),
  seed: (cfg) => runSeed(cfg, rest),
  push: (cfg) => runPush(cfg, rest),
}
try {
  if (sub === 'version' || sub === '--version') {
    console.log(VERSION)
    process.exit(0)
  }
  if (!sub || !Object.hasOwn(commands, sub)) {
    console.error('usage: cli.mjs <check|dev|seed|push|version> [...]')
    process.exit(1)
  }
  if (sub === 'check' && rest.length) throw new Error(`check takes no arguments (got ${rest.join(' ')})`)
  const cfg = await loadConfig()
  process.exitCode = commands[sub](cfg)
} catch (error) {
  console.error(`secrets: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
