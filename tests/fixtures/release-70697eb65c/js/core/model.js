// Record shapes, normalize (strip unknown fields), validate, and format upgrades.
// Used by IndexedDB migrations and by backup import, so both share one path.

import { isValid } from './date.js';

export const CURRENT_FORMAT = 2;

// The parts of the day. Every todo is stored with one (set when it's added); the app no longer
// shows them or sorts by them (2026-11-21), but they're kept so nothing is lost.
export const PARTS = ['morning', 'afternoon', 'night'];
export const isPart = (p) => PARTS.includes(p);

const TODO_KEYS = ['id', 'title', 'due', 'part', 'groupId', 'priority', 'recur', 'lastDone', 'createdAt', 'updatedAt'];
const GROUP_KEYS = ['id', 'name', 'order', 'createdAt'];

const pick = (rec, keys) => Object.fromEntries(keys.filter((k) => k in rec).map((k) => [k, rec[k]]));

// Append a step per format bump: (rec) => rec for fromFormat -> fromFormat + 1.
const todoSteps = {
  1: (rec) => ({ ...rec, part: isPart(rec.part) ? rec.part : 'morning' }),
};
const groupSteps = {
  1: (rec) => rec,
};

function run(steps, rec, fromFormat) {
  let out = rec;
  for (let f = fromFormat; f < CURRENT_FORMAT; f++) out = steps[f](out);
  return out;
}

export const upgradeTodo = (rec, fromFormat) => run(todoSteps, rec, fromFormat);
export const upgradeGroup = (rec, fromFormat) => run(groupSteps, rec, fromFormat);

// Upgrades whole lists, for steps that need both stores. Format 1 -> 2: a todo in a group named
// Morning, Afternoon, or Night (the old app's import made them) gets that part. Every other todo
// lands in Morning. The groups and their todos stay put: parts aren't shown since the flat list
// (2026-11-21), so the group is what keeps them together. (Until then the group was folded into
// the part and deleted; databases upgraded before that keep the folded result.)
export function upgradeAll({ todos, groups }, fromFormat) {
  let t = todos.map((rec) => upgradeTodo(rec, fromFormat));
  const g = groups.map((rec) => upgradeGroup(rec, fromFormat));
  if (fromFormat < 2) {
    const partOf = new Map();
    for (const grp of g) {
      const key = typeof grp.name === 'string' ? grp.name.trim().toLowerCase() : '';
      if (isPart(key)) partOf.set(grp.id, key);
    }
    t = t.map((rec) => (partOf.has(rec.groupId) ? { ...rec, part: partOf.get(rec.groupId) } : rec));
  }
  return { todos: t, groups: g };
}

export function normalizeTodo(rec) {
  const t = pick(rec, TODO_KEYS);
  t.title = typeof t.title === 'string' ? t.title.trim() : t.title;
  t.groupId = t.groupId ?? null;
  t.priority = t.priority ?? 0;
  t.recur = t.recur ?? null;
  t.lastDone = t.lastDone ?? null;
  return t;
}

export const normalizeGroup = (rec) => pick(rec, GROUP_KEYS);

// The group with this name, ignoring case and spaces around it (names are unique that way), or undefined.
export const findGroupByName = (groups, name) => {
  const key = name.trim().toLowerCase();
  return [...groups].find((g) => g.name.trim().toLowerCase() === key);
};

// Groups in the order the user arranged them; groups without an order, then ties, go A to Z.
export const sortGroups = (groups) =>
  [...groups].sort((a, b) =>
    (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

// Gives every group its own order. Groups from old imports may have none, or share one, and then sort by name,
// so a rename could move them (and close the keyboard in Options). If any group lacks an order or shares one,
// all are renumbered 1..n in the order shown now, so nothing visibly moves. `changed` lists the records to write.
export function numberGroups(groups) {
  const orders = groups.map((g) => g.order);
  const fine = orders.every(Number.isFinite) && new Set(orders).size === orders.length;
  if (fine) return { groups: [...groups], changed: [] };
  const numbered = sortGroups(groups).map((g, i) => (g.order === i + 1 ? g : { ...g, order: i + 1 }));
  return { groups: numbered, changed: numbered.filter((g) => !groups.includes(g)) };
}

function validRecur(r) {
  if (r === null) return true;
  if (!r || typeof r !== 'object') return false;
  switch (r.freq) {
    case 'daily':
      return true;
    case 'weekly':
      return Array.isArray(r.weekdays) && r.weekdays.length > 0 &&
        r.weekdays.every((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    case 'interval':
      return Number.isInteger(r.n) && r.n >= 1 && r.n <= 365 && (r.unit === 'days' || r.unit === 'weeks');
    case 'monthly':
      return Number.isInteger(r.monthDay) && r.monthDay >= 1 && r.monthDay <= 31;
    case 'yearly':
      return Number.isInteger(r.month) && r.month >= 1 && r.month <= 12 &&
        Number.isInteger(r.monthDay) && r.monthDay >= 1 && r.monthDay <= 31;
    default:
      return false;
  }
}

// Returns an error string, or null when valid.
export function validateTodo(t) {
  if (typeof t.id !== 'string' || !t.id) return 'todo has no id';
  if (typeof t.title !== 'string' || !t.title) return 'todo has an empty title';
  if (!isValid(t.due)) return `todo "${t.title}" has an invalid due date`;
  if (!isPart(t.part)) return `todo "${t.title}" has no part of the day (morning, afternoon, or night)`;
  if (t.priority !== 0 && t.priority !== 1) return `todo "${t.title}" has an invalid priority`;
  if (!validRecur(t.recur)) return `todo "${t.title}" has an invalid repeat rule`;
  if (t.lastDone !== null && !isValid(t.lastDone)) return `todo "${t.title}" has an invalid last-done date`;
  return null;
}

export function validateGroup(g) {
  if (typeof g.id !== 'string' || !g.id) return 'group has no id';
  if (typeof g.name !== 'string' || !g.name.trim()) return 'group has an empty name';
  if (g.order !== undefined && !Number.isFinite(g.order)) return `group "${g.name}" has an invalid order`;
  return null;
}
