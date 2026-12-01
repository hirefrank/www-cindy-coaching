# vendor/secrets-kit

Vendored copy of [hirefrank/secrets-kit](https://origin.cursor.com/hirefrank/secrets-kit). `VERSION.json`
records the version, source commit and a sha256 for every file, and `secrets:check` fails if this directory
does not match it.

Do not edit these files here. Change hirefrank/secrets-kit, tag a new version, then from a checkout of it run
`node bin/vendor.mjs <this repo's secrets root>` and commit the result. Repo-specific settings belong in
`secrets.config.mjs` next to the template, not in this directory.
