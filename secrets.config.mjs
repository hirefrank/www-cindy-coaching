// Settings for the vendored secrets kit (vendor/secrets-kit). See vendor/secrets-kit/README.md.
export default {
  name: 'www-cindy-coaching',
  targets: {
    // Astro/Vite load a root `.env` into `import.meta.env` without `op run`, so `secrets:dev` writes the
    // Cosmic read keys there for headless builds. `.env` is gitignored; Vite expands `$VAR`, so use `expand`.
    astro: { file: '.env', reader: 'expand' },
    // Contact-form Worker bindings for `wrangler dev`. The site is a Cloudflare Pages project with no Worker
    // runtime. No key uses this target today.
    'contact-form': { file: 'workers/contact-form/.dev.vars' },
  },
  seedFrom: [{ file: '.env', reader: 'expand' }],
  workers: {
    'contact-form': { target: 'contact-form', name: 'mindful-balance-contact-form', cwd: 'workers/contact-form' },
  },
}
