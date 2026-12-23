# Release

One repo. A merge to `main` is a release: Cloudflare Workers Builds builds it and deploys it to https://planner.samfeldstein.workers.dev/. Nothing is deployed by hand, and there is no release command.

## Every release

1. If the database version changed (IndexedDB's number, in `src/js/data/migrations.js`), export a backup on the phone before you merge.
2. Run `npm test` and `npm run test:browser`. The browser tests need Chrome, so the deploy build doesn't run them.
3. Merge to `main`. Cloudflare runs `npm test` and then `npx wrangler deploy`. A failing test stops the deploy, and the running release stays up.
4. Check the build's result in the Cloudflare dashboard (Workers & Pages, `planner`). A failed build may not send an email.
5. Run `node tools/check-live.mjs`. It compares every file the live site serves with the list in `sw.js`, and checks the redirects and the 404. Every line should say PASS. A WARN on the `http://` line means the page is also served over http; the app goes to https itself, so nothing breaks.

If step 5 fails right after a deploy, wait a minute and run it again: Cloudflare can serve files from two releases while a deploy is under way.

## How a phone gets a release

The installed app checks for a new version when it is opened and each time it comes back into view. It downloads the whole release beside the one that is running and checks every file. If any file is missing or wrong it keeps the version it has and tries again at the next check.

The new version starts the next time the app is launched fresh: after it has been swiped away in the app switcher, or after iOS has put it out of memory. No update switches or reloads the running app, so nothing changes while someone is typing. How long iOS keeps the app alive isn't known; it can be days.

To get a release onto the phone at once: open the app and give it a few seconds to download, swipe it away, and open it again. Options shows the version, which changes whenever the app's files do.

A release whose app can't start shows "Planner couldn't start. Close it and open it again." It still checks for a newer release, so once a fix is deployed: open the app, give it a few seconds to download, close it and open it again. A release broken badly enough to show a blank page can't check by itself; the browser checks when the app is launched, so the fix takes one more close and open (seen in Chrome, not on a phone).

Each release leaves its files on the phone, about 170 KB. Nothing deletes old ones yet (issue 19).

**Not checked on an iPhone yet:** that a release which has downloaded and is waiting is still there after iOS ends the app, and starts at the next launch. The tests show it in Chrome, where a page being closed stands for the app being closed. WebKit's source reads as if it works: it saves a release to disk when its install finishes, and on its next start brings the saved one back as the running one (`SWServer::didFinishInstall` and `SWServer::addRegistrationFromStore`, read 2026-12-23 on WebKit's main branch, not on the phone's iOS). If the version in Options never changes after a release, however often the app is closed and opened, that step is failing on iOS. The way out needs nothing done on the phone: release a `public/sw.js` that calls `self.skipWaiting()` first thing in its `install` handler, which starts a new release as soon as it has downloaded, under the open app. The open app keeps showing the old version until its next launch. That hasn't been tried on a phone, and three checks fail on it by design and change with it: `tests/sw-install.test.js`, `tests/browser/update.html` and `tests/browser/boot-fail.html`.

One reload is left in the app, and it isn't an update: with the app open in two windows on a computer, a window reloads when the other one starts a release that has a newer database. That needs the first window to be in its first session, before any version is installed, or the other window to be reloaded past its worker (a hard reload); otherwise an open window keeps a new release waiting. After a hard reload the first window comes back on its old release and says storage is blocked until every window is closed (issue 20). An installed iPhone app has one window.

## Build settings

In Cloudflare, on the Worker `planner`, Settings, Builds:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Build command | `npm test` |
| Deploy command | `npx wrangler deploy` |
| Builds for other branches | off |

The Worker's name must match `name` in `wrangler.jsonc`, or the build fails. `npm test` leaves the built app in `dist/`, which is what the deploy uploads. `.nvmrc` picks the Node version.

**No branch previews yet.** Previews should sit behind a sign-in, and an installed app's manifest and service worker requests can't pass one. How to preview a change on the phone is still open. Until then, test locally (`README.md`).

## Rolling back

Revert the change on `main`, which deploys the older code as a new release. Cloudflare's own rollback (the Worker, Deployments) is quicker, but the next merge to `main` deploys whatever `main` holds, so revert there too.

Both are safe while the database version is unchanged. If it changed, older code can't open the newer database, so don't roll back: fix it with a new release.

## The push Worker

`push/` is deployed separately and by hand, never by a merge. Redeploy it only when `push/` changes: `cd push && npx wrangler deploy`. Setup and notes are in `push/README.md`.

## Moving from the GitHub Pages app

The old app at https://samfeldstein.github.io/planner/ and the new one are separate installs with separate data. Nothing moves by itself; a backup file carries the todos and groups across. Run `node tools/check-live.mjs` before you start.

On the phone:

1. In the old app, open Options. If the badge is on, turn it off, or both apps will send the morning notification.
2. Still in Options, tap Back up and save the file.
3. Move the old app's icon to another Home Screen page. Both apps have the same name and icon.
4. Open https://planner.samfeldstein.workers.dev/ in Safari, tap Share, and choose Add to Home Screen.
5. Open the new app from the Home Screen. Tap Options, then Import backup, and choose the file.
6. Check the todos and groups against the old app.
7. Turn the badge on in the new app's Options. The push Worker must have been deployed with the new address first (`push/README.md`).
8. Use only the new app from here, since changes in one don't reach the other. Keep the old one until you're satisfied. Deleting it deletes its data.

What doesn't come across:

- Today's checked-off todos. The "n of m" count restarts that day.
- The Show Upcoming setting.
- The badge. It has to be turned on again (step 7).

## Moving to a custom domain later

The app's address is its workers.dev one: the Worker's name plus the account's subdomain. The todos belong to that address, so a new address is a new, empty app, and moving means the same steps as above: back up, add the new address to the Home Screen, import, turn the badge on again.

Before a move to a name on `samfeldstein.com`:

1. Narrow the zone's redirect rule "To samfeldstein.xyz". It matches every hostname in the zone, so it would send the planner's hostname to the personal site.
2. Add the custom domain to `wrangler.jsonc` and change the two checks in `tools/check-build.mjs` that hold the app to one address. Keep the workers.dev address working until the phone has moved.
3. Add the new origin to `ORIGINS` in `push/index.js` and to the lists in `tests/push.test.js` that check it, put the new address in `VAPID_SUBJECT` in `push/wrangler.jsonc`, deploy the push Worker, and change the default address in `tools/check-live.mjs`.

Those are the only places the address is written, apart from the docs. The page asks search engines not to list it (`<meta name="robots" content="noindex">` in `src/pages/index.astro`). If the app goes public, take that out along with the check for it in `tools/check-build.mjs`, which fails the build without it.

## Rules

- **The old app is frozen.** Never edit or rebuild `docs/`. GitHub Pages republishes it on every push to `main`, and `tests/old-app.test.js` fails if a file in it changes.
- **Keep the repo public and named `planner`** while the old app is in use. Its address depends on the name.
- **Account hygiene:** every GitHub Pages site on the account shares the old app's origin (`<user>.github.io`), so they share its storage. Keep no other untrusted or experimental Pages sites there while the old app is in use.
- **The build fails on purpose** if `dist/` holds anything outside the allowlist in `tools/stamp.mjs`. That includes a `_headers` file and any file whose name starts with a dot, since Cloudflare would publish it. The one exception is the Finder's `.DS_Store`, which the build deletes from `dist/`.
- **iOS launch images:** the app has none. If they are added later, it may have to be removed from the Home Screen and added again to show them. Removing it deletes its data, so export a backup first.
- **Personal data stays out:** `.gitignore` lists the old-app export and import files. Keep any new personal file listed there.
