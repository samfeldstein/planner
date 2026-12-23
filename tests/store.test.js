import test from 'node:test';
import assert from 'node:assert/strict';
import { sortGroups } from '../src/js/core/model.js';
import { makeEnv } from './helpers.js';

const rule = { weekly: (...weekdays) => ({ freq: 'weekly', weekdays }), monthly: (monthDay) => ({ freq: 'monthly', monthDay }) };

test('addTodo defaults due to today and stamps firstWriteAt once', async () => {
  const { store, adapter } = await makeEnv();
  const { id } = await store.addTodo({ title: '  Pay rent ' });
  assert.equal(store.todo(id).title, 'Pay rent');
  assert.equal(store.todo(id).due, '2026-11-01');
  await store.addTodo({ title: 'Second' });
  const { meta } = await adapter.load();
  assert.ok(meta.firstWriteAt);
});

test('addTodo rejects bad input and writes nothing', async () => {
  const { store } = await makeEnv();
  await assert.rejects(store.addTodo({ title: '  ' }));
  await assert.rejects(store.addTodo({ title: 'x', due: '2026-02-30' }));
  assert.equal(store.todos().length, 0);
});

test('a new weekly todo is first due on the date picked, then on its repeat days (issue 6)', async () => {
  const env = await makeEnv('2026-11-03'); // Tue
  const { store } = env;
  const { id } = await store.addTodo({ title: 'Take out the trash', due: '2026-11-03', recur: rule.weekly(3) });
  assert.equal(store.todo(id).due, '2026-11-03');
  await store.complete(id);
  assert.equal(store.todo(id).due, '2026-11-04'); // Wed
  env.day = '2026-11-04';
  await store.complete(id);
  assert.equal(store.todo(id).due, '2026-11-11');
});

test('skipping an off-schedule first date goes to the next repeat day; undo puts the picked date back', async () => {
  const { store } = await makeEnv('2026-11-03'); // Tue
  const { id } = await store.addTodo({ title: 'Trash', due: '2026-11-06', recur: rule.weekly(3) }); // Fri
  const { undo } = await store.skip(id);
  assert.equal(store.todo(id).due, '2026-11-11');
  await undo();
  assert.equal(store.todo(id).due, '2026-11-06');
});

test('completing a one-off deletes it; undo restores the exact record (cases 38)', async () => {
  const { store } = await makeEnv();
  const { id } = await store.addTodo({ title: 'Buy stamps' });
  const before = structuredClone(store.todo(id));
  const { undo } = await store.complete(id);
  assert.equal(store.todo(id), undefined);
  await undo();
  assert.deepEqual(store.todo(id), before);
});

test('undo after complete, tomorrow, and skip restores the prior record (case 38)', async () => {
  const { store } = await makeEnv('2026-11-02'); // Mon, so due is today
  const { id } = await store.addTodo({ title: 'Water plants', recur: rule.weekly(1, 4) });
  for (const action of ['complete', 'tomorrow', 'skip']) {
    const before = structuredClone(store.todo(id));
    const { undo } = await store[action](id);
    assert.notDeepEqual(store.todo(id), before, action);
    await undo();
    assert.deepEqual(store.todo(id), before, action);
  }
});

test('recurring complete advances and records lastDone; skip leaves lastDone alone', async () => {
  const { store } = await makeEnv('2026-11-02'); // Mon
  const { id } = await store.addTodo({ title: 'Bins', recur: rule.weekly(1) });
  await store.skip(id);
  assert.equal(store.todo(id).due, '2026-11-09');
  assert.equal(store.todo(id).lastDone, null);
  await store.complete(id);
  assert.equal(store.todo(id).lastDone, '2026-11-02');
});

test('actions use the day they run, not the day of the last render (case 8)', async () => {
  const env = await makeEnv('2026-11-01');
  const { id } = await env.store.addTodo({ title: 'Call' });
  env.day = '2026-11-02';
  await env.store.tomorrow(id);
  assert.equal(env.store.todo(id).due, '2026-11-03');
});

test('skip on a one-off throws', async () => {
  const { store } = await makeEnv();
  const { id } = await store.addTodo({ title: 'x' });
  await assert.rejects(store.skip(id));
});

