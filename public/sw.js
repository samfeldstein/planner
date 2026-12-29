// Precache every file of the release at install. Once this worker is the active one, every navigation gets the cached
// page and every listed file comes from the cache, with no network; a request for anything else on this origin goes to
// the network.
// Also shows the daily push: a notification, plus the Home Screen badge from the page's forecast.
// This stays a classic script (installed phones update it as one), so it imports nothing.
// tools/stamp.mjs stamps VERSION (a hash of the release's files and of this one) and ASSETS, so every release that
// changes any of them changes this file's bytes and installs a fresh cache. Unstamped (dev), ASSETS is empty and this
// worker does nothing.
// Old releases' caches are cleared at a launch (tidy, below), never when a worker installs or starts.

const VERSION = '__VERSION__';
const ASSETS = [/*__ASSETS__*/]; // [path, SHA-256] pairs; the page is './', because Cloudflare redirects index.html
// A release cache. The prefix is planner2- since the release that began clearing old ones: every cache with it was
// filled under LOCK (or by a worker that could not take it, see withLock), and tidy clears them. Releases
// before that filled planner-<hash> with no lock. tidy clears those too (issue 29), so no release from before the lock
// may be deployed again: nothing would keep tidy off the cache it was filling (RELEASE.md, Rolling back).
const PREFIX = 'planner2-';
const OLD_NAME = /^planner-[0-9a-f]{10}$/;
const CACHE = `${PREFIX}${VERSION}`;
// Held by an install while it fills its cache, and by tidy while it deletes.
const LOCK = 'planner-install';

const abs = (path) => new URL(path, self.location).href;

async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Fills this release's cache.
async function fill() {
  const cache = await caches.open(CACHE);
  // Fetch past the HTTP cache; any failure fails the install and keeps the old version. A 200 isn't enough: during a
  // deploy it can be a neighbouring release's file, and browsers refuse a redirected response for a navigation.
  await Promise.all(ASSETS.map(async ([path, hash]) => {
    const res = await fetch(new Request(`${abs(path)}?v=${VERSION}`, { cache: 'reload' }));
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    if (res.redirected) throw new Error(`${path}: redirected`);
    if (await sha256(await res.clone().arrayBuffer()) !== hash) throw new Error(`${path}: not this release's file`);
    await cache.put(abs(path), res);
  }));
}

// Runs fn holding LOCK, so a cache is never deleted while it is being filled (tidy holds the same lock). Where there
// are no Web Locks, or the request is refused, fn runs without it: a fault in locks must not stop every later update.
async function withLock(fn) {
  let started = false;
  const run = () => { started = true; return fn(); };
  try {
    return await navigator.locks.request(LOCK, run);
  } catch (err) {
    if (started) throw err; // the install itself failed
    return fn();
  }
}

self.addEventListener('install', (event) => { event.waitUntil(withLock(fill)); });

// No activate or message handler, on purpose. This worker never takes over a running page (it never skips its wait and
// never claims one): the browser starts it the next time the app is launched fresh, so a controlled page only ever runs
// under the release it came from. (The first session's page has no worker at all, so a release that arrives during it
// becomes the active one at once, and that page goes on using the network.) And nothing is deleted when a worker
// installs or starts: a worker that deleted other caches as it started once emptied the cache a newer one was filling.

// Deletes the other releases' caches, about 170 KB each. Called at a launch, which the browser hands only to the
// active worker, so CACHE is the active release's and is the one kept. It deletes only if no release is installing or
// waiting (theirs must stay), and only holding LOCK: this worker hears of a new install by a message, and in that
// moment the install could already be opening a cache of a name about to be deleted (a revert brings an old name back).
// The lock is asked for without waiting; if an install holds it, a later launch clears instead. A worker without Web
// Locks never deletes.
async function tidy() {
  await navigator.locks.request(LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    const old = (await caches.keys()).filter((name) => (name.startsWith(PREFIX) || OLD_NAME.test(name)) && name !== CACHE);
    const { installing, waiting, active } = self.registration;
    if (installing || waiting || active !== self.serviceWorker) return;
    await Promise.all(old.map((name) => caches.delete(name))); // nothing is awaited between the check and the deletes
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!ASSETS.length || req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;

  // Beside the answer, never before it, and a failure here is nobody's problem.
  if (req.mode === 'navigate') event.waitUntil(tidy().catch(() => {}));

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req.mode === 'navigate' ? abs('./') : req.url);
    return hit ?? fetch(req);
  })());
});

// Daily push. The page keeps a forecast of due counts in the 'badge-counts' cache (features/badge.js).
// These two copy core/badge.js and core/date.js's todayLocal; tests/badge.test.js keeps them equal.
function notificationText(n) {
  const title = n === null || n === undefined ? 'Open Planner to see today'
    : n === 0 ? 'Nothing due today'
    : `${n} ${n === 1 ? 'item' : 'items'} due today`;
  return { title };
}

function localDay(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${String(now.getFullYear()).padStart(4, '0')}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Today's count from the forecast, or null (unknown) if it is missing or unreadable.
async function todaysCount() {
  try {
    const cache = await caches.open('badge-counts');
    const res = await cache.match(abs('badge-counts.json'));
    const n = res ? (await res.json())[localDay()] : null;
    return Number.isInteger(n) ? n : null;
  } catch {
    return null;
  }
}

async function quietly(fn) {
  try { await fn(); } catch { /* a badge or close failure must not stop the notification */ }
}

// Every push must show a notification, or iOS drops the subscription after about three.
self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    const n = await todaysCount();
    // An unknown count clears the badge rather than leaving an old number up.
    await quietly(() => (n ? self.navigator.setAppBadge(n) : self.navigator.clearAppBadge()));
    await quietly(async () => {
      for (const old of await self.registration.getNotifications({ tag: 'daily' })) old.close();
    });
    const { title } = notificationText(n);
    await quietly(() => self.registration.showNotification(title, { tag: 'daily', icon: abs('icons/180.png') }));
    // The page's Badge block warns when no push has come for over 26 hours.
    await quietly(async () => {
      const cache = await caches.open('badge-counts');
      await cache.put(abs('badge-last-push.json'), new Response(JSON.stringify(new Date().toISOString()), { headers: { 'content-type': 'application/json' } }));
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    await quietly(async () => {
      const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0];
      if (open) await open.focus();
      else await self.clients.openWindow(abs('./'));
    });
  })());
});
