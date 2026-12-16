# Meno-Web production reference, 2026-12-16

The frontend source and tests on the production host included changes outside its last Git commit. This snapshot captures the deployed inputs, including the pre-send primary health check and mobile keyboard handling. The checksums below identify the active release on 16 December before the redesign. Use the snapshot commit to reproduce this release.

## Reproduce the static bundle

The host used Node 22.22.3, npm 10.9.8 and Vite 7.3.1. From the repository root run the following commands.

```sh
npm ci
npm test
npm run build
shasum -a 256 -c deploy/production/dist.sha256
```

The active HTML, both referenced bundles and both public SVGs matched a clean rebuild. Older assets kept available for existing browser sessions are outside this manifest.

## Frontend runtime

The public origin is https://meno.nsu.ru. The HTTP root redirects to HTTPS with 301. [frontend.conf](frontend.conf) contains the frontend locations of the HTTPS server. Place [the two shared includes](snippets) in the nginx snippets directory. Preserve the existing TLS settings, certificate renewal, and unrelated locations when integrating the fragment. Keep buffering and caching off for event streams.

Express serves the built SPA with `node server.js` from the repository root. The host listens on loopback. The public frontend settings are reproduced by [example.env](../../example.env) with the values below.

| Variable | Value |
| --- | --- |
| HOST | 127.0.0.1 (server default) |
| PORT | 9012 |
| BACKEND_URL | http://127.0.0.1:9006 |

These settings belong to the Node process. The browser calls relative /v1 endpoints. Supply the environment explicitly to the process manager. With Node 22 a foreground reproduction can use `node --env-file=example.env server.js` after building. The repository's [PM2 launcher](../../start.sh) is preserved. No PM2 state dump, host credentials, TLS keys, private environment, unrelated virtual hosts, logs or user data are part of this snapshot.

For a static release, retain the previous HTML and its referenced files. Publish the new immutable assets before switching the HTML. To roll back, restore the previous HTML with its original assets and leave existing browser data intact.