test('updateTodo re-anchors a recurring todo from the chosen due date', async () => {
  const { store } = await makeEnv('2026-11-01');
  const { id } = await store.addTodo({ title: 'Rent', recur: rule.monthly(1), due: '2026-11-01' });
  await store.updateTodo(id, { due: '2026-12-31' });
  assert.deepEqual(store.todo(id).recur, { freq: 'monthly', monthDay: 31 });
  assert.equal(store.todo(id).due, '2026-12-31');
});

test('updateTodo keeps the date picked for a weekly todo, on its repeat days or not (issue 6)', async () => {
  const { store } = await makeEnv('2026-11-03'); // Tue
  const { id } = await store.addTodo({ title: 'Trash', due: '2026-11-04', recur: rule.weekly(3) });
  await store.updateTodo(id, { due: '2026-11-18', recur: rule.weekly(3) }); // a later Wed
  assert.equal(store.todo(id).due, '2026-11-18');
  await store.updateTodo(id, { due: '2026-11-06', recur: rule.weekly(3) }); // Fri
  assert.equal(store.todo(id).due, '2026-11-06');
  await store.complete(id);
  assert.equal(store.todo(id).due, '2026-11-11');
});

test('changing only the repeat days keeps the date shown, overdue or not; the new days apply after it', async () => {
  const env = await makeEnv('2026-11-02'); // Mon
  const { store } = env;
  const { id } = await store.addTodo({ title: 'Bins', recur: rule.weekly(1) });
  env.day = '2026-11-05'; // Thu, so it's overdue
  await store.updateTodo(id, { due: '2026-11-02', recur: rule.weekly(5) });
  assert.equal(store.todo(id).due, '2026-11-02');
  await store.complete(id);
  assert.equal(store.todo(id).due, '2026-11-06');
  await store.updateTodo(id, { due: '2026-11-06', recur: rule.weekly(3) });
  assert.equal(store.todo(id).due, '2026-11-06');
  await store.complete(id);
  assert.equal(store.todo(id).due, '2026-11-11');
});

test('adding a weekly repeat to a one-off due today leaves it due today', async () => {
  const { store } = await makeEnv('2026-11-03'); // Tue
  const { id } = await store.addTodo({ title: 'Trash' });
  await store.updateTodo(id, { due: '2026-11-03', recur: rule.weekly(3) });
  assert.equal(store.todo(id).due, '2026-11-03');
});

test('updateTodo on the title alone leaves a pushed-off-schedule due date alone', async () => {
  const { store } = await makeEnv('2026-11-02');
  const { id } = await store.addTodo({ title: 'Bins', recur: rule.weekly(1) });
  await store.tomorrow(id);
  await store.updateTodo(id, { title: 'Bins out' });
  assert.equal(store.todo(id).due, '2026-11-03');
});

test('removing the repeat rule clears lastDone', async () => {
  const { store } = await makeEnv('2026-11-02');
  const { id } = await store.addTodo({ title: 'Bins', recur: rule.weekly(1) });
  await store.complete(id);
  await store.updateTodo(id, { recur: null });
  assert.equal(store.todo(id).recur, null);
  assert.equal(store.todo(id).lastDone, null);
});

test('group names: unique case-insensitively; "Other" is allowed', async () => {
  const { store } = await makeEnv();
  await store.addGroup('Work');
  await assert.rejects(store.addGroup('work'));
  const w = store.groups()[0];
  await store.renameGroup(w.id, 'Other');
  assert.equal(store.groups()[0].name, 'Other');
  await assert.rejects(store.addGroup(' other ')); // still unique
  await store.renameGroup(w.id, 'Work');
  assert.equal((await store.addGroup(' Other ')).name, 'Other');
  assert.equal((await store.addGroup('Night')).name, 'Night'); // the parts of the day aren't reserved any more
  await assert.rejects(store.addGroup('  '));
  const g = await store.addGroup('Home');
  await assert.rejects(store.renameGroup(g.id, 'WORK'));
  await store.renameGroup(g.id, 'House');
  assert.equal(store.groups().find((x) => x.id === g.id).name, 'House');
});

test('deleting a group moves its todos to Other; undoing into a deleted group lands in Other (case 40)', async () => {
  const { store } = await makeEnv();
  const g = await store.addGroup('Work');
  const a = await store.addTodo({ title: 'a', groupId: g.id });
  const b = await store.addTodo({ title: 'b', groupId: g.id });
  const { undo } = await store.complete(a.id);
  await store.deleteGroup(g.id);
  assert.equal(store.groups().length, 0);
  assert.equal(store.todo(b.id).groupId, null);
  await undo();
  assert.equal(store.todo(a.id).groupId, null);
});

