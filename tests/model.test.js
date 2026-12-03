import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_FORMAT, findGroupByName, normalizeGroup, numberGroups, sortGroups, normalizeTodo, upgradeAll, upgradeGroup, upgradeTodo, validateGroup, validateTodo,
} from '../src/js/core/model.js';

const good = {
  id: 'a', title: 'Pay rent', due: '2026-11-01', part: 'morning', groupId: null, priority: 0, recur: null, lastDone: null,
  createdAt: '2026-11-01T17:30:00.000Z', updatedAt: '2026-11-01T17:30:00.000Z',
};

test('a good todo validates', () => assert.equal(validateTodo(good), null));

test('bad todos are rejected (case 41)', () => {
  const bad = [
    { ...good, id: '' },
    { ...good, title: '' },
    { ...good, due: '2026-02-30' },
    { ...good, priority: 2 },
    { ...good, recur: { freq: 'weekly', weekdays: [] } },
    { ...good, recur: { freq: 'weekly', weekdays: [7] } },
    { ...good, recur: { freq: 'monthly', monthDay: 32 } },
    { ...good, recur: { freq: 'yearly', month: 13, monthDay: 1 } },
    { ...good, recur: { freq: 'hourly' } },
    { ...good, recur: { freq: 'interval', n: 0, unit: 'days' } },
    { ...good, recur: { freq: 'interval', n: 2, unit: 'months' } },
    { ...good, recur: { freq: 'interval', n: 2.5, unit: 'days' } },
    { ...good, lastDone: '2026-13-01' },
    { ...good, part: undefined },
    { ...good, part: 'evening' },
    { ...good, part: 'Morning' },
  ];
  for (const t of bad) assert.notEqual(validateTodo(t), null, JSON.stringify(t));
});

test('normalize strips unknown fields, trims, and fills defaults', () => {
  const n = normalizeTodo({ id: 'a', title: '  hi  ', due: '2026-11-01', part: 'night', junk: 1 });
  assert.deepEqual(n, { id: 'a', title: 'hi', due: '2026-11-01', part: 'night', groupId: null, priority: 0, recur: null, lastDone: null });
  assert.deepEqual(normalizeGroup({ id: 'g', name: 'Work', order: 1, createdAt: 'x', junk: 1 }), {
    id: 'g', name: 'Work', order: 1, createdAt: 'x',
  });
});

test('groups: no name is reserved, "Other" and the part names included', () => {
  for (const name of ['Other', ' oTHER ', 'Morning', ' afternoon', 'NIGHT ']) {
    assert.equal(validateGroup({ id: 'g', name }), null);
  }
  assert.notEqual(validateGroup({ id: 'g', name: '  ' }), null);
  assert.notEqual(validateGroup({ id: 'g', name: 'Home', order: 'x' }), null);
  assert.notEqual(validateGroup({ id: 'g', name: 'Home', order: null }), null);
  assert.equal(validateGroup({ id: 'g', name: 'Work' }), null);
});

test('upgrade at the current format is a no-op', () => {
  assert.equal(CURRENT_FORMAT, 2);
  assert.equal(upgradeTodo(good, CURRENT_FORMAT), good);
  const g = { id: 'g', name: 'Work' };
  assert.equal(upgradeGroup(g, CURRENT_FORMAT), g);
});

test('an interval rule validates', () => {
  assert.equal(validateTodo({ ...good, recur: { freq: 'interval', n: 14, unit: 'days' } }), null);
  assert.equal(validateTodo({ ...good, recur: { freq: 'interval', n: 2, unit: 'weeks' } }), null);
});

test('sortGroups: saved order first, then A to Z', () => {
  const list = [{ id: 'a', name: 'Zed' }, { id: 'b', name: 'Beta', order: 2 }, { id: 'c', name: 'Alpha', order: 1 }, { id: 'd', name: 'Able' }];
  assert.deepEqual(sortGroups(list).map((g) => g.id), ['c', 'b', 'd', 'a']);
});

test('format 1 -> 2: a todo gets Morning; a part it already has is kept', () => {
  const { part, ...old } = good;
  assert.equal(upgradeTodo(old, 1).part, 'morning');
  assert.equal(upgradeTodo({ ...old, part: 'night' }, 1).part, 'night');
  assert.equal(validateTodo(normalizeTodo(upgradeTodo(old, 1))), null);
});

test('format 1 -> 2: todos in a group named for a part get that part and stay in the group; others go to Morning', () => {
  const { part, ...old } = good;
  const groups = [{ id: 'm', name: 'Morning' }, { id: 'a', name: ' afternoon ' }, { id: 'n', name: 'NIGHT' }, { id: 'w', name: 'Work' }];
  const todos = ['m', 'a', 'n', 'w', null].map((groupId, i) => ({ ...old, id: `t${i}`, groupId }));
  const out = upgradeAll({ todos, groups }, 1);
  assert.deepEqual(out.groups.map((g) => g.id), ['m', 'a', 'n', 'w']);
  assert.deepEqual(out.todos.map((t) => [t.part, t.groupId]),
    [['morning', 'm'], ['afternoon', 'a'], ['night', 'n'], ['morning', 'w'], ['morning', null]]);
  assert.deepEqual(todos[0].groupId, 'm', 'inputs are not mutated');
});

test('upgradeAll at the current format changes nothing', () => {
  const groups = [{ id: 'w', name: 'Work' }];
  const out = upgradeAll({ todos: [good], groups }, CURRENT_FORMAT);
  assert.deepEqual(out, { todos: [good], groups });
});

test('findGroupByName ignores case and spaces around the name', () => {
  const groups = [{ id: 'g1', name: 'Work' }, { id: 'g2', name: ' Home ' }];
  assert.equal(findGroupByName(groups, 'work')?.id, 'g1');
  assert.equal(findGroupByName(groups, '  WORK  ')?.id, 'g1');
  assert.equal(findGroupByName(groups, 'home')?.id, 'g2');
  assert.equal(findGroupByName(groups, 'Errands'), undefined);
  assert.equal(findGroupByName([], 'Work'), undefined);
});

test('numberGroups leaves unique orders alone and numbers the rest in the order shown', () => {
  const ok = [{ id: 'a', name: 'B', order: 2 }, { id: 'b', name: 'A', order: 1.5 }];
  const same = numberGroups(ok);
  assert.deepEqual(same.changed, []);
  assert.equal(same.groups[0], ok[0]);
  assert.deepEqual(numberGroups([]), { groups: [], changed: [] });

  // Missing orders go after the ordered ones, A to Z, as sortGroups shows them now.
  const mixed = [{ id: 'z', name: 'zoo' }, { id: 'w', name: 'Work', order: 4 }, { id: 'h', name: 'home' }];
  const before = sortGroups(mixed).map((g) => g.id);
  const out = numberGroups(mixed);
  assert.deepEqual(sortGroups(out.groups).map((g) => g.id), before);
  assert.deepEqual(out.groups.map((g) => [g.id, g.order]), [['w', 1], ['h', 2], ['z', 3]]);
  assert.deepEqual(out.changed.map((g) => g.id), ['w', 'h', 'z']);
  assert.equal(mixed[0].order, undefined); // the input isn't changed

  // Shared orders count too; a group already at its number isn't rewritten.
  const tied = [{ id: 'a', name: 'A', order: 1 }, { id: 'b', name: 'B', order: 1 }];
  const t = numberGroups(tied);
  assert.deepEqual(t.groups.map((g) => g.order), [1, 2]);
  assert.deepEqual(t.changed.map((g) => g.id), ['b']);
  assert.equal(t.groups[0], tied[0]);
});
