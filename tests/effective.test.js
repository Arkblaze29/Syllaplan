import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveDates } from '../src/lib/effective.js';
import { calcSessionDates, isDateless } from '../src/lib/sessions.js';
import { byName, calculusOutline, demoOutline } from './fixtures.js';

const demo = await demoOutline();

test('own verified dates come first, with their source', () => {
  const eff = effectiveDates(demo);
  const quiz = byName(demo.assessments, 'Quiz #1');
  assert.deepEqual(eff.assessments.get(quiz.id), {
    date: '2026-12-28',
    source: 'syllabus',
    via: 'own',
  });
  const mid = byName(demo.assessments, 'Midterm Exam 1');
  assert.deepEqual(eff.assessments.get(mid.id), { date: null, reason: 'no-date' });
});

test("a user-set date is marked as the student's", () => {
  const o = structuredClone(demo);
  const quiz = byName(o.assessments, 'Quiz #1');
  Object.assign(quiz, { date: '2026-12-29', dateCheck: 'user' });
  assert.equal(effectiveDates(o).assessments.get(quiz.id).source, 'user');
});

test('old saved outlines (no session fields) still work', () => {
  const o = structuredClone(demo);
  for (const s of o.sessions) delete s.dateSource;
  for (const x of [...o.topics, ...o.assessments]) delete x.session;
  const eff = effectiveDates(o);
  assert.equal(eff.topics.get(o.topics[0].id).date, '2026-12-22');
});

test('dateless syllabus: dates come from calculated sessions, Day 1 is not Day 10', () => {
  const o = calculusOutline();
  assert.deepEqual(effectiveDates(o).assessments.get('mid'), { date: null, reason: 'no-date' });
  o.sessions = calcSessionDates(o.sessions, { start: '2026-12-28', classDays: [1, 2, 3, 4, 5] });
  const eff = effectiveDates(o);
  assert.deepEqual(eff.assessments.get('mid'), {
    date: '2027-01-04',
    source: 'calculated',
    via: 'session',
  });
  assert.equal(eff.topics.get('t1').date, '2026-12-28');
  assert.equal(eff.assessments.get('fin').date, '2027-01-08');
});

test('a session date from the syllabus counts as syllabus via session', () => {
  const o = calculusOutline();
  o.sessions[0] = { label: 'Day 1', date: '2026-12-28', dateSource: 'syllabus' };
  assert.deepEqual(effectiveDates(o).topics.get('t1'), {
    date: '2026-12-28',
    source: 'syllabus',
    via: 'session',
  });
});

test('review fix 2: a session whose year is unconfirmed dates nothing', () => {
  const o = calculusOutline();
  o.sessions[5] = { label: 'Day 6', date: '2027-01-04', dateSource: 'syllabus', yearAssumed: true };
  assert.deepEqual(effectiveDates(o).assessments.get('mid'), {
    date: null,
    reason: 'year-unconfirmed',
  });
});

test('review fix 7: a session date with no dateSource (old saved state) is not trusted', () => {
  const o = calculusOutline();
  o.sessions[0] = { label: 'Day 1', date: '2026-12-01' };
  assert.deepEqual(effectiveDates(o).topics.get('t1'), { date: null, reason: 'no-date' });
});

test('a year the syllabus never stated is not scheduled until confirmed', () => {
  const o = calculusOutline();
  Object.assign(o.topics[0], {
    taughtOn: '2026-09-15',
    taughtOnCheck: 'verified',
    yearAssumed: true,
  });
  assert.deepEqual(effectiveDates(o).topics.get('t1'), { date: null, reason: 'year-unconfirmed' });
  o.topics[0].yearAssumed = false;
  assert.equal(effectiveDates(o).topics.get('t1').date, '2026-09-15');
});

test('codex3 F3: a year the student confirmed is labelled as theirs, not the syllabus', () => {
  const o = calculusOutline();
  o.sessions[5] = {
    label: 'Day 6',
    date: '2027-01-04',
    dateSource: 'syllabus',
    yearConfirmed: true,
  };
  assert.equal(effectiveDates(o).assessments.get('mid').source, 'user');
  o.topics[0] = {
    ...o.topics[0],
    taughtOn: '2026-12-28',
    taughtOnCheck: 'verified',
    yearConfirmed: true,
  };
  assert.equal(effectiveDates(o).topics.get('t1').source, 'user');
  // Confirming doesn't make the syllabus count as dateless.
  assert.equal(isDateless(o.sessions), false);
});
