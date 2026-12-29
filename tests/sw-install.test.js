// The service worker's install and navigation handling, run in node:vm as badge.test.js runs its push handler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const template = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const ROOT = 'https://x.test/';
const FILES = { './': '<!doctype html>page', 'css/app.css': 'body{}' };
const ASSETS = Object.entries(FILES).map(([path, text]) => [path, sha256(text)]);

// Cache Storage, plus what the tests need to see: `log` (each delete, and whether the lock was held), and switches to
// hold `keys()` back or make a call fail.
function fakeCaches(locks) {
  const stores = new Map();
  const caches = {
    stores,
    log: [],
    opened: [],
    keysGate: null,
    failKeys: false,
    failDelete: false,
    open: async (name) => {
      caches.opened.push(name);
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name);
      return { match: async (url) => m.get(String(url))?.clone(), put: async (url, res) => { m.set(String(url), res); } };
    },
    keys: async () => {
      const names = [...stores.keys()];
      await caches.keysGate;
      if (caches.failKeys) throw new Error('keys failed');
      return names;
    },
    delete: async (name) => {
      caches.log.push({ name, held: locks.held });
      if (caches.failDelete) throw new Error('delete failed');
      return stores.delete(name);
    },
  };
  return caches;
}

// Web Locks for one lock. `free: false` is the lock held elsewhere: an ifAvailable request gets null at once, any other
// waits for `release()`. `refuse` makes request() throw ('throw') or reject ('reject') before it calls back.
function fakeLocks({ free = true, refuse = null } = {}) {
  let let_go;
  const gone = free ? null : new Promise((r) => { let_go = r; });
  const locks = {
    requests: [],
    held: false,
    release: () => let_go?.(),
    request(name, ...rest) {
      const fn = rest.pop();
      const options = rest[0] ?? {};
      locks.requests.push({ name, options });
      if (refuse === 'throw') throw new Error('no locks for you');
      return (async () => {
        if (refuse === 'reject') throw new Error('no locks for you');
        if (gone && options.ifAvailable) return fn(null);
        await gone;
        locks.held = true;
        try { return await fn({ name }); } finally { locks.held = false; }
      })();
    },
  };
  return locks;
}

// `served` overrides what a path answers: a Response, or text for a 200. `locks: null` is a browser without Web Locks.
// `registration` and `me` are what the worker sees of its registration and of itself; by default it is the active one
// and nothing else is installing or waiting.
function worker(served = {}, { locks = fakeLocks(), stamped = true, me = { worker: 'abc' }, registration = {} } = {}) {
  const listeners = {};
  const caches = fakeCaches(locks ?? { held: false });
  const requested = [];
  const fetch = async (req) => {
    const url = new URL(req.url);
    requested.push(`${url.pathname}${url.search}`);
    const path = url.pathname === '/' ? './' : url.pathname.slice(1);
    const answer = served[path] ?? FILES[path];
    if (answer === undefined) return new Response('', { status: 404 });
    return typeof answer === 'string' ? new Response(answer) : answer;
  };
  const self = {
    location: new URL('sw.js', ROOT),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    registration: { installing: null, waiting: null, active: me, ...registration },
    serviceWorker: me,
  };
  const source = stamped ? template.replace('__VERSION__', 'abc').replace('[/*__ASSETS__*/]', JSON.stringify(ASSETS)) : template;
  const navigator = locks ? { locks } : {};
  vm.runInContext(source, vm.createContext({ self, caches, fetch, navigator, URL, Request, Response, crypto: webcrypto, Uint8Array }));
  const install = () => new Promise((resolve, reject) => { listeners.install({ waitUntil: (p) => p.then(resolve, reject) }); });
  // A request handed to the fetch handler: `answer` is what it responds with (undefined if it doesn't), `after` settles
  // when everything it asked the browser to wait for has.
  const request = (mode = 'navigate', url = ROOT) => {
    const waits = [];
    let answer;
    listeners.fetch({ request: { method: 'GET', mode, url }, respondWith: (p) => { answer = p; }, waitUntil: (p) => { waits.push(p); } });
    return { answer, waits, after: Promise.all(waits) };
  };
  return { listeners, caches, requested, install, request, locks, self };
}

