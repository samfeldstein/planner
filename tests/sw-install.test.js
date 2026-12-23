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

function fakeCaches() {
  const stores = new Map();
  return {
    stores,
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name);
      return { match: async (url) => m.get(String(url))?.clone(), put: async (url, res) => { m.set(String(url), res); } };
    },
  };
}

// `served` overrides what a path answers: a Response, or text for a 200.
function worker(served = {}) {
  const listeners = {};
  const caches = fakeCaches();
  const requested = [];
  const fetch = async (req) => {
    const url = new URL(req.url);
    requested.push(`${url.pathname}${url.search}`);
    const path = url.pathname === '/' ? './' : url.pathname.slice(1);
    const answer = served[path] ?? FILES[path];
    if (answer === undefined) return new Response('', { status: 404 });
    return typeof answer === 'string' ? new Response(answer) : answer;
  };
  const self = { location: new URL('sw.js', ROOT), addEventListener: (type, fn) => { listeners[type] = fn; } };
  const source = template.replace('__VERSION__', 'abc').replace('[/*__ASSETS__*/]', JSON.stringify(ASSETS));
  vm.runInContext(source, vm.createContext({ self, caches, fetch, URL, Request, Response, crypto: webcrypto, Uint8Array }));
  const install = () => new Promise((resolve, reject) => { listeners.install({ waitUntil: (p) => p.then(resolve, reject) }); });
  return { listeners, caches, requested, install };
}

const redirected = (text) => Object.defineProperty(new Response(text), 'redirected', { value: true });

test('the install caches every listed file, the page as ./', async () => {
  const { install, caches, requested } = worker();
  await install();
  assert.deepEqual([...caches.stores.get('planner-abc').keys()].sort(), [ROOT, `${ROOT}css/app.css`]);
  assert.deepEqual(requested.sort(), ['/?v=abc', '/css/app.css?v=abc']);
  assert.equal(await caches.stores.get('planner-abc').get(ROOT).text(), FILES['./']);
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
  const { install, listeners, requested } = worker();
  await install();
  requested.length = 0;
  for (const url of [ROOT, `${ROOT}?x=1`, `${ROOT}index.html`]) {
    let answer;
    listeners.fetch({ request: { method: 'GET', mode: 'navigate', url }, respondWith: (p) => { answer = p; } });
    assert.equal(await (await answer).text(), FILES['./'], url);
  }
  assert.deepEqual(requested, [], 'a navigation went to the network');
});

test('the worker never takes a page over, claims one, or deletes a cache', () => {
  // A new release starts only when the browser starts it, at a fresh launch. Deleting caches at activation once emptied
  // the cache a newer release was filling.
  const { listeners } = worker();
  assert.deepEqual(Object.keys(listeners).sort(), ['fetch', 'install', 'notificationclick', 'push']);
  for (const call of ['skipWaiting', 'clients.claim', 'caches.delete']) assert.ok(!template.includes(call), `sw.js calls ${call}`);
});
