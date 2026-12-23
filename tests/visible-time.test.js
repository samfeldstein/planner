// The start-up message's clock: only time in view counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { afterVisibleFor } from '../src/js/ui/visible-time.js';

function setup(state = 'visible') {
  const doc = Object.assign(new EventTarget(), { visibilityState: state });
  const clock = { now: 0, timers: new Map(), next: 1 };
  const set = (fn, ms) => { clock.timers.set(clock.next, { fn, at: clock.now + ms }); return clock.next++; };
  const clear = (id) => { clock.timers.delete(id); };
  const pass = (ms) => {
    clock.now += ms;
    for (const [id, t] of [...clock.timers]) if (t.at <= clock.now) { clock.timers.delete(id); t.fn(); }
  };
  const go = (to) => { doc.visibilityState = to; doc.dispatchEvent(new Event('visibilitychange')); };
  const calls = [];
  afterVisibleFor(doc, 5000, () => { calls.push(clock.now); }, { set, clear });
  return { calls, pass, go, clock };
}

test('it calls once the page has been in view that long', () => {
  const { calls, pass } = setup();
  pass(4999);
  assert.deepEqual(calls, []);
  pass(1);
  assert.deepEqual(calls, [5000]);
});

test('time out of view does not count, and the count starts again on return', () => {
  const { calls, pass, go } = setup();
  pass(3000);
  go('hidden');
  pass(60000); // a suspended app: the clock ran on
  assert.deepEqual(calls, []);
  go('visible');
  pass(4999);
  assert.deepEqual(calls, []);
  pass(1);
  assert.deepEqual(calls, [68000]);
});

test('a page that starts hidden waits to be seen', () => {
  const { calls, pass, go } = setup('hidden');
  pass(60000);
  assert.deepEqual(calls, []);
  go('visible');
  pass(5000);
  assert.deepEqual(calls, [65000]);
});

test('it calls once, and stops watching', () => {
  const { calls, pass, go, clock } = setup();
  pass(5000);
  go('hidden');
  go('visible');
  pass(5000);
  assert.deepEqual(calls, [5000]);
  assert.equal(clock.timers.size, 0);
});