test('an unknown group on add becomes Other', async () => {
  const { store } = await makeEnv();
  const { id } = await store.addTodo({ title: 'x', groupId: 'ghost' });
  assert.equal(store.todo(id).groupId, null);
});

test('a failed write leaves memory and storage unchanged', async () => {
  const { store, adapter } = await makeEnv();
  const { id } = await store.addTodo({ title: 'keep' });
  adapter.failNext();
  await assert.rejects(store.complete(id));
  assert.ok(store.todo(id));
  adapter.failNext();
  await assert.rejects(store.addTodo({ title: 'lost' }));
  assert.equal(store.todos().length, 1);
  assert.equal((await adapter.load()).todos.length, 1);
});

test('state survives reopening from storage', async () => {
  const env = await makeEnv();
  await env.store.addTodo({ title: 'persisted' });
  const reopened = await env.reopen();
  assert.deepEqual(reopened.todos().map((t) => t.title), ['persisted']);
});

test('change events carry type and ids', async () => {
  const { store } = await makeEnv();
  const seen = [];
  store.on((e) => seen.push(e.type));
  const { id } = await store.addTodo({ title: 'x' });
  await store.deleteTodo(id);
  assert.deepEqual(seen, ['add', 'delete']);
});

test('stale banner: hidden when empty, shown after 7 days, hidden after backup (case 45)', async () => {
  const env = await makeEnv('2026-11-01');
  assert.equal(env.store.backupStale(), false);
  await env.store.addTodo({ title: 'x' });
  assert.equal(env.store.backupStale(), false);
  env.day = '2026-11-08';
  env.hour = 12;
  assert.equal(env.store.backupStale(), false); // exactly 7 days
  env.hour = 13;
  assert.equal(env.store.backupStale(), true);
  await env.store.markBackedUp();
  assert.equal(env.store.backupStale(), false);
  assert.ok(env.store.lastBackupAt());
});

test('moveGroup swaps places, renumbers, and survives a reload', async () => {
  const { store, adapter } = await makeEnv();
  const a = await store.addGroup('Home');
  const b = await store.addGroup('Work');
  const c = await store.addGroup('Errands');
  const names = () => sortGroups(store.groups()).map((g) => g.name);
  assert.deepEqual(names(), ['Home', 'Work', 'Errands']);
  await store.moveGroup(c.id, -1);
  assert.deepEqual(names(), ['Home', 'Errands', 'Work']);
  await store.moveGroup(a.id, 1);
  assert.deepEqual(names(), ['Errands', 'Home', 'Work']);
  await store.moveGroup(b.id, 1); // already last: no change
  assert.deepEqual(names(), ['Errands', 'Home', 'Work']);
  assert.deepEqual(sortGroups((await adapter.load()).groups).map((g) => g.name), names());
  await assert.rejects(store.moveGroup('nope', 1));
});

test('an interval todo restarts its count when completed', async () => {
  const { store } = await makeEnv();
  const { id } = await store.addTodo({ title: 'Wash towels', recur: { freq: 'interval', n: 2, unit: 'weeks' } });
  assert.equal(store.todo(id).due, '2026-11-01');
  await store.complete(id);
  assert.equal(store.todo(id).due, '2026-11-15');
  assert.equal(store.todo(id).lastDone, '2026-11-01');
});

test('a new todo lands in the part of the day it is now: Morning to noon, Afternoon to 5 pm, Night after', async () => {
  const env = await makeEnv();
  const at = async (hour) => {
    env.hour = hour;
    const { id } = await env.store.addTodo({ title: `at ${hour}` });
    return env.store.todo(id).part;
  };
  assert.deepEqual([await at(0), await at(11), await at(12), await at(16), await at(17), await at(23)],
    ['morning', 'morning', 'afternoon', 'afternoon', 'night', 'night']);
  const { id } = await env.store.addTodo({ title: 'given', part: 'afternoon' });
  assert.equal(env.store.todo(id).part, 'afternoon');
  await assert.rejects(env.store.addTodo({ title: 'bad', part: 'evening' }));
});

test('the edit sheet can move a todo to another part; a bad part is refused', async () => {
  const { store } = await makeEnv();
  const { id } = await store.addTodo({ title: 'x', part: 'morning' });
  await store.updateTodo(id, { part: 'night' });
  assert.equal(store.todo(id).part, 'night');
  await assert.rejects(store.updateTodo(id, { part: null }));
  assert.equal(store.todo(id).part, 'night');
});

