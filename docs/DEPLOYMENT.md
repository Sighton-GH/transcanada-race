# Strictly free Cloudflare deployment

The game is live at <https://transcanadarace.sighton.ca>: the owner's Cloudflare account builds and deploys every push to `main`. It does so whether or not the checks on GitHub pass, so run them before pushing (`npm run verify`). The full game remains pre-release; a live build does not satisfy its release gates.

## Static build

```sh
npm ci
npm run build
npm run audit:budget
```

Output is `dist/`. `build-manifest.json` records the source SHA, dirty-worktree flag and SHA-256 of each asset. The project budget is at most **18,000 files**, **24 MiB per file** and a 4 GiB distribution target; these leave margin under the documented Pages free-plan limits of 20,000 files and 25 MiB per asset. No service worker, analytics collector, external runtime CDN, database, subscription or billing-enabled runtime dependency is configured.

## Automatic deployment from `main`

Connect the repository in the Cloudflare dashboard (Workers & Pages, Create
application, import a Git repository). Workers and Pages are separate projects;
either one is enough, and both can watch the same repository. `.node-version`
pins the Node.js version used by CI for both build systems. No secrets or
bindings are needed. One optional build variable, `SITE_URL`, is described below.

| Setting | Workers | Pages |
| --- | --- | --- |
| Project name | `transcanada-race` (must match `wrangler.jsonc`) | any free name |
| Production branch | `main` | `main` |
| Framework preset | not applicable | None |
| Build command | `npm run build && npm run audit:budget` | `npm run build && npm run audit:budget` |
| Deploy command | `npx wrangler deploy` | not applicable |
| Build output directory | from `wrangler.jsonc` | `dist` |
| Root directory | repository root | repository root |

The budget audit stops a deployment whose files exceed the project limits.
`wrangler.jsonc` is the Workers configuration. Do not add
`pages_build_output_dir` to it: that key makes it a Pages configuration and
conflicts with the Workers `assets` settings. Pages takes its output directory
from the dashboard instead.

## Search engines

Cloudflare's own build of `main` uses the live address above. For any other site
set the build variable `SITE_URL` to its public address, for example
`https://race.example.ca` (https, no path); it also wins over the live address.
With an address the build adds canonical and
share-image addresses to both pages and writes `sitemap.xml`. Without it the
pages can still be indexed, but those parts are left out: that is how a build on
your own computer or of another branch comes out. A malformed value stops the build. After the first deployment, add the site in Google Search
Console and submit `/sitemap.xml`. The tags are built in
`scripts/site-metadata.mjs`.

## What browsers keep

`public/_headers` lets a browser keep every file whose name carries the sum of its contents for a year, since a
changed file gets a new name. The manifests and pages are asked for again each time. The packaged roads share a
folder with a manifest, so the build adds a rule for each of them by name (`scripts/route-headers.mjs`). Cloudflare
reads at most 100 rules; `tests/bug-hunt-december-render.test.ts` checks which files are covered.

## Cloudflare Pages

For an authorized Pages project, use build command `npm run build`, output directory `dist`, and Node.js 24. The `_headers` and `404.html` files are copied from `public`. Do not enable Functions or a paid plan. For a reviewed local distribution, the supported CLI command is:

```sh
npx wrangler pages deploy dist --project-name transcanada-race
```

The account/project must be selected by the owner or already authorized. This document is not evidence that account-specific deployment has been tested.

## Workers Static Assets

`wrangler.jsonc` defines static assets without a Worker entry point, KV, D1, R2, Durable Objects or paid bindings. For an authorized account/project:

```sh
npx wrangler deploy
```

Keep requests served by static assets. Do not add a Worker request path merely for routing; dynamic Worker executions have different quotas. Do not enable Workers Paid, R2 billing, a credit card, or a paid dependency to make a test pass. Unknown requests return the real 404 document.

## Local preview verification

Run Workers with the repository configuration and the exact artifact in its
configured `dist/` directory. For Pages, use a separate local Wrangler
installation outside the repository with a Pages config containing
`pages_build_output_dir: "./dist"` and a copy of the same artifact in
`dist/`. Run `wrangler dev --local` for Workers and `wrangler pages dev`
from the isolated Pages directory. Bind both to loopback on distinct ports.
Compare the served `/build-manifest.json` byte for byte with the artifact
before judging requests. The pinned Pages emulator served the repository's
older Workers artifact when Wrangler itself was installed under the
repository, even with a separate Pages working directory.

Both isolated previews passed the manifest, home page, route manifest and
missing tile checks. Wrangler 4.54.0 fell back to compatibility date
2025-12-10 for both local runtimes. These results cover local HTTP behavior.
[Local verification evidence](../evidence/recovery-20261207/codex-handoff-verification.json).

## Required live verification

After an authorized deployment, verify HTTPS, MIME types, the content security policy, production boot, actual driving, save/reload, cache validation, all package checksums, unknown-path 404 behavior, request counts and deployment file sizes. Record the deployed URL, exact SHA/build hash and actual browser evidence. Repeat on both hosting paths to the extent the owner authorizes. G18 stays open until the required evidence exists.

Both free targets document 20,000 files and 25 MiB per individual asset.
Recheck these limits before deployment.
[Pages limits](https://developers.cloudflare.com/pages/platform/limits/),
[Workers limits](https://developers.cloudflare.com/workers/platform/limits/#static-assets),
[Static Assets billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/).
