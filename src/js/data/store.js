// The only writer. State lives in memory (so export can read it synchronously inside a
// tap); every mutation awaits its adapter commit first, then updates memory and emits "change".
// Actions read today() when they run, not when the list was rendered.

import { isValid, todayLocal } from '../core/date.js';
import { findGroupByName, isPart, normalizeTodo, numberGroups, sortGroups, validateGroup, validateTodo } from '../core/model.js';
import { DELETE, complete, schedule, skip, tomorrow } from '../core/recur.js';
import { partAt } from '../core/today.js';

const WEEK_MS = 7 * 24 * 36e5;

// randomUUID only exists on secure pages; a phone loading the dev server over plain http lacks it.
function randomUuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function createStore({
  adapter,
  today = () => todayLocal(),
  now = () => new Date(),
  uuid = randomUuid,
}) {
  const bus = new EventTarget();
  let todos = new Map();
  let groups = new Map();
  let meta = new Map();

  const emit = (detail) => bus.dispatchEvent(new CustomEvent('change', { detail }));
  const iso = () => now().toISOString();
  const put = (store, value) => ({ store, type: 'put', value });
  const del = (store, key) => ({ store, type: 'delete', key });

  function load(data) {
    todos = new Map(data.todos.map((t) => [t.id, t]));
    groups = new Map(data.groups.map((g) => [g.id, g]));
    meta = new Map(Object.entries(data.meta));
  }

  function need(map, id, label) {
    const rec = map.get(id);
    if (!rec) throw new Error(`No such ${label}`);
    return rec;
  }

  function checked(todo) {
    const problem = validateTodo(todo);
    if (problem) throw new Error(problem);
    return todo;
  }

  // Every action that writes (all of them run after init) runs one at a time, and reads memory only when its turn comes. Callers don't wait:
  // Options fires a rename (on change) and a move (on the click that caused it) together, and a todo action can
  // still be saving when a group delete or an import starts. An action that read memory before an earlier write
  // landed would save the old record back over it. A failed action doesn't hold up the next.
  // Only the public actions are queued; the helpers below never await a queued call, or the queue would deadlock.
  let writeQueue = Promise.resolve();
  const queued = (fn) => (...args) => {
    const run = writeQueue.then(() => fn(...args));
    writeQueue = run.catch(() => {});
    return run;
  };
  const queuedRestore = queued(restore);

  const knownGroup = (id) => (id && groups.has(id) ? id : null);

  async function saveTodo(next, type, before) {
    await adapter.commit([put('todos', next)]);
    todos.set(next.id, next);
    emit({ type, ids: [next.id] });
    return { id: next.id, undo: () => queuedRestore(before) };
  }

  // Put a snapshot back. If its group was deleted meanwhile it comes back ungrouped; a snapshot
  // from before parts existed is stored with part Morning (parts aren't shown).
  async function restore(before) {
    const rec = { ...before, part: isPart(before.part) ? before.part : 'morning', groupId: knownGroup(before.groupId) };
    await adapter.commit([put('todos', rec)]);
    todos.set(rec.id, rec);
    emit({ type: 'undo', ids: [rec.id] });
  }

  async function transition(type, id, fn) {
    const before = need(todos, id, 'todo');
    const after = fn(before, today());
    if (after === DELETE) {
      await adapter.commit([del('todos', id)]);
      todos.delete(id);
      emit({ type, ids: [id] });
      return { id, undo: () => queuedRestore(before) };
    }
    return saveTodo({ ...after, updatedAt: iso() }, type, before);
  }

  function groupName(name, exceptId) {
    const trimmed = name.trim();
    const group = { id: exceptId ?? 'new', name: trimmed };
    const problem = validateGroup(group);
    if (problem) throw new Error(problem);
    const same = findGroupByName([...groups.values()].filter((g) => g.id !== exceptId), trimmed);
    if (same) throw new Error(`A group named "${trimmed}" already exists`);
    return trimmed;
  }

  return {
    async init() {
      const data = await adapter.load();
      const { groups: numbered, changed } = numberGroups(data.groups);
      // Memory takes the new orders only once they're saved, so it never disagrees with the database (a later write
      // of a few groups would otherwise leave the rest unnumbered). If the write fails, this session keeps the old
      // order, and the next launch tries again.
      try {
        if (changed.length) await adapter.commit(changed.map((g) => put('groups', g)));
        data.groups = numbered;
      } catch (err) {
        console.error(err);
      }
      load(data);
    },

    on: (fn) => bus.addEventListener('change', (e) => fn(e.detail)),

    todos: () => [...todos.values()],
    groups: () => [...groups.values()],
    todo: (id) => todos.get(id),
    snapshot: () => ({ todos: [...todos.values()], groups: [...groups.values()] }),

    addTodo: queued(async (input) => {
      if (input.due !== undefined && !isValid(input.due)) throw new Error('Invalid due date');
      const start = input.due ?? today();
      const { recur, due } = schedule(input.recur ?? null, start);
      const stamp = iso();
      const todo = checked({
        id: uuid(),
        title: String(input.title ?? '').trim(),
        due,
        part: input.part ?? partAt(now()),
        groupId: knownGroup(input.groupId),
        priority: input.priority ? 1 : 0,
        recur,
        lastDone: null,
        createdAt: stamp,
        updatedAt: stamp,
      });
      const ops = [put('todos', todo)];
      if (!meta.has('firstWriteAt')) ops.push(put('meta', { key: 'firstWriteAt', value: stamp }));
      await adapter.commit(ops);
      todos.set(todo.id, todo);
      if (!meta.has('firstWriteAt')) meta.set('firstWriteAt', stamp);
      emit({ type: 'add', ids: [todo.id] });
      return { id: todo.id, undo: null };
    }),

    // Edit-save. Touching the rule or the due date re-anchors a recurring todo from that date, which is kept.
    updateTodo: queued(async (id, patch) => {
      const before = need(todos, id, 'todo');
      const next = normalizeTodo({ ...before, ...patch, id });
      next.groupId = knownGroup(next.groupId);
      if (next.priority !== 0) next.priority = 1;
      if ('recur' in patch || 'due' in patch) {
        if (next.recur && !isValid(next.due)) throw new Error('Invalid due date');
        const s = schedule(next.recur, next.due);
        next.recur = s.recur;
        next.due = s.due;
      }
      if (!next.recur) next.lastDone = null;
      next.updatedAt = iso();
      return saveTodo(checked(next), 'edit', before);
    }),

    restoreTodo: queuedRestore,
    complete: queued((id) => transition('complete', id, complete)),
    tomorrow: queued((id) => transition('tomorrow', id, tomorrow)),
    skip: queued((id) => transition('skip', id, skip)),

    deleteTodo: queued(async (id) => {
      const before = need(todos, id, 'todo');
      await adapter.commit([del('todos', id)]);
      todos.delete(id);
      // `todo` is the record as it was, so a listener can offer to put it back (restoreTodo): Today's notice line does.
      emit({ type: 'delete', ids: [id], todo: before });
      return { id, undo: () => queuedRestore(before) };
    }),

    addGroup: queued(async (name) => {
      const clean = groupName(name);
      const existing = [...groups.values()];
      const group = { id: uuid(), name: clean, createdAt: iso() };
      // Last in the list. If some groups have no order (a failed launch write) or share one, all are numbered in the
      // order shown, the new one last, in the same write; otherwise it takes the next number.
      const renumber = numberGroups(existing).changed.length > 0;
      const changed = renumber
        ? [...sortGroups(existing), group].map((g, i) => ({ ...g, order: i + 1 })).filter((g) => groups.get(g.id)?.order !== g.order)
        : [{ ...group, order: Math.max(0, ...existing.map((g) => g.order)) + 1 }];
      await adapter.commit(changed.map((g) => put('groups', g)));
      for (const g of changed) groups.set(g.id, g);
      emit({ type: 'group', ids: changed.map((g) => g.id) });
      return groups.get(group.id);
    }),

    // Moves a group one place up (-1) or down (1) and renumbers them 1..n so ties can't linger.
    moveGroup: queued(async (id, delta) => {
      need(groups, id, 'group');
      const list = sortGroups([...groups.values()]);
      const from = list.findIndex((g) => g.id === id);
      const to = from + delta;
      if (to < 0 || to >= list.length) return;
      list.splice(to, 0, ...list.splice(from, 1));
      const changed = list.map((g, i) => ({ ...g, order: i + 1 })).filter((g) => groups.get(g.id).order !== g.order);
      await adapter.commit(changed.map((g) => put('groups', g)));
      for (const g of changed) groups.set(g.id, g);
      emit({ type: 'group', ids: changed.map((g) => g.id) });
    }),

    renameGroup: queued(async (id, name) => {
      const group = { ...need(groups, id, 'group'), name: groupName(name, id) };
      await adapter.commit([put('groups', group)]);
      groups.set(id, group);
      emit({ type: 'group', ids: [id] });
    }),

    // Its todos become ungrouped, in the same transaction.
    deleteGroup: queued(async (id) => {
      need(groups, id, 'group');
      const moved = [...todos.values()]
        .filter((t) => t.groupId === id)
        .map((t) => ({ ...t, groupId: null, updatedAt: iso() }));
      await adapter.commit([...moved.map((t) => put('todos', t)), del('groups', id)]);
      for (const t of moved) todos.set(t.id, t);
      groups.delete(id);
      emit({ type: 'group', ids: [id, ...moved.map((t) => t.id)] });
    }),

    lastBackupAt: () => meta.get('lastBackupAt') ?? null,

    markBackedUp: queued(async () => {
      const value = iso();
      await adapter.commit([put('meta', { key: 'lastBackupAt', value })]);
      meta.set('lastBackupAt', value);
      emit({ type: 'backup', ids: [] });
    }),

    // Shown after 7 days without a backup. Never on an empty app.
    backupStale() {
      if (todos.size === 0) return false;
      const since = meta.get('lastBackupAt') ?? meta.get('firstWriteAt');
      return since ? now() - new Date(since) > WEEK_MS : false;
    },

    // `parsed` comes from parseBackup, so it is already validated.
    // Memory is built from what was written, not read back: a read that failed after the write would leave the old
    // todos in memory over the imported database. The adapter keeps its other meta keys, so memory keeps them too.
    replaceAll: queued(async (parsed) => {
      const data = {
        todos: parsed.todos,
        groups: numberGroups(parsed.groups).groups, // a backup may have groups without an order
        meta: { lastBackupAt: parsed.exportedAt },
      };
      await adapter.replaceAll(data);
      load({ ...data, meta: { ...Object.fromEntries(meta), ...data.meta } });
      emit({ type: 'import', ids: [] });
    }),
  };
}
