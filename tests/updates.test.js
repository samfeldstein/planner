// The updater against fake service worker objects: when a release takes over and when the page reloads, then the
// button's check and Update now, then the registration.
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
  dead = false;
  onUpdate = async () => {};
  async update() {
    this.updates += 1;
    if (this.dead) throw new TypeError('no registration');
    await this.onUpdate();
  }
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
  // The first install failed, so the browser threw the registration away. The page's object stays, and is no use.
  discard() { const w = this.installing ?? this.find(); this.dead = true; this.fail(w); }
}

// The page is release A. `registrations` are what register() answers, in turn, the last one from then on.
async function setup({ controller = { version: 'A' }, register, registrations = [new FakeRegistration()], releaseOf = async (worker) => worker.version } = {}) {
  const reg = registrations[0];
  const answers = [...registrations];
  const sw = Object.assign(new EventTarget(), {
    controller,
    calls: [],
    register(...args) { this.calls.push(args); return register ? register() : Promise.resolve(answers.length > 1 ? answers.shift() : answers[0]); },
  });
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const page = { dialog: false, reloads: 0, now: 1e12 };
  const updater = createUpdater({ sw, doc, version: 'A', releaseOf, reload: () => { page.reloads += 1; }, dialogOpen: () => page.dialog, now: () => page.now });
  const go = (state) => { doc.visibilityState = state; doc.dispatchEvent(new Event('visibilitychange')); };
  // A worker takes the page over. A tick later the page has settled: it asks the first worker to claim it for its
  // release, and reloads at any later takeover without asking.
  const takeOver = async (version = 'B') => { sw.controller = { version }; sw.dispatchEvent(new Event('controllerchange')); await tick(); };
  // A newer release is installed and waiting.
  const release = async (on = reg) => { const w = on.find(); on.finish(w); await tick(); return w; };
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

test('a page that started with no worker stays when its own release claims it, and reloads at the next release', async () => {
  const { page, hide, takeOver, release } = await setup({ controller: null });
  await takeOver('A'); // the first install claims the page
  assert.equal(page.reloads, 0);
  const worker = await release();
  hide();
  assert.deepEqual(worker.posted, ['SKIP_WAITING'], 'the first session never lets a release take over');
  await takeOver('B');
  assert.equal(page.reloads, 1);
});

test('a page that started with no worker reloads when another release claims it', async () => {
  // A deploy landed between the page and its sw.js: the page is A, the first worker is B.
  const { page, takeOver } = await setup({ controller: null });
  await takeOver('B');
  assert.equal(page.reloads, 1);
});

test('a page with no worker leaves a waiting release alone, and the button does not call it an update', async () => {
  // The browser activates it by itself, and the claim that follows says whether the page is old.
  const { page, updater, hide, release } = await setup({ controller: null });
  const worker = await release();
  hide();
  assert.equal(await updater.checkNow(), 'latest');
  updater.apply();
  assert.deepEqual(worker.posted, []);
  assert.equal(page.reloads, 0);
});

test('a takeover of a page that had a worker reloads without asking', async () => {
  // The worker may be gone before it can answer: iOS suspends the app right after the hide that let it take over.
  const { page, takeOver } = await setup({ releaseOf: () => new Promise(() => {}) });
  await takeOver();
  assert.equal(page.reloads, 1);
});

test('a takeover by the same release, after a rollback, reloads too', async () => {
  const { page, hide, takeOver, release } = await setup();
  const worker = await release();
  hide();
  assert.deepEqual(worker.posted, ['SKIP_WAITING']);
  await takeOver('A');
  assert.equal(page.reloads, 1);
});

test('a first worker that never says which release it is brings no reload; the next takeover does', async () => {
  const { page, hide, takeOver } = await setup({ controller: null, releaseOf: () => new Promise(() => {}) });
  await takeOver();
  hide();
  assert.equal(page.reloads, 0);
  await takeOver('C');
  assert.equal(page.reloads, 1);
});

test("a first worker that can't be asked counts as another release", async () => {
  const { page, takeOver } = await setup({ controller: null, releaseOf: async () => { throw new Error('gone'); } });
  await takeOver();
  assert.equal(page.reloads, 1);
});

test("a takeover while the first worker's answer is still out reloads at once, and the late answer changes nothing", async () => {
  const waits = [];
  const { page, takeOver } = await setup({ controller: null, releaseOf: (worker) => new Promise((resolve) => { waits.push(() => resolve(worker.version)); }) });
  await takeOver('A');
  assert.equal(page.reloads, 0);
  await takeOver('B');
  assert.equal(page.reloads, 1);
  assert.equal(waits.length, 1, 'only the first claim asks');
  waits[0]();
  await tick();
  assert.equal(page.reloads, 1);
});

test('a controllerchange with a dialog open reloads only at the next hide with none open', async () => {
  const { page, hide, show, takeOver } = await setup();
  page.dialog = true;
  await takeOver();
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
  await takeOver();
  await takeOver('C');
  hide();
  assert.equal(page.reloads, 1);
});

// The button: a check that only reports, then Update now, which Options sends after closing itself (apply()).

test('a check with a release waiting says ready and changes nothing', async () => {
  const { page, updater, hide, release } = await setup();
  const worker = await release();
  // Whatever is open when the answer comes: Options, or nothing because Options was closed during a slow check.
  assert.equal(await updater.checkNow(), 'ready');
  page.dialog = true;
  assert.equal(await updater.checkNow(), 'ready');
  assert.deepEqual(worker.posted, []);
  // Options is left for the sheet before Update now is tapped: the answer armed nothing.
  hide();
  assert.deepEqual(worker.posted, []);
  assert.equal(page.reloads, 0);
});

test('a check waits for a release it finds to finish installing, then says ready', async () => {
  const { page, reg, updater } = await setup();
  page.dialog = true;
  let worker;
  reg.onUpdate = async () => { worker = reg.find(); };
  const answer = updater.checkNow();
  await tick();
  assert.ok(worker, 'the button did not check');
  reg.finish(worker);
  assert.equal(await answer, 'ready');
  assert.deepEqual(worker.posted, []);
});

test('a check says ready when a reload is already due, and does not reload', async () => {
  const { page, updater, takeOver } = await setup();
  page.dialog = true;
  await takeOver();
  assert.equal(await updater.checkNow(), 'ready');
  page.dialog = false; // Options was closed before the answer came
  assert.equal(await updater.checkNow(), 'ready');
  assert.equal(page.reloads, 0);
});

test('Update now tells the waiting release to take over in view, and its takeover reloads', async () => {
  const { page, updater, takeOver, release } = await setup();
  const worker = await release();
  updater.apply();
  assert.deepEqual(worker.posted, ['SKIP_WAITING']);
  await takeOver();
  assert.equal(page.reloads, 1);
});

test('Update now reloads when a reload is already due', async () => {
  const { page, updater, takeOver } = await setup();
  page.dialog = true;
  await takeOver();
  page.dialog = false; // Options closed itself
  updater.apply();
  assert.equal(page.reloads, 1);
});

test('Update now reloads onto the same release after a rollback', async () => {
  const { page, updater, takeOver, release } = await setup();
  const worker = await release();
  assert.equal(await updater.checkNow(), 'ready');
  updater.apply();
  assert.deepEqual(worker.posted, ['SKIP_WAITING']);
  await takeOver('A');
  assert.equal(page.reloads, 1);
});

test('Update now does nothing under an open dialog', async () => {
  const { page, updater, takeOver, release } = await setup();
  const worker = await release();
  page.dialog = true;
  updater.apply();
  assert.deepEqual(worker.posted, []);
  await takeOver();
  updater.apply();
  assert.equal(page.reloads, 0);
});

test('a sheet opened between Update now and the takeover keeps the page until a hide with none open', async () => {
  const { page, updater, hide, show, takeOver, release } = await setup();
  await release();
  updater.apply();
  page.dialog = true; // the sheet
  await takeOver();
  hide();
  assert.equal(page.reloads, 0);
  show();
  page.dialog = false;
  hide();
  assert.equal(page.reloads, 1);
});

test('Update now arms nothing when the takeover never comes', async () => {
  const { page, updater, hide, show, release } = await setup();
  const first = await release();
  updater.apply();
  assert.deepEqual(first.posted, ['SKIP_WAITING']);
  page.dialog = true; // the sheet, with something typed in it
  hide();
  assert.deepEqual(first.posted, ['SKIP_WAITING'], 'the same release was told again under an open dialog');
  show();
  const second = await release();
  hide();
  assert.deepEqual(second.posted, [], 'a later release was told to take over under an open dialog');
  show();
  page.dialog = false;
  hide();
  assert.deepEqual(second.posted, ['SKIP_WAITING']);
});

test('Update now twice posts twice and reloads once', async () => {
  const { page, updater, takeOver, release } = await setup();
  const worker = await release();
  updater.apply();
  updater.apply();
  assert.deepEqual(worker.posted, ['SKIP_WAITING', 'SKIP_WAITING']);
  await takeOver();
  updater.apply();
  assert.equal(page.reloads, 1);
});

test('Update now with nothing waiting, or on a page with no worker, does nothing', async () => {
  const plain = await setup();
  plain.updater.apply();
  assert.equal(plain.page.reloads, 0);
  const first = await setup({ controller: null });
  const worker = await first.release();
  first.updater.apply();
  assert.deepEqual(worker.posted, []);
});

test("a check that finds nothing doesn't arm a later release to take over under an open dialog", async () => {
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

// The registration. The page keeps the one the browser last gave it; these are the ways that one changes or goes bad.

test('when the first install fails, the next check registers again and the first press installs', async () => {
  const [first, second] = [new FakeRegistration(), new FakeRegistration()];
  const { sw, page, updater, hide, takeOver, release } = await setup({ controller: null, registrations: [first, second] });
  first.discard();
  await tick();
  assert.equal(await updater.checkNow(), 'latest');
  assert.equal(sw.calls.length, 2, 'the press did not register again');
  assert.equal(second.updates, 1);
  // The new registration is the one watched from here on.
  await takeOver('A');
  hide();
  assert.deepEqual((await release(second)).posted, ['SKIP_WAITING']);
  assert.equal(page.reloads, 0);
});

test('when the first install fails and the phone is still offline, each press says so until one works', async () => {
  const [first, second] = [new FakeRegistration(), new FakeRegistration()];
  let online = true;
  const answers = [first, second];
  const { updater } = await setup({ controller: null, register: async () => { if (!online) throw new TypeError('offline'); return answers.length > 1 ? answers.shift() : answers[0]; } });
  first.discard();
  online = false;
  assert.equal(await updater.checkNow(), 'failed');
  assert.equal(await updater.checkNow(), 'failed');
  online = true;
  assert.equal(await updater.checkNow(), 'latest');
  assert.equal(second.updates, 1);
});

test('a resume after the first install failed registers again too', async () => {
  const [first, second] = [new FakeRegistration(), new FakeRegistration()];
  const { page, sw, hide, show } = await setup({ controller: null, registrations: [first, second] });
  first.discard();
  page.now += 10 * MINUTE;
  hide();
  show();
  await tick();
  assert.equal(sw.calls.length, 2);
  assert.equal(second.updates, 1);
});

test('checking again, even twice at once, watches a registration once', async () => {
  const { updater, hide, release } = await setup();
  await Promise.all([updater.check(true), updater.checkNow(), updater.check(true)]);
  hide();
  assert.deepEqual((await release()).posted, ['SKIP_WAITING']);
});

test('a release already waiting is still ready when the check fails', async () => {
  for (const broken of ['register', 'update']) {
    let online = true;
    const reg = new FakeRegistration();
    const { page, updater, release } = await setup({ register: async () => { if (!online && broken === 'register') throw new TypeError('offline'); return reg; } });
    const worker = await release(reg);
    online = false;
    if (broken === 'update') reg.onUpdate = async () => { throw new TypeError('offline'); };
    page.dialog = true;
    assert.equal(await updater.checkNow(), 'ready', broken);
    assert.deepEqual(worker.posted, [], broken);
  }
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
  const updater = createUpdater({ sw: undefined, doc: new EventTarget(), version: 'A', reload() {}, dialogOpen: () => false });
  assert.equal(updater.supported, false);
  updater.start();
  assert.equal(createUpdater({ sw: new EventTarget(), doc: new EventTarget(), version: 'A', reload() {}, dialogOpen: () => false }).supported, true);
});