test('restoring a snapshot from before parts existed puts it in Morning', async () => {
  const { store } = await makeEnv();
  const { id } = await store.addTodo({ title: 'x', part: 'night' });
  const { part, ...old } = store.todo(id);
  await store.restoreTodo(old);
  assert.equal(store.todo(id).part, 'morning');
});

test('groups without an order get one on load, so a rename keeps the list in place', async () => {
  const env = await makeEnv();
  await env.adapter.commit([
    { store: 'groups', type: 'put', value: { id: 'g1', name: 'Alpha', createdAt: 'x' } },
    { store: 'groups', type: 'put', value: { id: 'g2', name: 'Beta', createdAt: 'x' } },
    { store: 'groups', type: 'put', value: { id: 'g3', name: 'Gamma', order: 1, createdAt: 'x' } },
  ]);
  const store = await env.reopen();
  const ids = () => sortGroups(store.groups()).map((g) => g.id);
  assert.deepEqual(ids(), ['g3', 'g1', 'g2']); // as shown before: ordered first, then A to Z
  const saved = (await env.adapter.load()).groups;
  assert.deepEqual(Object.fromEntries(saved.map((g) => [g.id, g.order])), { g3: 1, g1: 2, g2: 3 });
  await store.renameGroup('g1', 'Zulu'); // would have sorted last by name
  assert.deepEqual(ids(), ['g3', 'g1', 'g2']);
});

test('an import with groups without an order stores them numbered', async () => {
  const { store, adapter } = await makeEnv();
  await store.replaceAll({
    todos: [],
    groups: [{ id: 'g1', name: 'Work', createdAt: 'x' }, { id: 'g2', name: 'Home', createdAt: 'x' }],
    exportedAt: '2026-11-01T00:00:00.000Z',
  });
  const orders = Object.fromEntries((await adapter.load()).groups.map((g) => [g.id, g.order]));
  assert.deepEqual(orders, { g2: 1, g1: 2 });
  assert.deepEqual(store.groups().map((g) => g.order).sort(), [1, 2]);
});

// Groups without an order, and a launch whose write of the new orders fails.
async function failedLaunch() {
  const env = await makeEnv();
  await env.adapter.commit([
    { store: 'groups', type: 'put', value: { id: 'a', name: 'Alpha', createdAt: 'x' } },
    { store: 'groups', type: 'put', value: { id: 'b', name: 'Beta', createdAt: 'x' } },
    { store: 'groups', type: 'put', value: { id: 'c', name: 'Gamma', createdAt: 'x' } },
  ]);
  env.adapter.failNext();
  const error = console.error;
  const errors = [];
  console.error = (...a) => errors.push(a);
  try {
    await env.reopen();
  } finally {
    console.error = error;
  }
  assert.equal(errors.length, 1);
  return env;
}
const shown = (groups) => sortGroups(groups).map((g) => g.name);

test('a failed launch write leaves memory as saved, and the next launch numbers the groups', async () => {
  const env = await failedLaunch();
  assert.deepEqual(env.store.groups(), (await env.adapter.load()).groups);
  const next = await env.reopen();
  assert.ok(next.groups().every((g) => Number.isFinite(g.order)));
});

test('after a failed launch write, each group action shows the same order on the next launch', async (t) => {
  for (const [what, act, expect] of [
    ['move', (s) => s.moveGroup('c', -1), ['Alpha', 'Gamma', 'Beta']],
    ['rename', (s) => s.renameGroup('a', 'Zulu'), ['Beta', 'Gamma', 'Zulu']], // the old jump, this session only
    ['add', (s) => s.addGroup('Aardvark'), ['Alpha', 'Beta', 'Gamma', 'Aardvark']], // a new group goes last
    ['delete', (s) => s.deleteGroup('a'), ['Beta', 'Gamma']],
    ['rename then move', async (s) => { await s.renameGroup('a', 'Zulu'); await s.moveGroup('b', 1); }, ['Gamma', 'Beta', 'Zulu']],
    ['add then move', async (s) => { await s.addGroup('Delta'); await s.moveGroup('b', 1); }, ['Alpha', 'Gamma', 'Beta', 'Delta']],
  ]) {
    await t.test(what, async () => {
      const env = await failedLaunch();
      await act(env.store);
      const now = shown(env.store.groups());
      assert.deepEqual(now, expect);
      assert.deepEqual(shown((await env.reopen()).groups()), now);
      assert.ok((await env.adapter.load()).groups.every((g) => Number.isFinite(g.order)));
    });
  }
});

