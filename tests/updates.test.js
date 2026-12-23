// The page's whole part in an update: it registers sw.js and asks the browser to check it, at launch and on each return
// to view. It never switches releases and never reloads the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startUpdates } from '../src/js/features/updates.js';

const tick = () => new Promise((r) => setImmediate(r));

class FakeWorker extends EventTarget {
  posted = [];
  postMessage(message) { this.posted.push(message); }
}

class FakeRegistration extends EventTarget {
  waiting = null;
  updates = 0;
  listened = [];
  onUpdate = async () => {};
  addEventListener(type, ...rest) { this.listened.push(type); super.addEventListener(type, ...rest); }
  async update() { this.updates += 1; await this.onUpdate(); }
}

// `registrations` are what register() answers, in turn, the last one from then on.
async function setup({ register, registrations = [new FakeRegistration()] } = {}) {
  const answers = [...registrations];
  const sw = Object.assign(new EventTarget(), {
    controller: new FakeWorker(),
    calls: [],
    listened: [],
    addEventListener(type) { this.listened.push(type); },
    register(...args) { this.calls.push(args); return register ? register() : Promise.resolve(answers.length > 1 ? answers.shift() : answers[0]); },
  });
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const go = async (state) => { doc.visibilityState = state; doc.dispatchEvent(new Event('visibilitychange')); await tick(); };
  startUpdates({ sw, doc });
  await tick();
  return { reg: registrations[0], sw, hide: () => go('hidden'), show: () => go('visible') };
}

test('at launch it registers sw.js past the HTTP cache and asks the browser to check it', async () => {
  const { sw, reg } = await setup();
  assert.deepEqual(sw.calls, [['sw.js', { scope: './', updateViaCache: 'none' }]]);
  assert.equal(reg.updates, 1);
});

test('each return to view checks again, and a hide does not', async () => {
  const { sw, reg, hide, show } = await setup();
  await hide();
  assert.equal(reg.updates, 1);
  await show();
  await hide();
  await show();
  assert.equal(sw.calls.length, 3);
  assert.equal(reg.updates, 3);
});

test('a check that fails, at register or at update, is quiet, and the next return checks again', async (t) => {
  const unhandled = [];
  const note = (err) => unhandled.push(err);
  process.on('unhandledRejection', note);
  t.after(() => process.off('unhandledRejection', note));
  for (const broken of ['register', 'update']) {
    let online = false;
    const reg = new FakeRegistration();
    reg.onUpdate = async () => { if (!online) throw new TypeError('offline'); };
    const { sw, show } = await setup({ register: async () => { if (!online && broken === 'register') throw new TypeError('offline'); return reg; } });
    await show();
    online = true;
    const before = reg.updates;
    await show();
    assert.equal(sw.calls.length, 3, broken);
    assert.equal(reg.updates, before + 1, broken);
  }
  await tick();
  assert.deepEqual(unhandled, []);
});

test('when a first install fails and the browser throws the registration away, the next check uses the new one', async () => {
  const [first, second] = [new FakeRegistration(), new FakeRegistration()];
  first.onUpdate = async () => { throw new TypeError('no registration'); };
  const { sw, show } = await setup({ registrations: [first, second] });
  await show();
  assert.equal(sw.calls.length, 2);
  assert.equal(second.updates, 1);
});

test('it never tells a worker anything and listens for no takeover: a waiting release is left to the browser', async () => {
  const reg = new FakeRegistration();
  reg.waiting = new FakeWorker();
  const { sw, hide, show } = await setup({ registrations: [reg] });
  await hide();
  await show();
  await hide();
  assert.deepEqual(reg.waiting.posted, []);
  assert.deepEqual(sw.controller.posted, []);
  assert.deepEqual(sw.listened, [], 'it listens on navigator.serviceWorker');
  assert.deepEqual(reg.listened, [], 'it listens on the registration');
});

test('with no service worker support, nothing starts', () => {
  const doc = new EventTarget();
  startUpdates({ sw: undefined, doc });
  doc.dispatchEvent(new Event('visibilitychange'));
});
