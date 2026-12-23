import test from 'node:test';
import assert from 'node:assert/strict';
import { daysAgo, deletedText, ordinal, recurSummary, savedFor, shortDate } from '../src/js/ui/format.js';

test('ordinal', () => {
  const got = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal);
  assert.deepEqual(got, ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st']);
});

test('recurSummary', () => {
  assert.equal(recurSummary({ freq: 'daily' }), 'Every day');
  assert.equal(recurSummary({ freq: 'monthly', monthDay: 15 }), 'Every month on the 15th');
  assert.equal(recurSummary({ freq: 'monthly', monthDay: 31 }), 'Every month on the 31st, or the last day');
  assert.equal(recurSummary({ freq: 'interval', n: 2, unit: 'weeks' }), 'Every 2 weeks');
  assert.equal(recurSummary({ freq: 'interval', n: 1, unit: 'days' }), 'Every day');
  assert.match(recurSummary({ freq: 'weekly', weekdays: [4, 1] }), /^Every .+, .+$/);
  assert.match(recurSummary({ freq: 'yearly', month: 2, monthDay: 29 }), /29/);
});

test('daysAgo floors whole days', () => {
  const now = new Date('2026-11-10T12:00:00Z');
  assert.equal(daysAgo('2026-11-01T12:00:00Z', now), 9);
  assert.equal(daysAgo('2026-11-01T13:00:00Z', now), 8);
});

// The device's locale decides the words, so the expected ones are built the same way.
const weekdayOf = (y, m, d) => new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(new Date(y, m - 1, d));

test('savedFor: tomorrow, then the weekday for the rest of the week, then the short date', () => {
  const today = '2026-12-29'; // Tue
  assert.equal(savedFor('2026-12-30', today), 'tomorrow');
  assert.equal(savedFor('2026-12-31', today), weekdayOf(2026, 12, 31));
  assert.equal(savedFor('2027-01-04', today), weekdayOf(2027, 1, 4)); // six days on, across the year's end
  assert.notEqual(savedFor('2027-01-04', today), savedFor('2026-12-31', today));
  assert.equal(savedFor('2027-01-05', today), shortDate('2027-01-05')); // a week on: the same weekday as today, so the date
  assert.equal(savedFor('2027-03-01', today), shortDate('2027-03-01'));
});

test('deletedText ends in one full stop, or in the title\'s own closing mark', () => {
  assert.equal(deletedText('Buy milk'), 'Deleted Buy milk.');
  assert.equal(deletedText('Call mom?'), 'Deleted Call mom?');
  assert.equal(deletedText('Go!'), 'Deleted Go!');
  assert.equal(deletedText('Read ch. 4.'), 'Deleted Read ch. 4.');
});