test('group actions run one at a time: a move right after a rename keeps the new name', async () => {
  const env = await makeEnv();
  await env.store.addGroup('Alpha');
  const b = await env.store.addGroup('Beta');
  // Options fires the rename on change and the move on the click that caused it, without waiting.
  await Promise.all([env.store.renameGroup(b.id, 'Bravo'), env.store.moveGroup(b.id, -1)]);
  assert.equal(env.store.groups().find((g) => g.id === b.id).name, 'Bravo');
  assert.equal((await env.adapter.load()).groups.find((g) => g.id === b.id).name, 'Bravo');
  assert.deepEqual(shown(env.store.groups()), ['Bravo', 'Alpha']);
  // A failed action doesn't block the next.
  await Promise.all([assert.rejects(env.store.renameGroup(b.id, 'alpha')), env.store.renameGroup(b.id, 'Bee')]);
  assert.equal(env.store.groups().find((g) => g.id === b.id).name, 'Bee');
});

test('a new group goes last and, with every order fine, is the only record written', async () => {
  const env = await makeEnv();
  await env.store.addGroup('Work');
  const h = await env.store.addGroup('Home');
  await env.store.deleteGroup(h.id); // leaves a gap: orders 1 and none
  await env.store.addGroup('Errands');
  const commit = env.adapter.commit;
  const seen = [];
  env.adapter.commit = (ops) => { seen.push(ops.length); return commit(ops); };
  const a = await env.store.addGroup('Admin');
  assert.deepEqual(seen, [1]);
  assert.equal(a.order, 3);
  assert.deepEqual(shown(env.store.groups()), ['Work', 'Errands', 'Admin']);
});

test('a failed add changes nothing, and a retry still goes last', async (t) => {
  for (const [what, setup] of [['orders fine', makeEnv], ['after a failed launch write', failedLaunch]]) {
    await t.test(what, async () => {
      const env = await setup();
      if (what === 'orders fine') { await env.store.addGroup('Alpha'); await env.store.addGroup('Beta'); }
      const before = structuredClone(env.store.groups());
      env.adapter.failNext();
      await assert.rejects(env.store.addGroup('Aardvark'));
      assert.deepEqual(env.store.groups(), before);
      assert.deepEqual((await env.adapter.load()).groups.length, before.length);
      await env.store.addGroup('Aardvark');
      assert.equal(shown(env.store.groups()).at(-1), 'Aardvark');
    });
  }
});

// Makes the adapter apply writes in call order, as IndexedDB runs write transactions, and holds every adapter call
// made after this one until release(). Reads wait for earlier writes too.
function holdNextWrite(adapter) {
  let release;
  let chain = new Promise((r) => { release = r; });
  for (const name of ['commit', 'replaceAll', 'load']) {
    const fn = adapter[name];
    adapter[name] = (arg) => {
      const run = chain.then(() => fn(arg));
      if (name !== 'load') chain = run.catch(() => {});
      return run;
    };
  }
  return release;
}

const settle = () => new Promise((r) => setImmediate(r));

async function groupedTodo(recur = null) {
  const env = await makeEnv();
  const g = await env.store.addGroup('Home');
  const { id } = await env.store.addTodo({ title: 'Water plants', groupId: g.id, recur });
  return { env, g, id };
}

async function bothStores(env, id) {
  return [env.store.todo(id), (await env.adapter.load()).todos.find((t) => t.id === id)];
}

// Each todo action, against deleteGroup in both orders (skip on a weekly todo). `run` returns the id to check;
// `want` checks the record (undefined if gone) in memory and in the adapter.
const actions = [
  ['tomorrow', (s, id) => s.tomorrow(id).then(() => id), (t) => assert.equal(t.due, '2026-11-02')],
  ['skip', (s, id) => s.skip(id).then(() => id), (t) => assert.equal(t.due, '2026-11-02'), rule.weekly(1)],
  ['complete', (s, id) => s.complete(id).then(() => id), (t) => assert.equal(t, undefined)],
  ['deleteTodo', (s, id) => s.deleteTodo(id).then(() => id), (t) => assert.equal(t, undefined)],
  ['updateTodo', (s, id) => s.updateTodo(id, { title: 'Water ferns' }).then(() => id), (t) => assert.equal(t.title, 'Water ferns')],
  ['restoreTodo', (s, id) => s.restoreTodo({ ...s.todo(id), title: 'Restored' }).then(() => id), (t) => assert.equal(t.title, 'Restored')],
  ['addTodo', (s, id, g) => s.addTodo({ title: 'New', groupId: g.id }).then((r) => r.id), (t) => assert.equal(t.title, 'New')],
];

