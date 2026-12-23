// Precache every file of the release at install. Once this worker is the active one, every navigation gets the cached
// page and every listed file comes from the cache, with no network; a request for anything else on this origin goes to
// the network.
// Also shows the daily push: a notification, plus the Home Screen badge from the page's forecast.
// This stays a classic script (installed phones update it as one), so it imports nothing.
// tools/stamp.mjs stamps VERSION (a hash of the release's files and of this one) and ASSETS, so every release that
// changes any of them changes this file's bytes and installs a fresh cache. Unstamped (dev), ASSETS is empty and this
// worker does nothing.

const VERSION = '__VERSION__';
const ASSETS = [/*__ASSETS__*/]; // [path, SHA-256] pairs; the page is './', because Cloudflare redirects index.html
const CACHE = `planner-${VERSION}`;

const abs = (path) => new URL(path, self.location).href;

async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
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
  })());
});

// No activate or message handler, on purpose. This worker never takes over a running page (it never skips its wait and
// never claims one): the browser starts it the next time the app is launched fresh, so a controlled page only ever runs
// under the release it came from. (The first session's page has no worker at all, so a release that arrives during it
// becomes the active one at once, and that page goes on using the network.) And it never deletes another release's
// cache: a worker activating while a newer one was still installing once emptied the cache that one was filling. An
// old cache costs about 170 KB.

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!ASSETS.length || req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;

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
