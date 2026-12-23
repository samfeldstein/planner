# Planner

An iPhone PWA for todos: installable, offline, no accounts, and nothing loaded from other hosts. Data lives in the browser (IndexedDB); export and import are plain JSON. The one optional server piece is a small push Worker (`push/`) for the daily badge and notification.

Live: https://planner.samfeldstein.workers.dev/

It is built with Astro and Svelte into static files, served by a Cloudflare Worker with no script. The dependencies are all dev dependencies: `astro`, `svelte`, `@astrojs/svelte`, and `wrangler`.

## Layout

| Path | Purpose |
|---|---|
| `src/pages/index.astro` | The one page: the head, the install guide, and the app's mount point |
| `src/components/` | The screens, drawn by one Svelte island (`App.svelte`) |
| `src/js/` | Plain ES modules: dates and repeats (`core/`), storage and backup (`data/`), and the rest of the app |
| `public/` | Copied into the build: CSS, fonts, icons, the manifest, and the service worker (`sw.js`), which the build then stamps with the release's hash and file list |
| `astro.config.mjs` | Build settings and the page's Content Security Policy (CSP) |
| `wrangler.jsonc` | The Cloudflare Worker `planner` that serves `dist/` at its workers.dev address |
| `dist/` | The built app (generated, not committed) |
| `push/` | The optional push Worker for the daily badge (see `push/README.md`) |
| `tests/` | Node's built-in test runner; `tests/browser/` holds the pages run in headless Chrome |
| `tools/` | The release stamp, build and live checks, the browser test runner, the icon generator, and a one-off importer |
| `docs/` | The old app, frozen (below) |
| `plans/`, `design.md` | Design notes |

Open items are [GitHub issues](https://github.com/samfeldstein/planner/issues). Deploying is in `RELEASE.md`.

**The old app:** `docs/` is the last plain HTML release, still served by GitHub Pages at https://samfeldstein.github.io/planner/ with its own separate data. It is frozen: never edit or rebuild it. A test compares it with a saved copy. `RELEASE.md` has the steps for moving from it.

## Run

Needs Node 22.23.4 or later.

```bash
npm install
npm run dev            # dev server with live reload on :8766
npm test               # tests in five timezones, then a build and checks on it
npm run test:browser   # builds, then runs the browser tests in headless Chrome
```

The browser tests look for Chrome at its usual place on a Mac. Anywhere else, set `CHROME` to the browser binary. As root in a container, also set `CI=1`.

**On your phone:** run `npm run dev` and open the network address it prints, in Safari on the same Wi-Fi (allow node through the Mac's firewall if asked). It has to be a private address (`192.168.…`, `10.…`, or `172.16.…` to `172.31.…`); the app won't run on any other http address. Edits reload the page. It's a Safari tab on plain http, so there's no service worker (no offline, badge, or update check), its data is separate from the installed app (start empty, or import a backup), and it's lost if the Mac's address changes. A swipe that starts at the screen's left edge may go back a page in Safari.

## Fork it

1. Fork. Your app's address will be `https://planner.<your-subdomain>.workers.dev/`: the Worker's `name` in `wrangler.jsonc`, then your Cloudflare account's workers.dev subdomain. Put it in `tools/check-live.mjs` (the default address) and in `VAPID_SUBJECT` in `push/wrangler.jsonc`. The build doesn't need it.
2. Set up your own push Worker with `push/README.md`, with your address in `ORIGINS` in `push/index.js` and in the lists in `tests/push.test.js` that check it. The app ships pointing at the one named in `src/js/features/badge.js`, which only answers this app's addresses.
3. Connect the repo to Cloudflare Workers Builds with the settings in `RELEASE.md`. A push to `main` then builds and deploys.

## License

MIT, see `LICENSE`. The Kalam font is separate; see below.

## Fonts

Kalam by Indian Type Foundry, SIL Open Font License 1.1.