const OURS = 'planner2-abc';
// Leftovers of other releases, one of them from before the lock (issue 29), and caches that are nobody's to clear: the
// badge's, and names close to an old release's.
const NOT_RELEASES = ['badge-counts', 'planner-012345678', 'planner-0123456789a', 'planner-ABCDEF0123', 'planner-notes', 'other'];
function leftovers(caches) {
  for (const name of [OURS, 'planner2-old', 'planner2-older', 'planner-0123456789', ...NOT_RELEASES]) {
    caches.stores.set(name, new Map([[ROOT, new Response('x')]]));
  }
}
const KEPT = [OURS, ...NOT_RELEASES].sort();
const ALL = KEPT.length + 3;
const names = (caches) => [...caches.stores.keys()].sort();

const redirected = (text) => Object.defineProperty(new Response(text), 'redirected', { value: true });

test('the install caches every listed file, the page as ./', async () => {
  const { install, caches, requested } = worker();
  await install();
  assert.deepEqual([...caches.stores.get(OURS).keys()].sort(), [ROOT, `${ROOT}css/app.css`]);
  assert.deepEqual(requested.sort(), ['/?v=abc', '/css/app.css?v=abc']);
  assert.equal(await caches.stores.get(OURS).get(ROOT).text(), FILES['./']);
});

for (const path of Object.keys(FILES)) {
  test(`the install fails when ${path} was redirected`, async () => {
    await assert.rejects(worker({ [path]: redirected(FILES[path]) }).install(), { message: `${path}: redirected` });
  });
  test(`the install fails when ${path} is not ok`, async () => {
    await assert.rejects(worker({ [path]: new Response(FILES[path], { status: 503 }) }).install(), { message: `${path}: 503` });
  });
  test(`the install fails when ${path} has other bytes than listed`, async () => {
    await assert.rejects(worker({ [path]: `${FILES[path]} ` }).install(), { message: `${path}: not this release's file` });
  });
}

test('a navigation is answered with the cached ./, whatever its address', async () => {
  const { install, request, requested } = worker();
  await install();
  requested.length = 0;
  for (const url of [ROOT, `${ROOT}?x=1`, `${ROOT}index.html`]) {
    assert.equal(await (await request('navigate', url).answer).text(), FILES['./'], url);
  }
  assert.deepEqual(requested, [], 'a navigation went to the network');
});

// ---- the lock around an install ----

test('the install fills its cache only while it holds the lock', async () => {
  const locks = fakeLocks({ free: false });
  const { install, caches, requested } = worker({}, { locks });
  const done = install();
  await new Promise((r) => { setTimeout(r, 20); });
  assert.deepEqual(locks.requests, [{ name: 'planner-install', options: {} }]);
  assert.deepEqual(caches.opened, [], 'the cache was opened before the lock was granted');
  assert.deepEqual(requested, [], 'files were fetched before the lock was granted');
  locks.release();
  await done;
  assert.deepEqual([...caches.stores.get(OURS).keys()].sort(), [ROOT, `${ROOT}css/app.css`]);
  assert.equal(locks.held, false, 'the lock is still held after the install');
});

for (const [what, options] of [
  ['there are no Web Locks', { locks: null }],
  ['asking for the lock throws', { locks: fakeLocks({ refuse: 'throw' }) }],
  ['asking for the lock is refused', { locks: fakeLocks({ refuse: 'reject' }) }],
]) {
  test(`the install goes ahead without the lock when ${what}`, async () => {
    const { install, caches } = worker({}, options);
    await install();
    assert.deepEqual([...caches.stores.get(OURS).keys()].sort(), [ROOT, `${ROOT}css/app.css`]);
  });
}

test('an install that fails inside the lock fails once, and is not tried again without it', async () => {
  const { install, requested } = worker({ 'css/app.css': 'other bytes' });
  await assert.rejects(install(), { message: "css/app.css: not this release's file" });
  assert.equal(requested.length, ASSETS.length, `files were fetched ${requested.length} times`);
});

// ---- clearing other releases' caches at a launch ----

