// The updater against fake service worker objects: one case per row of settle()'s table, then the button's answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createUpdater } from '../src/js/features/updates.js';

const tick = () => new Promise((r) => setImmediate(r));
const MINUTE = 60e3;

class FakeWorker extends EventTarget {
  constructor(state = 'installing') { super(); this.state = state; this.posted = []; }
  postMessage(message) { this.posted.push(message); }
  become(state) { this.state = state; this.dispatchEvent(new Event('statechange')); }
}

class FakeRegistration extends EventTarget {
  installing = null;
  waiting = null;
  updates = 0;
  onUpdate = async () => {};
  async update() { this.updates += 1; await this.onUpdate(); }
  // A newer release starts installing.
  find() {
    const worker = new FakeWorker();
    this.installing = worker;
    this.dispatchEvent(new Event('updatefound'));
    return worker;
  }
  // It finished: its cache is complete and it waits.
  finish(worker) { this.installing = null; this.waiting = worker; worker.become('installed'); }
  fail(worker) { this.installing = null; worker.become('redundant'); }
}

async function setup({ controller = {}, register } = {}) {
  const reg = new FakeRegistration();
  const sw = Object.assign(new EventTarget(), { controller, calls: [], register(...args) { this.calls.push(args); return register ? register() : Promise.resolve(reg); } });
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const page = { dialog: false, reloads: 0, now: 1e12 };
  const updater = createUpdater({ sw, doc, reload: () => { page.reloads += 1; }, dialogOpen: () => page.dialog, now: () => page.now });
  const go = (state) => { doc.visibilityState = state; doc.dispatchEvent(new Event('visibilitychange')); };
  // A worker takes the page over.
  const takeOver = () => { sw.controller = {}; sw.dispatchEvent(new Event('controllerchange')); };
  // A newer release is installed and waiting.
  const release = async () => { const w = reg.find(); reg.finish(w); await tick(); return w; };
  updater.start();
  await tick();
  return { reg, sw, page, updater, hide: () => go('hidden'), show: () => go('visible'), takeOver, release };
}

test('start registers sw.js past the HTTP cache and checks', async () => {
  const { sw, reg } = await setup();
  assert.deepEqual(sw.calls, [['sw.js', { scope: './', updateViaCache: 'none' }]]);
  assert.equal(reg.updates, 1);
});

test('a waiting release takes over on hide, not while visible', async () => {
  const { hide, release } = await setup();
  const worker = await release();
  assert.deepEqual(worker.posted, []);
  hide();
  assert.deepEqual(worker.posted, ['SKIP_WAITING']);
});

test('a release that finishes installing while hidden takes over at once', async () => {
  const { hide, release } = await setup();
  hide();
  assert.deepEqual((await release()).posted, ['SKIP_WAITING']);
});

test('hiding with a dialog open posts nothing; the next hide with none open does', async () => {
  const { page, hide, show, release } = await setup();
  const worker = await release();
  page.dialog = true;
  hide();
  assert.deepEqual(worker.posted, []);
  show();
  page.dialog = false;
  assert.deepEqual(worker.posted, []);
  hide();
  assert.deepEqual(worker.posted, ['SKIP_WAITING']);
});

test('a page that started with no worker reloads at the second controllerchange, not the first', async () => {
  const { page, hide, takeOver, release } = await setup({ controller: null });
  takeOver(); // the first install claims the page
  assert.equal(page.reloads, 0);
  const worker = await release();
  hide();
  assert.deepEqual(worker.posted, ['SKIP_WAITING'], 'the first session never lets a release take over');
  takeOver();
  assert.equal(page.reloads, 1);
});

test('a controllerchange with a dialog open reloads only at the next hide with none open', async () => {
  const { page, hide, show, takeOver } = await setup();
  page.dialog = true;
  takeOver();
  hide();
  assert.equal(page.reloads, 0);
  show();
  page.dialog = false;
  assert.equal(page.reloads, 0);
  hide();
  assert.equal(page.reloads, 1);
});

test('the reload happens once', async () => {
  const { page, hide, takeOver } = await setup();
  takeOver();
  takeOver();
  hide();
  assert.equal(page.reloads, 1);
});

test('the button takes over and reloads at once, with Options open', async () => {
  const { page, updater, takeOver, release } = await setup();
  const worker = await release();
  page.dialog = true;
  assert.equal(await updater.checkNow(), 'updating');
  assert.deepEqual(worker.posted, ['SKIP_WAITING']);
  takeOver();
  assert.equal(page.reloads, 1);
});

test('the button waits for a release it finds to finish installing', async () => {
  const { page, reg, updater } = await setup();
  page.dialog = true;
  let worker;
  reg.onUpdate = async () => { worker = reg.find(); };
  const answer = updater.checkNow();
  await tick();
  assert.ok(worker, 'the button did not check');
  reg.finish(worker);
  assert.equal(await answer, 'updating');
  assert.deepEqual(worker.posted, ['SKIP_WAITING']);
});

test('the button reloads when a reload is already due', async () => {
  const { page, updater, takeOver } = await setup();
  page.dialog = true;
  takeOver();
  assert.equal(page.reloads, 0);
  assert.equal(await updater.checkNow(), 'updating');
  assert.equal(page.reloads, 1);
});

test("a press that finds nothing doesn't arm a later release to take over under an open dialog", async () => {
  const { page, updater, release, hide } = await setup();
  assert.equal(await updater.checkNow(), 'latest');
  page.dialog = true; // the sheet, with something typed in it
  const worker = await release();
  hide();
  assert.deepEqual(worker.posted, []);
});

test("the button says it couldn't check when registration fails, and tries again", async () => {
  let online = false;
  const reg = new FakeRegistration();
  const { updater } = await setup({ register: async () => { if (!online) throw new Error('offline'); return reg; } });
  assert.equal(await updater.checkNow(), 'failed');
  online = true;
  assert.equal(await updater.checkNow(), 'latest');
});

test("the button says it couldn't check when update() rejects", async () => {
  const { reg, updater } = await setup();
  reg.onUpdate = async () => { throw new TypeError('offline'); };
  assert.equal(await updater.checkNow(), 'failed');
});

test("the button says it couldn't check when the new worker's install fails", async () => {
  const { reg, updater } = await setup();
  reg.onUpdate = async () => { const w = reg.find(); setImmediate(() => reg.fail(w)); };
  assert.equal(await updater.checkNow(), 'failed');
});

test('a check that finds nothing says so', async () => {
  const { page, updater } = await setup();
  assert.equal(await updater.checkNow(), 'latest');
  assert.equal(page.reloads, 0);
});

test('a second check inside 10 minutes is skipped unless forced', async () => {
  const { reg, page, updater, hide, show } = await setup();
  assert.equal(reg.updates, 1);
  page.now += 10 * MINUTE - 1;
  hide();
  show();
  await tick();
  assert.equal(reg.updates, 1, 'a return inside 10 minutes checked');
  await updater.check(true);
  assert.equal(reg.updates, 2, 'a forced check was skipped');
  page.now += 10 * MINUTE;
  show();
  await tick();
  assert.equal(reg.updates, 3, 'a return after 10 minutes did not check');
});

test('with no service worker support, nothing starts', () => {
  const updater = createUpdater({ sw: undefined, doc: new EventTarget(), reload() {}, dialogOpen: () => false });
  assert.equal(updater.supported, false);
  updater.start();
  assert.equal(createUpdater({ sw: new EventTarget(), doc: new EventTarget(), reload() {}, dialogOpen: () => false }).supported, true);
});
