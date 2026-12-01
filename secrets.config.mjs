// Settings for the vendored secrets kit (vendor/secrets-kit). See vendor/secrets-kit/README.md.
export default {
  name: 'www-cindy-coaching',
  targets: {
    // Today every key is a build-time `operator` key (`op run --env-file=.dev.vars.tpl -- pnpm build`), so no
    // .dev.vars is written until a contact-form key exists. The site itself is a Cloudflare Pages project with
    // no Worker runtime, so it has no target and no `secrets:push` entry.
    'contact-form': { file: 'workers/contact-form/.dev.vars' },
  },
  seedFrom: [{ file: '.env' }],
  workers: {
    'contact-form': { target: 'contact-form', name: 'mindful-balance-contact-form', cwd: 'workers/contact-form' },
  },
}
