import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMeetingDays } from '../src/lib/classDays.js';
import {
  calcSessionDates,
  editSessionDate,
  isDateless,
  recalcSessionDates,
  sessionKey,
  sessionOrderProblems,
} from '../src/lib/sessions.js';
import { addDays, weekday, compareIso } from '../src/lib/isoDate.js';

const MON_FRI = [1, 2, 3, 4, 5];
const tenDays = () =>
  Array.from({ length: 10 }, (_, i) => ({ label: `Day ${i + 1}`, date: null, dateSource: null }));

test('isoDate helpers', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-03-01', -1), '2027-02-28');
  assert.equal(weekday('2026-12-28'), 1); // Monday
  assert.ok(compareIso('2026-12-28', '2027-01-04') < 0);
});

test('parseMeetingDays', () => {
  assert.deepEqual(parseMeetingDays('Mon-Fri / 13:00-17:30'), MON_FRI);
  assert.deepEqual(parseMeetingDays('Mon–Fri 09:30–12:25'), MON_FRI);
  assert.deepEqual(parseMeetingDays('Mon/Wed 10:00'), [1, 3]);
  assert.deepEqual(parseMeetingDays('Tue & Thu'), [2, 4]);
  assert.deepEqual(parseMeetingDays('Tuesdays and Thursdays'), [2, 4]);
  assert.deepEqual(parseMeetingDays('MWF 9am'), [1, 3, 5]);
  assert.deepEqual(parseMeetingDays('TTh 2pm'), [2, 4]);
  // Minor 13: single-letter ranges.
  assert.deepEqual(parseMeetingDays('M-F 13:00-17:30'), MON_FRI);
  assert.deepEqual(parseMeetingDays('M–F'), MON_FRI);
  assert.deepEqual(parseMeetingDays('Mon.–Fri. 9am'), MON_FRI);
  assert.deepEqual(parseMeetingDays('M - Th'), [1, 2, 3, 4]);
  for (const x of ['TBA', null, '', '월-금 13:00', 'Room 301']) {
    assert.deepEqual(parseMeetingDays(x), [], String(x));
  }
});

test('calcSessionDates: Calculus Day 1–10 from Mon 28 Dec, Mon–Fri', () => {
  const s = tenDays();
  const out = calcSessionDates(s, { start: '2026-12-28', classDays: MON_FRI });
  assert.equal(out[0].date, '2026-12-28');
  assert.equal(out[4].date, '2027-01-01'); // Day 5 = Fri 1 Jan
  assert.equal(out[5].date, '2027-01-04'); // Day 6 = Mon 4 Jan
  assert.ok(out.every((x) => x.dateSource === 'calculated'));
  // Start on a Sunday: the first class day after it.
  assert.equal(
    calcSessionDates(s, { start: '2026-12-27', classDays: MON_FRI })[0].date,
    '2026-12-28',
  );
  // No class days: unchanged.
  assert.deepEqual(calcSessionDates(s, { start: '2026-12-28', classDays: [] }), s);
});

test('editSessionDate: a holiday shifts later calculated days, not earlier or user days', () => {
  const s = calcSessionDates(tenDays(), { start: '2026-12-28', classDays: MON_FRI });
  const moved = editSessionDate(s, 4, '2027-01-04', MON_FRI); // no class on 1 Jan
  assert.deepEqual([moved[4].date, moved[4].dateSource], ['2027-01-04', 'user']);
  assert.equal(moved[5].date, '2027-01-05');
  assert.equal(moved[9].date, '2027-01-11');
  assert.equal(moved[3].date, '2026-12-31'); // earlier ones untouched
  // A later user date stays put; calculated ones after it continue from it.
  const pinned = editSessionDate(moved, 7, '2027-01-12', MON_FRI);
  const again = editSessionDate(pinned, 4, '2027-01-05', MON_FRI);
  assert.equal(again[5].date, '2027-01-06');
  assert.equal(again[7].date, '2027-01-12');
  assert.equal(again[8].date, '2027-01-13');
  // Clearing a date.
  assert.deepEqual([editSessionDate(s, 2, null, MON_FRI)[2].date], [null]);
});

test('review fix 4: recalculating from a new start replaces earlier set dates', () => {
  let s = calcSessionDates(tenDays(), { start: '2026-12-28', classDays: MON_FRI });
  s = editSessionDate(s, 4, '2027-01-04', MON_FRI);
  const again = recalcSessionDates(s, { start: '2027-01-11', classDays: MON_FRI });
  const dates = again.map((x) => x.date);
  assert.deepEqual(dates, [...dates].sort());
  assert.equal(again[4].date, '2027-01-15');
  assert.ok(again.every((x) => x.dateSource === 'calculated'));
  // Dates from the syllabus are never replaced.
  const fixed = [{ label: 'Day 1', date: '2027-01-12', dateSource: 'syllabus' }, ...tenDays()];
  assert.equal(
    recalcSessionDates(fixed, { start: '2027-01-11', classDays: MON_FRI })[0].date,
    '2027-01-12',
  );
});

test('review fix 2: setting a date confirms it', () => {
  const s = [{ label: 'Week 3', date: '2026-09-15', dateSource: 'syllabus', yearAssumed: true }];
  assert.equal(editSessionDate(s, 0, '2026-09-15', MON_FRI)[0].yearAssumed, false);
});

test('isDateless and sessionKey', () => {
  assert.equal(isDateless([{ label: 'Day 1', date: null }]), true);
  assert.equal(isDateless([{ label: 'Day 1', date: '2026-12-22', dateSource: 'syllabus' }]), false);
  // Review fix 5/7: a date the student typed, or an old unverified one, doesn't make it dated.
  assert.equal(isDateless([{ label: 'Day 1', date: '2026-12-22', dateSource: 'user' }]), true);
  assert.equal(isDateless([{ label: 'Day 1', date: '2026-12-22' }]), true);
  assert.equal(isDateless([]), false);
  assert.equal(isDateless(undefined), false);
  assert.equal(sessionKey('  Day   4 '), 'day 4');
});

test('codex3 F6: out-of-order and duplicate session dates are reported', () => {
  const s = calcSessionDates(tenDays(), { start: '2026-12-28', classDays: MON_FRI });
  assert.deepEqual([...sessionOrderProblems(s)], []);
  const moved = editSessionDate(s, 7, '2027-01-04', MON_FRI); // Day 8 onto Day 6's date
  assert.deepEqual([...sessionOrderProblems(moved)], [7, 8]);
});