test('a launch with nothing downloading or waiting clears the other releases\' caches, and only those', async () => {
  const { request, caches, locks } = worker();
  leftovers(caches);
  await request().after;
  assert.deepEqual(names(caches), KEPT);
  assert.equal(JSON.stringify(locks.requests), JSON.stringify([{ name: 'planner-install', options: { ifAvailable: true } }]));
  assert.deepEqual(caches.log.map((d) => d.held), [true, true, true], 'a cache was deleted without the lock held');
  assert.equal(locks.held, false, 'the lock is still held afterwards');
});

for (const [what, options, mode] of [
  ['a release is installing', { registration: { installing: {} } }],
  ['a release is waiting', { registration: { waiting: {} } }],
  ['this worker is not the active one', { registration: { active: { worker: 'newer' } } }],
  ['the worker cannot tell which one it is', { me: undefined, registration: { active: { worker: 'abc' } } }],
  ['the lock is held (a release is filling its cache)', { locks: fakeLocks({ free: false }) }],
  ['there are no Web Locks', { locks: null }],
  ['asking for the lock throws', { locks: fakeLocks({ refuse: 'throw' }) }],
  ['the request is not a launch', {}, 'cors'],
]) {
  test(`nothing is cleared when ${what}`, async () => {
    const { request, caches } = worker({}, options);
    leftovers(caches);
    const { answer, after } = request(mode, mode ? `${ROOT}css/app.css` : ROOT);
    await after; // never rejects: the browser must not see a failed event
    assert.ok(answer, 'the request was not answered');
    await answer;
    assert.deepEqual(caches.log, []);
    assert.equal(names(caches).length, ALL);
  });
}

test('an unstamped worker (dev) clears nothing and answers nothing', async () => {
  const { request, caches } = worker({}, { stamped: false });
  leftovers(caches);
  const { answer, waits } = request();
  assert.equal(answer, undefined);
  assert.deepEqual(waits, []);
  assert.deepEqual(caches.log, []);
});

test('a release that starts waiting while the cache names are being read is seen in time', async () => {
  const { request, caches, self } = worker();
  leftovers(caches);
  let listed;
  caches.keysGate = new Promise((r) => { listed = r; });
  const { after } = request();
  await new Promise((r) => { setTimeout(r, 20); });
  self.registration.waiting = {};
  listed();
  await after;
  assert.deepEqual(caches.log, [], 'the state was read before the names were');
  assert.equal(names(caches).length, ALL);
});

for (const fail of ['failKeys', 'failDelete']) {
  test(`a launch still gets its page when clearing fails (${fail})`, async () => {
    const { install, request, caches } = worker();
    leftovers(caches);
    await install();
    caches[fail] = true;
    const unhandled = [];
    const note = (reason) => unhandled.push(reason);
    process.on('unhandledRejection', note);
    const { answer, after } = request();
    await after;
    await new Promise((r) => { setTimeout(r, 20); });
    process.off('unhandledRejection', note);
    assert.equal(await (await answer).text(), FILES['./']);
    assert.deepEqual(unhandled, []);
  });
}

test('the page does not wait for the clearing', async () => {
  const { install, request, caches } = worker();
  await install();
  caches.stores.set('planner2-old', new Map());
  caches.keysGate = new Promise(() => {}); // never answers
  const { answer } = request();
  assert.equal(await (await answer).text(), FILES['./']);
  assert.deepEqual(caches.log, []);
});

test('the worker never takes a page over or claims one, has no activate or message handler, and deletes only when clearing at a launch', () => {
  // A new release starts only when the browser starts it, at a fresh launch. Deleting caches at activation once emptied
  // the cache a newer release was filling.
  const { listeners } = worker();
  assert.deepEqual(Object.keys(listeners).sort(), ['fetch', 'install', 'notificationclick', 'push']);
  for (const call of ['skipWaiting', 'clients.claim']) assert.ok(!template.includes(call), `sw.js calls ${call}`);
  assert.equal(template.split('caches.delete').length - 1, 1, 'sw.js deletes caches in more than one place');
  const tidy = template.slice(template.indexOf('async function tidy()'), template.indexOf("self.addEventListener('fetch'"));
  assert.ok(tidy.includes('caches.delete'), 'the one delete is not in tidy()');
});
