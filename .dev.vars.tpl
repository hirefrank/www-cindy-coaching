# 1Password references for www-cindy-coaching. Values never live in this file.
# Vault `scratch-dev`, item `www-cindy-coaching`. See docs/secrets.md.
#
# Only keys that already have a value in 1Password belong here: `op run` fails
# when a reference cannot be resolved. `.env.example` is the full index.
# When a key gets a value in the vault (for example after a rotation), add its
# line below under the matching `# @target`.
#
# Build-time secrets (browser/Node env):
#   op run --env-file=.dev.vars.tpl -- pnpm build        # interactive, 1Password desktop app
#   pnpm run secrets:dev && pnpm build                    # headless: writes the gitignored .env
#
# `# @target` sets where each key goes. Targets: operator, astro, contact-form.
# `operator` is shell env only (never written into a file).
# `astro` is written to the gitignored root `.env`, which Astro/Vite load into
# `import.meta.env` without `op run`.
# `contact-form` would be written to workers/contact-form/.dev.vars for
# `wrangler dev`; no key uses it yet.
#
# COSMIC_WRITE_KEY stays in the 1Password item but is deliberately not listed
# here: nothing in the site or build reads it, so `op run` should not inject a
# write-capable CMS key into every build. Read it on demand (docs/secrets.md).

# @target operator,astro
COSMIC_BUCKET_SLUG=op://scratch-dev/www-cindy-coaching/COSMIC_BUCKET_SLUG
COSMIC_READ_KEY=op://scratch-dev/www-cindy-coaching/COSMIC_READ_KEY
