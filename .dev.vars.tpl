# 1Password references for www-cindy-coaching. Values never live in this file.
# Vault `scratch-dev`, item `www-cindy-coaching`. See docs/secrets.md.
#
# Only keys that already have a value in 1Password belong here: `op run` fails
# when a reference cannot be resolved. `.env.example` is the full index.
# When a key gets a value in the vault (for example after a rotation), add its
# line below under the matching `# @target`.
#
# Build-time secrets (browser/Node env, injected by `op run`):
#   op run --env-file=.dev.vars.tpl -- pnpm build
#
# `# @target` sets where each key goes. Targets: operator, worker.
# `operator` is shell env only (never written into a .dev.vars file).
# `worker` would be written to .dev.vars for `wrangler dev`; no key uses it yet.

# @target operator
COSMIC_BUCKET_SLUG=op://scratch-dev/www-cindy-coaching/COSMIC_BUCKET_SLUG
COSMIC_READ_KEY=op://scratch-dev/www-cindy-coaching/COSMIC_READ_KEY
COSMIC_WRITE_KEY=op://scratch-dev/www-cindy-coaching/COSMIC_WRITE_KEY
