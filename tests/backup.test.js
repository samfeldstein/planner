import test from 'node:test';
import assert from 'node:assert/strict';
import { BackupError, backupFileName, parseBackup, serializeBackup } from '../src/js/data/backup.js';
import { makeEnv } from './helpers.js';

const base = () => ({
  app: 'planner',
  format: 2,
  exportedAt: '2026-10-25T10:00:00.000Z',
  groups: [{ id: 'g1', name: 'Work', order: 1, createdAt: 'x' }],
  todos: [{
    id: 't1', title: 'Pay rent', due: '2026-11-01', part: 'afternoon', groupId: 'g1', priority: 1, recur: null, lastDone: null,
    createdAt: 'x', updatedAt: 'x',
  }],
});

const rejects = (obj, text) => assert.throws(() => parseBackup(typeof obj === 'string' ? obj : JSON.stringify(obj)), BackupError, text);

test('file name uses the local date', () => {
  assert.equal(backupFileName(new Date(2026, 10, 1, 23, 30)), 'planner-backup-2026-11-01.json');
});

test('export then parse round-trips', async () => {
  const { store } = await makeEnv();
  const g = await store.addGroup('Work');
  await store.addTodo({ title: 'a', groupId: g.id, priority: 1 });
  await store.addTodo({ title: 'b', recur: { freq: 'weekly', weekdays: [1, 3] } });
  const { name, json } = serializeBackup(store.snapshot(), new Date(2026, 10, 1, 12));
  assert.equal(name, 'planner-backup-2026-11-01.json');
  const parsed = parseBackup(json);
  assert.deepEqual(parsed.todos, store.todos());
  assert.deepEqual(parsed.groups, store.groups());
});

test('a valid file parses, including with a BOM and unknown fields (case 42)', () => {
  const file = base();
  file.todos[0].extra = 'dropped';
  const parsed = parseBackup(`﻿${JSON.stringify(file)}`);
  assert.equal(parsed.todos[0].extra, undefined);
  assert.equal(parsed.exportedAt, '2026-10-25T10:00:00.000Z');
});

test('a todo pointing at a missing group lands in Other', () => {
  const file = base();
  file.todos[0].groupId = 'ghost';
  assert.equal(parseBackup(JSON.stringify(file)).todos[0].groupId, null);
});

test('rejected files (case 41)', () => {
  rejects('', 'empty file');
  rejects('{nope', 'invalid JSON');
  rejects({ ...base(), app: 'other' }, 'wrong app');
  rejects({ ...base(), format: 3 }, 'newer format');
  rejects({ ...base(), format: 0 }, 'bad format');
  rejects({ ...base(), exportedAt: 'yesterday' }, 'bad export date');
  rejects({ ...base(), todos: null }, 'no todos list');
  rejects({ ...base(), todos: [null] }, 'bad entry');

  const dup = base();
  dup.todos.push({ ...dup.todos[0] });
  rejects(dup, 'duplicate ids');

  const badDate = base();
  badDate.todos[0].due = '2026-02-30';
  rejects(badDate, 'impossible date');

  const noTitle = base();
  noTitle.todos[0].title = '';
  rejects(noTitle, 'empty title');

  const twoGroups = base();
  twoGroups.groups.push({ id: 'g2', name: 'WORK', order: 2, createdAt: 'x' });
  rejects(twoGroups, 'duplicate group names');

  const other = base();
  other.groups[0].name = 'Other';
  assert.equal(parseBackup(JSON.stringify(other)).groups[0].name, 'Other', '"Other" is a fine group name');

  const night = base();
  night.groups[0].name = 'Night';
  assert.equal(parseBackup(JSON.stringify(night)).groups[0].name, 'Night', 'a part name is a fine group name now');

  const noPart = base();
  delete noPart.todos[0].part;
  rejects(noPart, 'missing part in a current backup');

  const badPart = base();
  badPart.todos[0].part = 'evening';
  rejects(badPart, 'unknown part');
});

test('the newer-format message says to update', () => {
  assert.throws(() => parseBackup(JSON.stringify({ ...base(), format: 3 })), /newer Planner/);
});

test('import replaces everything and sets lastBackupAt to the file date (cases 43-44)', async () => {
  const { store, adapter } = await makeEnv();
  await store.addTodo({ title: 'old' });
  const parsed = parseBackup(JSON.stringify(base()));

  adapter.failNext();
  await assert.rejects(store.replaceAll(parsed));
  assert.deepEqual(store.todos().map((t) => t.title), ['old'], 'failed import leaves old data');
  assert.equal((await adapter.load()).todos.length, 1);

  await store.replaceAll(parsed);
  assert.deepEqual(store.todos().map((t) => t.title), ['Pay rent']);
  assert.deepEqual(store.groups().map((g) => g.name), ['Work']);
  assert.equal(store.lastBackupAt(), '2026-10-25T10:00:00.000Z');
});

