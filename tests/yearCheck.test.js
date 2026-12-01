// Judge review: a yearless date's year must be pinned down by the syllabus, or the student
// confirms it. Unrelated full dates and conflicting printed years must not settle it.
// Offline: simulated model output only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyOutline } from '../server/lib/extract.js';
import { verifyDate, dateContext } from '../server/lib/dates.js';
import { effectiveDates } from '../src/lib/effective.js';
import { buildPlan } from '../src/lib/plan.js';

const quiz = (date, evidence) => ({ name: 'Quiz #1', kind: 'quiz', date, evidence });
const model = (assessments) => ({
  course: { title: 'Test course' },
  sessions: [],
  topics: [],
  grading: [],
  notes: [],
  assessments,
});
const check = (source, iso, quote = 'Quiz #1: September 15.') =>
  verifyDate({ quote, iso, identifiers: ['Quiz #1'], ctx: dateContext(source) });

/** Verify → effective date → plan, for one quiz. */
function pipeline(source, date, evidence) {
  const outline = verifyOutline(model([quiz(date, evidence)]), source);
  const a = outline.assessments[0];
  const eff = effectiveDates(outline).assessments.get(a.id);
  const plan = buildPlan({ outline, from: '2026-08-01' });
  const scheduled = plan.days.some((d) =>
    d.items.some((i) => i.kind === 'assessment' && i.assessmentId === a.id),
  );
  const needsInput = plan.needsInput.some((n) => n.kind === 'assessment' && n.id === a.id);
  return { a, eff, scheduled, needsInput };
}

const TEXTBOOK =
  'Textbook published January 1, 2024. Course: September 1, 2026 to December 20, 2026. Quiz #1: September 15.';
const TWO_YEAR = 'Course: September 1, 2026 to December 20, 2027. Quiz #1: September 15.';

test('an unrelated full date (textbook 2024) does not establish the year', () => {
  const v = check(TEXTBOOK, '2024-09-15');
  assert.equal(v.ok, true);
  assert.equal(v.yearAssumed, true);
  // Even the course's own year is not certain while 2024–2026 all remain possible.
  assert.equal(check(TEXTBOOK, '2026-09-15').yearAssumed, true);

  const { a, eff, scheduled, needsInput } = pipeline(
    TEXTBOOK,
    '2024-09-15',
    'Quiz #1: September 15.',
  );
  assert.equal(a.yearAssumed, true);
  assert.deepEqual(eff, { date: null, reason: 'year-unconfirmed' });
  assert.equal(scheduled, false);
  assert.equal(needsInput, true);
});

test('a course span covering two Septembers leaves the year to the student', () => {
  for (const iso of ['2026-09-15', '2027-09-15']) {
    const v = check(TWO_YEAR, iso);
    assert.equal(v.ok, true, iso);
    assert.equal(v.yearAssumed, true, iso);
    const { eff, scheduled } = pipeline(TWO_YEAR, iso, 'Quiz #1: September 15.');
    assert.equal(eff.reason, 'year-unconfirmed', iso);
    assert.equal(scheduled, false, iso);
  }
});

test('confirming the year makes it the student’s date, and then it is planned', () => {
  const { a } = pipeline(TWO_YEAR, '2026-09-15', 'Quiz #1: September 15.');
  const outline = {
    course: {},
    sessions: [],
    topics: [],
    assessments: [{ ...a, yearAssumed: false, yearConfirmed: true }],
  };
  assert.deepEqual(effectiveDates(outline).assessments.get(a.id), {
    date: '2026-09-15',
    source: 'user',
    via: 'own',
  });
});

test('a single-year course still settles the year by itself', () => {
  const src = 'Course: September 1, 2026 to December 20, 2026. Quiz #1: September 15.';
  const v = check(src, '2026-09-15');
  assert.deepEqual(v, { ok: true });
  assert.equal(check(src, '2025-09-15').ok, false);
  const { eff, scheduled } = pipeline(src, '2026-09-15', 'Quiz #1: September 15.');
  assert.equal(eff.source, 'syllabus');
  assert.equal(scheduled, true);
});

test('a December–January course still settles the year of a January date', () => {
  const src =
    'Classes: December 22, 2026 to January 9, 2027. Final Exam on Jan 8. Quiz #1: Dec 28.';
  const v = (iso, quote, id) =>
    verifyDate({ quote, iso, identifiers: [id], ctx: dateContext(src) });
  assert.deepEqual(v('2027-01-08', 'Final Exam on Jan 8.', 'Final Exam'), { ok: true });
  assert.deepEqual(v('2026-12-28', 'Quiz #1: Dec 28.', 'Quiz #1'), { ok: true });
  assert.equal(v('2026-01-08', 'Final Exam on Jan 8.', 'Final Exam').ok, false);
});

test('conflicting printed years for one item: rejected, in either order, never planned', () => {
  for (const src of [
    'Quiz #1: September 15, 2026. Quiz #1: September 15, 2027.',
    'Quiz #1: September 15, 2027. Quiz #1: September 15, 2026.',
  ]) {
    for (const iso of ['2026-09-15', '2027-09-15']) {
      const v = check(src, iso, src);
      assert.equal(v.ok, false, `${src} → ${iso}`);
      assert.match(v.reason, /2026 and 2027/);
    }
    const { a, eff, scheduled } = pipeline(src, '2026-09-15', src);
    assert.equal(a.dateCheck, 'unverified');
    assert.equal(a.date, null);
    assert.equal(eff.date, null);
    assert.equal(scheduled, false);
  }
});

test('repeated mentions agreeing on the year still pass', () => {
  const src = 'Quiz #1: September 15, 2026. Quiz #1: September 15, 2026.';
  assert.deepEqual(check(src, '2026-09-15', src), { ok: true });
  assert.equal(check(src, '2027-09-15', src).ok, false);
  // One mention with the year, one without: the stated year settles it.
  const mixed = 'Quiz #1: September 15, 2026. Reminder: Quiz #1 on September 15.';
  assert.deepEqual(check(mixed, '2026-09-15', mixed), { ok: true });
  const { scheduled } = pipeline(src, '2026-09-15', src);
  assert.equal(scheduled, true);
});