async function checkBoth(env, id, want) {
  for (const t of await bothStores(env, id)) {
    want(t);
    if (t) assert.equal(t.groupId, null);
  }
}

test('deleteGroup waits for a todo action still saving, so it does not save over it', async (t) => {
  for (const [name, run, want, recur] of actions) {
    await t.test(name, async () => {
      const { env, g, id } = await groupedTodo(recur);
      const release = holdNextWrite(env.adapter);
      const acting = run(env.store, id, g);
      await settle();
      const deleting = env.store.deleteGroup(g.id);
      await settle();
      release();
      const [checkId] = await Promise.all([acting, deleting]);
      await checkBoth(env, checkId, want);
    });
  }
});

test('a todo action called while deleteGroup is saving does not write back the deleted group', async (t) => {
  for (const [name, run, want, recur] of actions) {
    await t.test(name, async () => {
      const { env, g, id } = await groupedTodo(recur);
      const release = holdNextWrite(env.adapter);
      const deleting = env.store.deleteGroup(g.id);
      await settle(); // its write is out and held before the todo action reads the todo
      const acting = run(env.store, id, g);
      await settle();
      release();
      const [checkId] = await Promise.all([acting, deleting]);
      await checkBoth(env, checkId, want);
    });
  }
});

const backup = {
  todos: [{ id: 'kept', title: 'Kept', due: '2026-11-01', part: 'morning', groupId: 'g9', priority: 0, recur: null, lastDone: null, createdAt: 'x', updatedAt: 'x' }],
  groups: [{ id: 'g9', name: 'Imported', createdAt: 'x', order: 1 }],
  exportedAt: '2026-11-01T00:00:00.000Z',
};

test('a group action called while an import is saving does not put its old group back', async () => {
  const { env, g } = await groupedTodo();
  const release = holdNextWrite(env.adapter);
  const importing = env.store.replaceAll(backup);
  const renaming = env.store.renameGroup(g.id, 'Garden');
  await settle();
  release();
  await importing;
  await assert.rejects(renaming, /No such group/);
  assert.deepEqual(env.store.groups().map((x) => x.id), ['g9']);
  assert.deepEqual((await env.adapter.load()).groups.map((x) => x.id), ['g9']);
});

test('a todo action called while an import is saving does not put its old todo back', async () => {
  const { env, id } = await groupedTodo();
  const release = holdNextWrite(env.adapter);
  const importing = env.store.replaceAll(backup);
  const moving = env.store.tomorrow(id);
  const keptMoving = env.store.tomorrow('kept'); // acts on the imported todo
  keptMoving.catch(() => {}); // checked below, after `moving`
  await settle();
  release();
  await importing;
  await assert.rejects(moving, /No such todo/);
  await keptMoving;
  assert.deepEqual((await env.adapter.load()).todos.map((t) => t.id), ['kept']);
  assert.equal(env.store.todo('kept').due, '2026-11-02');
});

test('a failed write does not block the writes queued behind it', async () => {
  const { env, g, id } = await groupedTodo();
  env.adapter.failNext();
  await Promise.all([assert.rejects(env.store.tomorrow(id)), env.store.renameGroup(g.id, 'Garden'), env.store.updateTodo(id, { title: 'Water ferns' })]);
  assert.equal(env.store.groups()[0].name, 'Garden');
  assert.equal(env.store.todo(id).due, '2026-11-01');
  assert.equal(env.store.todo(id).title, 'Water ferns');
});

test('the delete event carries the deleted record, so a listener can offer to put it back (issue 12)', async () => {
  const { store } = await makeEnv();
  const { id } = await store.addTodo({ title: 'Buy milk', due: '2026-11-04' });
  const before = store.todo(id);
  const events = [];
  store.on((e) => events.push(e));
  await store.deleteTodo(id);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'delete');
  assert.deepEqual(events[0].todo, before);
  await store.restoreTodo(events[0].todo);
  assert.deepEqual(store.todo(id), before);
});