// "Memory" below is the store's own copy of the data; the adapter stands in for the database.
test('an import builds memory from what it wrote, so a failed read afterwards cannot leave the old todos (issue 5)', async () => {
  const { store, adapter } = await makeEnv();
  await store.addTodo({ title: 'old' });
  const parsed = parseBackup(JSON.stringify(base()));
  const seen = [];
  store.on((e) => { if (e.type === 'import') seen.push(store.todos().map((t) => t.title)); });
  const read = adapter.load;
  adapter.load = async () => { throw new Error('simulated read failure'); };

  await store.replaceAll(parsed);
  assert.deepEqual(seen, [['Pay rent']], 'one import event, sent once memory holds the backup');
  assert.deepEqual(store.groups().map((g) => g.name), ['Work']);
  assert.equal(store.lastBackupAt(), '2026-10-25T10:00:00.000Z');

  adapter.load = read;
  assert.deepEqual((await adapter.load()).todos.map((t) => t.title), ['Pay rent']);
});

test('after an import, memory holds what a fresh launch reads from the database (issue 5)', async () => {
  const env = await makeEnv();
  const { store } = env;
  await store.addTodo({ title: 'old' }); // sets firstWriteAt
  const file = base();
  file.exportedAt = '2026-10-20T10:00:00.000Z'; // over a week before the test clock in every test time zone
  file.groups = [{ id: 'g1', name: 'Work', createdAt: 'x' }, { id: 'g2', name: 'Home', createdAt: 'y' }]; // no order
  await store.replaceAll(parseBackup(JSON.stringify(file)));

  const fresh = await env.reopen(); // a second store on the same database, as a launch would make
  // A launch reads records in id order; right after an import memory has the todos in the file's order and the
  // groups in the order they were numbered. Lists sort on their own keys, so the comparison is by id.
  const byId = (snap) => JSON.stringify({
    todos: [...snap.todos].sort((a, b) => a.id.localeCompare(b.id)),
    groups: [...snap.groups].sort((a, b) => a.id.localeCompare(b.id)),
  });
  assert.equal(byId(store.snapshot()), byId(fresh.snapshot()));
  assert.deepEqual(store.groups().map((g) => g.order).sort(), [1, 2], 'groups in memory are numbered');
  assert.equal(store.lastBackupAt(), '2026-10-20T10:00:00.000Z');
  assert.equal(store.lastBackupAt(), fresh.lastBackupAt());
  assert.equal(store.backupStale(), true);
  assert.equal(fresh.backupStale(), true);
});

test('an import keeps the other saved facts in memory, and the backup date becomes the file\'s (issue 5)', async () => {
  const { store, adapter } = await makeEnv();
  await store.addTodo({ title: 'old' }); // sets firstWriteAt
  await store.markBackedUp(); // a newer backup date than the file's, which the import must replace in memory too
  const first = (await adapter.load()).meta.firstWriteAt;
  await store.replaceAll(parseBackup(JSON.stringify(base())));
  assert.equal(store.lastBackupAt(), '2026-10-25T10:00:00.000Z');
  assert.equal((await adapter.load()).meta.lastBackupAt, '2026-10-25T10:00:00.000Z');

  const commit = adapter.commit;
  const written = [];
  adapter.commit = (ops) => { written.push(...ops); return commit(ops); };
  await store.addTodo({ title: 'after the import' });
  assert.deepEqual(written.filter((op) => op.store === 'meta'), [], 'memory still knows firstWriteAt');
  assert.equal((await adapter.load()).meta.firstWriteAt, first);
});

test('a cancelled export never calls markBackedUp, so lastBackupAt is unchanged (case 44)', async () => {
  const { store } = await makeEnv();
  await store.addTodo({ title: 'x' });
  assert.equal(store.lastBackupAt(), null);
});

// A format 1 file, as the app wrote before parts of the day existed.
const oldFile = () => {
  const file = base();
  file.format = 1;
  for (const t of file.todos) delete t.part;
  return file;
};

test('an old backup imports with every todo in Morning', () => {
  const parsed = parseBackup(JSON.stringify(oldFile()));
  assert.deepEqual(parsed.todos.map((t) => [t.part, t.groupId]), [['morning', 'g1']]);
  assert.deepEqual(parsed.groups.map((g) => g.name), ['Work']);
});

test('an old backup with Afternoon and Night groups sets those parts and keeps the groups', () => {
  const file = oldFile();
  file.groups.push({ id: 'g2', name: 'Afternoon', order: 2, createdAt: 'x' }, { id: 'g3', name: 'night', order: 3, createdAt: 'x' });
  file.todos.push(
    { ...file.todos[0], id: 't2', groupId: 'g2' },
    { ...file.todos[0], id: 't3', groupId: 'g3' },
  );
  const parsed = parseBackup(JSON.stringify(file));
  assert.deepEqual(parsed.groups.map((g) => g.id), ['g1', 'g2', 'g3']);
  assert.deepEqual(parsed.todos.map((t) => [t.id, t.part, t.groupId]),
    [['t1', 'morning', 'g1'], ['t2', 'afternoon', 'g2'], ['t3', 'night', 'g3']]);
});

test('export writes the current format and keeps each todo\'s part', async () => {
  const { store } = await makeEnv();
  await store.addTodo({ title: 'a', part: 'night' });
  const { json } = serializeBackup(store.snapshot());
  const data = JSON.parse(json);
  assert.equal(data.format, 2);
  assert.equal(parseBackup(json).todos[0].part, 'night');
});
