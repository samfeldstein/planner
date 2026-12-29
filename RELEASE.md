# Release

One repo. A merge to `main` is a release: Cloudflare Workers Builds builds it and deploys it to https://planner.samfeldstein.workers.dev/. Nothing is deployed by hand, and there is no release command.

## Every release

1. If the database version changed (IndexedDB's number, in `src/js/data/migrations.js`), export a backup on the phone before you merge. Read closed issue 20 first: a release from before the change that meets the upgraded database can't open it and says "Planner can't save on this device. Storage is blocked.", which is the wrong message (storage is fine, the page is too old). It can happen with two windows on a computer when one is hard-reloaded, or after a rollback across the change. Nothing is lost. Sam closed the issue as not planned on 2026-12-23, with this line so that it comes up again; the issue says to build the clearer message it describes before the first release that changes the database version.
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

Each release's files take about 170 KB on the phone. At a launch, when no other release is downloading or waiting, the running release's worker deletes the other releases' caches (`tidy` in `public/sw.js`). It never does it when a worker installs or starts: that once emptied a cache a newer release was still filling. An install fills its cache holding a lock (`planner-install`; a browser without Web Locks installs without it, and its worker never deletes) and `tidy` deletes only while holding the same one. Release caches are named `planner2-<release>`. Releases from before the lock (the version in Options is e83d3bdd39 or earlier) named theirs `planner-<release>`; `tidy` clears those too (issue 29), which is why such a release must not be deployed again (Rolling back, below). None of this can be seen on the phone: it is checked with a fake browser in Node (`tests/sw-install.test.js`), in Chrome (`tests/browser/update.html`, `first-install.html` and `old-caches.html`) and by reading WebKit's source, not on iOS. What the phone does show is that a release that takes the lock installs at all: the version in Options changes.

**Seen on an iPhone once:** on 2026-12-23 Options on Sam's iPhone showed release 163dd40f2f after a later start of the app, so an update has reached a phone. Still not known: how long iOS takes; whether a release that has downloaded and is waiting is still there after iOS itself ends the app, and starts at the next launch (how the app was closed that time wasn't recorded, and a release that arrives during the app's first session doesn't wait at all); and the blank-page case above. The tests show the waiting release starting at the next launch in Chrome, where a page being closed stands for the app being closed. WebKit's source reads as if it works: it saves a release to disk when its install finishes, and on its next start brings the saved one back as the running one (`SWServer::didFinishInstall` and `SWServer::addRegistrationFromStore`, read 2026-12-23 on WebKit's main branch, not on the phone's iOS). If the version in Options never changes after a release, however often the app is closed and opened, that step is failing on iOS. The way out needs nothing done on the phone: release a `public/sw.js` that calls `self.skipWaiting()` first thing in its `install` handler, which starts a new release as soon as it has downloaded, under the open app. The open app keeps showing the old version until its next launch, and the older releases' caches are cleared at that launch, not when the new worker takes over (`tests/browser/old-caches.html` runs this with the runner's build `S`). That hasn't been tried on a phone, and four checks fail on it by design and change with it: `tests/sw-install.test.js`, `tests/browser/update.html`, `tests/browser/boot-fail.html` and `tests/browser/old-caches.html` (where a release is expected to wait). The first of them is part of `npm test`, so the deploy is stopped until that test file is changed in the same commit. Keep the `install` handler on one line when adding the call: the browser test runner makes its build `S` by finding the start of that line, and stops every page if it can't.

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

Both are safe while the database version is unchanged and the older code is from after the install lock, which came with pull request 30 on 2026-12-23 (commit b37a1ef, merged as b5ad250). Don't go back to code from before that, by either route: its install takes no lock, so the running release could clear the cache it is filling. The app would then open only with a network until the next release. No todos would be lost.

If the database version changed, older code can't open the newer database, so don't roll back: fix it with a new release.

## The push Worker

`push/` is deployed separately and by hand, never by a merge. Redeploy it only when `push/` changes: `cd push && npx wrangler deploy`. Setup and notes are in `push/README.md`.

## Moving to a custom domain later

The app's address is its workers.dev one: the Worker's name plus the account's subdomain. The todos belong to that address, so a new address is a new, empty app. The two are separate installs with separate data, and nothing moves by itself; a backup file carries the todos and groups across (the phone steps below). The app moved this way once, from GitHub Pages to Cloudflare, on 2026-12-23.

Before a move to a name on `samfeldstein.com`:

1. Check that no redirect rule in the zone matches the new hostname. On 2026-12-23 the only one matched `www.samfeldstein.com`; the rule that sent every hostname to samfeldstein.xyz is gone.
2. Add the custom domain to `wrangler.jsonc` and change the two checks in `tools/check-build.mjs` that hold the app to one address. Keep the workers.dev address working until the phone has moved.
3. Add the new origin to `ORIGINS` in `push/index.js` and to the lists in `tests/push.test.js` that check it, put the new address in `VAPID_SUBJECT` in `push/wrangler.jsonc`, deploy the push Worker, and change the default address in `tools/check-live.mjs`.

Then, on the phone, once `node tools/check-live.mjs` passes for the new address:

1. In the app at the old address, open Options. If the badge is on, turn it off, or both apps will send the morning notification and the old one's subscription stays stored in the push Worker.
2. Still in Options, tap Back up and save the file.
3. Move the old app's icon to another Home Screen page. Both apps have the same name and icon.
4. Open the new address in Safari, tap Share, and choose Add to Home Screen.
5. Open the new app from the Home Screen. Tap Options, then Import backup, and choose the file.
6. Check the todos and groups against the old app.
7. Turn the badge on in the new app's Options. The push Worker must have been deployed with the new address first (step 3 of the list before the move).
8. Use only the new app from here, since changes in one don't reach the other. Keep the old one until you're satisfied. Deleting it deletes its data.

What doesn't come across:

- Today's checked-off todos. The "n of m" count restarts that day.
- The Show Upcoming setting.
- The badge. It has to be turned on again (phone step 7).

Once the phone has moved, take the old address out of `ORIGINS` and the tests, and redeploy the push Worker. Not before: the badge is turned off through it (phone step 1).

The address is written only in the places named above, apart from the docs. The page asks search engines not to list it (`<meta name="robots" content="noindex">` in `src/pages/index.astro`). If the app goes public, take that out along with the check for it in `tools/check-build.mjs`, which fails the build without it.

## Rules

- **The build fails on purpose** if `dist/` holds anything outside the allowlist in `tools/stamp.mjs`. That includes a `_headers` file and any file whose name starts with a dot, since Cloudflare would publish it. The one exception is the Finder's `.DS_Store`, which the build deletes from `dist/`.
- **iOS launch images:** the app has none. If they are added later, it may have to be removed from the Home Screen and added again to show them. Removing it deletes its data, so export a backup first.
- **Personal data stays out:** `.gitignore` lists the export and import files from the assistant app the first todos came from (`assistant-export.json`, `planner-import.json`). Keep any new personal file listed there.
