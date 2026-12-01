// Settings for the vendored secrets kit (vendor/secrets-kit). See vendor/secrets-kit/README.md.
export default {
  name: 'www-cindy-coaching',
  targets: {
    // Today every key is a build-time `operator` key (`op run --env-file=.dev.vars.tpl -- pnpm build`), so no
    // .dev.vars is written until a worker-targeted key exists.
    worker: { file: '.dev.vars' },
  },
  seedFrom: [{ file: '.env' }],
  workers: {
    website: { target: 'worker', name: 'mindful-balance-website' },
    'contact-form': { target: 'worker', name: 'mindful-balance-contact-form', cwd: 'workers/contact-form' },
  },
}
