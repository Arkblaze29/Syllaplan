// Judge review: a yearless date's year must be pinned down by the syllabus's own course dates,
// or the student confirms it. Unrelated full dates and conflicting printed years must not
// settle it. Offline: simulated model output only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readPdf } from '../server/lib/pdf.js';
import { verifyOutline } from '../server/lib/extract.js';
import { verifyDate, dateContext } from '../server/lib/dates.js';
import { effectiveDates } from '../src/lib/effective.js';
import { buildPlan } from '../src/lib/plan.js';

/** Before every date tested here, so a wrongly accepted date would really be planned. */
const EARLY = '2024-01-01';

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

/** What the planner does with one assessment. */
function planned(outline, id, from = EARLY) {
  const plan = buildPlan({ outline, from });
  const item = plan.days
    .flatMap((d) => d.items.map((i) => ({ ...i, date: d.date })))
    .find((i) => i.kind === 'assessment' && i.assessmentId === id);
  const needs = plan.needsInput.find((n) => n.kind === 'assessment' && n.id === id) ?? null;
  return { item: item ?? null, scheduled: Boolean(item), needs };
}

/** Verify → effective date → plan, for one quiz. */
function pipeline(source, date, evidence = 'Quiz #1: September 15.', from = EARLY) {
  const outline = verifyOutline(model([quiz(date, evidence)]), source);
  const a = outline.assessments[0];
  const eff = effectiveDates(outline).assessments.get(a.id);
  return { outline, a, eff, ...planned(outline, a.id, from) };
}

/** The date is kept out of the plan: never "found in syllabus", never scheduled. */
function assertHeldBack(r, label) {
  assert.ok(
    r.a.dateCheck !== 'verified' || r.a.yearAssumed === true,
    `${label}: verified outright`,
  );
  assert.equal(r.eff.date, null, label);
  assert.notEqual(r.eff.source, 'syllabus', label);
  assert.equal(r.scheduled, false, label);
  assert.ok(r.needs, `${label}: listed under Needs your input`);
}

// ---------------------------------------------------------------- unrelated full dates

test('a: "Fall 2026" + a 2024 textbook date does not settle September 15 as 2024', () => {
  const src = 'Fall 2026. Textbook published September 1, 2024. Quiz #1: September 15.';
  const v = check(src, '2024-09-15');
  assert.ok(!v.ok || v.yearAssumed, JSON.stringify(v));
  assertHeldBack(pipeline(src, '2024-09-15'), 'a 2024');
  // The term's own year is still the student's to confirm: the textbook date settles nothing.
  const r = pipeline(src, '2026-09-15');
  assert.equal(r.a.yearAssumed, true);
  assert.equal(r.needs.reason, 'year-unconfirmed');
  assertHeldBack(r, 'a 2026');
});

test('b: no printed term, only a textbook date: January 15 is not schedulable', () => {
  const src = 'Textbook published January 1, 2024. Quiz #1: January 15.';
  const r = pipeline(src, '2024-01-15', 'Quiz #1: January 15.');
  assert.equal(r.a.yearAssumed, true);
  assert.equal(r.needs.reason, 'year-unconfirmed');
  assertHeldBack(r, 'b');
});

test('c: an unrelated full date in the term’s own year does not settle it either', () => {
  const src = 'Fall 2026. Syllabus updated August 20, 2026. Quiz #1: September 15.';
  const r = pipeline(src, '2026-09-15');
  assert.equal(r.a.yearAssumed, true);
  assertHeldBack(r, 'c');
});

test('only a printed course range counts as the course’s dates', () => {
  assert.equal(dateContext('Textbook published September 1, 2024.').span, null);
  const both = dateContext(
    'Textbook published January 1, 2024. Course: September 1, 2026 to December 20, 2026.',
  );
  assert.deepEqual(
    [both.span.min, both.span.max].map((d) => d.toISOString().slice(0, 10)),
    ['2026-09-01', '2026-12-20'],
  );
});

test('a course range beside a textbook date: the range decides, the textbook is ignored', () => {
  const src =
    'Textbook published January 1, 2024. Course: September 1, 2026 to December 20, 2026. Quiz #1: September 15.';
  assert.equal(check(src, '2024-09-15').ok, false); // outside the course's dates
  assertHeldBack(pipeline(src, '2024-09-15'), 'textbook 2024');
  const r = pipeline(src, '2026-09-15');
  assert.equal(r.eff.source, 'syllabus');
  assert.equal(r.item.date, '2026-09-15');
});

test('a course range covering two Septembers leaves the year to the student', () => {
  const src = 'Course: September 1, 2026 to December 20, 2027. Quiz #1: September 15.';
  for (const iso of ['2026-09-15', '2027-09-15']) {
    const v = check(src, iso);
    assert.equal(v.ok, true, iso);
    assert.equal(v.yearAssumed, true, iso);
    assertHeldBack(pipeline(src, iso), iso);
  }
});

// ---------------------------------------------------------------- unrelated date ranges

/** The student confirms the held-back year: then it is planned as their date. */
function assertConfirmable(r, iso, from = EARLY) {
  const outline = {
    ...r.outline,
    assessments: [{ ...r.a, date: iso, yearAssumed: false, yearConfirmed: true }],
  };
  assert.deepEqual(effectiveDates(outline).assessments.get(r.a.id), {
    date: iso,
    source: 'user',
    via: 'own',
  });
  const after = planned(outline, r.a.id, from);
  assert.equal(after.item.date, iso);
  assert.deepEqual(after.item.anchor, { date: iso, source: 'user' });
  assert.equal(after.needs, null);
}

const reading = (y) =>
  `Fall 2026. Reading exercise: historical data collected September 1, ${y} to December 20, ${y}. Quiz #1: September 15.`;

test('1: an unrelated range outside the term year does not settle the year', () => {
  const src = reading(2024);
  assert.equal(dateContext(src).span, null);
  const v = check(src, '2024-09-15');
  assert.ok(!v.ok || v.yearAssumed, JSON.stringify(v));
  assertHeldBack(pipeline(src, '2024-09-15'), 'reading 2024');
});

test('2: an unrelated range inside the term year does not settle it either', () => {
  // Not tied to one wording: any range without a course-schedule label.
  for (const src of [
    reading(2026),
    'Fall 2026. Project: survey responses gathered from September 1, 2026 to December 20, 2026. Quiz #1: September 15.',
    'Fall 2026. Dataset: September 1, 2026 – December 20, 2026. Quiz #1: September 15.',
  ]) {
    assert.equal(dateContext(src).span, null, src);
    assert.equal(check(src, '2026-09-15').yearAssumed, true, src);
    const r = pipeline(src, '2026-09-15');
    assert.equal(r.a.yearAssumed, true, src);
    assert.equal(r.needs.reason, 'year-unconfirmed', src);
    assertHeldBack(r, src);
    assertConfirmable(r, '2026-09-15');
  }
});

test('3: an unrelated range beside a course range neither widens nor replaces it', () => {
  for (const y of [2024, 2027]) {
    const src = `Course: September 1, 2026 to December 20, 2026. Reading exercise: data collected September 1, ${y} to December 20, ${y}. Quiz #1: September 15.`;
    const { span } = dateContext(src);
    assert.deepEqual(
      [span.min, span.max].map((d) => d.toISOString().slice(0, 10)),
      ['2026-09-01', '2026-12-20'],
      String(y),
    );
    assert.equal(check(src, `${y}-09-15`).ok, false, String(y));
    assertHeldBack(pipeline(src, `${y}-09-15`), `unrelated ${y}`);
    const r = pipeline(src, '2026-09-15');
    assert.deepEqual(r.item.anchor, { date: '2026-09-15', source: 'syllabus' });
    assert.equal(r.needs, null);
  }
});

test('4: course, class, term and week ranges still count as the schedule', () => {
  for (const range of [
    'Course: September 1, 2026 to December 20, 2026.',
    'Course dates: September 1, 2026 – December 20, 2026.',
    'Classes run from September 1, 2026 to December 20, 2026.',
    'Semester: September 1, 2026 through December 20, 2026.',
    'Lectures (September 1, 2026 – December 20, 2026).',
    'Week 3 September 14, 2026 ~ September 18, 2026 Day 9 (Tue, Sep 15)',
  ]) {
    const src = `${range} Quiz #1: September 15.`;
    assert.ok(dateContext(src).span, range);
    assert.deepEqual(check(src, '2026-09-15'), { ok: true }, range);
    const r = pipeline(src, '2026-09-15');
    assert.deepEqual(r.item.anchor, { date: '2026-09-15', source: 'syllabus' }, range);
  }
});

// ---------------------------------------------------------------- qualified headings

test('5–6: a previous or archived course’s range does not settle the year', () => {
  for (const heading of ['Previous semester:', 'Archived course:', 'Last term’s classes:']) {
    const src = `Fall 2026. ${heading} September 1, 2024 to December 20, 2024. Quiz #1: September 15.`;
    assert.equal(dateContext(src).span, null, heading);
    const v = check(src, '2024-09-15');
    assert.ok(!v.ok || v.yearAssumed, `${heading} ${JSON.stringify(v)}`);
    assertHeldBack(pipeline(src, '2024-09-15'), heading);
  }
});

test('7: a schedule word at the end of another heading does not make it the course’s', () => {
  for (const src of [
    'Fall 2026. Dataset collection schedule, Week 1: September 1, 2026 to September 20, 2026. Quiz #1: September 15.',
    // The same heading on the line above the range.
    'Fall 2026.\nDataset collection schedule, Week 1:\nSeptember 1, 2026 to September 20, 2026\nQuiz #1: September 15.',
  ]) {
    assert.equal(dateContext(src).span, null, src);
    const r = pipeline(src, '2026-09-15');
    assert.equal(r.a.yearAssumed, true, src);
    assert.equal(r.needs.reason, 'year-unconfirmed', src);
    assertHeldBack(r, src);
    assertConfirmable(r, '2026-09-15');
  }
});

test('8: a qualified unrelated heading beside the course range neither widens nor replaces it', () => {
  for (const [heading, y] of [
    ['Previous semester:', 2024],
    ['Dataset collection schedule, Week 1:', 2027],
  ]) {
    const src = `Course: September 1, 2026 to December 20, 2026.\n${heading} September 1, ${y} to December 20, ${y}. Quiz #1: September 15.`;
    const { span } = dateContext(src);
    assert.deepEqual(
      [span.min, span.max].map((d) => d.toISOString().slice(0, 10)),
      ['2026-09-01', '2026-12-20'],
      heading,
    );
    assertHeldBack(pipeline(src, `${y}-09-15`), `${heading} ${y}`);
    const r = pipeline(src, '2026-09-15');
    assert.deepEqual(r.item.anchor, { date: '2026-09-15', source: 'syllabus' }, heading);
  }
});

test('9: course headings on their own line, as PDFs lay them out, still count', () => {
  for (const src of [
    'Course dates:\nSeptember 1, 2026 – December 20, 2026\nQuiz #1: September 15.',
    'COURSE: September 1, 2026 to December 20, 2026\nQuiz #1: September 15.',
  ]) {
    assert.ok(dateContext(src).span, src);
    const r = pipeline(src, '2026-09-15');
    assert.deepEqual(r.item.anchor, { date: '2026-09-15', source: 'syllabus' }, src);
  }
});

// ---------------------------------------------------------------- headings wrapped over lines

test('10: an unrelated heading wrapped before "Week 1:" does not settle the year', () => {
  for (const src of [
    'Fall 2026.\nDataset collection schedule,\nWeek 1: September 1, 2026 to September 20, 2026.\nQuiz #1: September 15.',
    'Fall 2026.\nDataset collection schedule,\nWeek 1:\nSeptember 1, 2026 to September 20, 2026\nQuiz #1: September 15.',
    // No comma, title case: still unclear whose week this is.
    'Fall 2026.\nSurvey Fieldwork\nWeek 1: September 1, 2026 to September 20, 2026.\nQuiz #1: September 15.',
  ]) {
    assert.equal(dateContext(src).span, null, src);
    const r = pipeline(src, '2026-09-15');
    assert.equal(r.a.yearAssumed, true, src);
    assert.equal(r.needs.reason, 'year-unconfirmed', src);
    assertHeldBack(r, src);
    assertConfirmable(r, '2026-09-15');
  }
});

test('11–12: a historical or archived heading wrapped mid-phrase does not settle the year', () => {
  for (const head of [
    'Previous\nsemester:',
    'Previous\nSemester:',
    'Archived\ncourse:',
    'Archived\nCourse dates:\n',
    'Last year’s\nclasses run from',
  ]) {
    const src = `Fall 2026.\n${head} September 1, 2024 to December 20, 2024.\nQuiz #1: September 15.`;
    assert.equal(dateContext(src).span, null, head);
    const v = check(src, '2024-09-15');
    assert.ok(!v.ok || v.yearAssumed, `${head} ${JSON.stringify(v)}`);
    assertHeldBack(pipeline(src, '2024-09-15'), head);
  }
});

test('13: a wrapped heading beside the course range neither widens nor replaces it', () => {
  for (const [head, y] of [
    ['Previous\nsemester:', 2024],
    ['Dataset collection schedule,\nWeek 1:', 2027],
  ]) {
    const src = `Course: September 1, 2026 to December 20, 2026.\n${head} September 1, ${y} to December 20, ${y}.\nQuiz #1: September 15.`;
    const { span } = dateContext(src);
    assert.deepEqual(
      [span.min, span.max].map((d) => d.toISOString().slice(0, 10)),
      ['2026-09-01', '2026-12-20'],
      head,
    );
    assertHeldBack(pipeline(src, `${y}-09-15`), `${head} ${y}`);
    const r = pipeline(src, '2026-09-15');
    assert.deepEqual(r.item.anchor, { date: '2026-09-15', source: 'syllabus' }, head);
  }
});

test('14: standalone course and week headings and wrapped ranges still count', () => {
  for (const src of [
    'Fall 2026.\nWeek 3\nSeptember 14, 2026 ~\nSeptember 18, 2026\nQuiz #1: September 15.',
    'Week 3: September 14, 2026 to September 18, 2026.\nQuiz #1: September 15.',
    'Fall 2026.\nCourse:\nSeptember 1, 2026 to\nDecember 20, 2026\nQuiz #1: September 15.',
    'Fall 2026. Course: September 1, 2026 to December 20, 2026.\nQuiz #1: September 15.',
  ]) {
    assert.ok(dateContext(src).span, src);
    const r = pipeline(src, '2026-09-15');
    assert.deepEqual(r.item.anchor, { date: '2026-09-15', source: 'syllabus' }, src);
  }
  // A lone week row under an unpunctuated line could be part of another heading: confirm.
  const lone =
    'Fall 2026\nREFERENCE\nWEEK 3\nSeptember 14, 2026 ~\nSeptember 18, 2026\nQuiz #1: September 15.';
  assert.equal(dateContext(lone).span, null);
  assertHeldBack(pipeline(lone, '2026-09-15'), 'lone week row');
});

// ---------------------------------------------------------------- numbered rows of other tables

const rows = (title, label, y, [a, b, c, d]) =>
  `Fall 2026.\n${title}\n${label} 1:\nSeptember ${a}, ${y} to September ${b}, ${y}\n${title}\n${label} 2:\nSeptember ${c}, ${y} to September ${d}, ${y}\nQuiz #1: September 15.`;

test('15: repeated "Week 1 / Week 2" rows of another table do not settle 2024', () => {
  const src = rows('Survey Fieldwork', 'Week', 2024, [1, 7, 8, 20]);
  assert.equal(dateContext(src).span, null);
  const v = check(src, '2024-09-15');
  assert.ok(!v.ok || v.yearAssumed, JSON.stringify(v));
  assertHeldBack(pipeline(src, '2024-09-15'), 'survey 2024');
});

test('16–17: other numbered tables in the term year need the student to confirm', () => {
  for (const src of [
    rows('Survey Fieldwork', 'Week', 2026, [1, 7, 8, 20]),
    rows('Lab Equipment Booking', 'Session', 2026, [1, 10, 11, 30]),
    rows('Club Activities', 'Module', 2026, [2, 9, 10, 25]),
  ]) {
    assert.equal(dateContext(src).span, null, src);
    const r = pipeline(src, '2026-09-15');
    assert.equal(r.a.yearAssumed, true, src);
    assert.equal(r.needs.reason, 'year-unconfirmed', src);
    assertHeldBack(r, src);
    assertConfirmable(r, '2026-09-15');
  }
});

test('18: another table’s rows beside the course range neither widen it nor borrow it', () => {
  const src = `Fall 2026.\nCourse: September 1, 2026 to December 20, 2026.\n${rows('Survey Fieldwork', 'Week', 2027, [1, 7, 8, 20]).replace('Fall 2026.\n', '')}`;
  const { span } = dateContext(src);
  assert.deepEqual(
    [span.min, span.max].map((d) => d.toISOString().slice(0, 10)),
    ['2026-09-01', '2026-12-20'],
  );
  assertHeldBack(pipeline(src, '2027-09-15'), 'survey 2027');
  const r = pipeline(src, '2026-09-15');
  assert.deepEqual(r.item.anchor, { date: '2026-09-15', source: 'syllabus' });
});

test('19: an item’s own printed weekday and the course’s one term settle its year', () => {
  for (const [src, iso, evidence] of [
    // A schedule table whose rows are not trusted: the item's own weekday settles it.
    [
      'Fall 2026\nWEEK 2\nSeptember 7, 2026 ~\nSeptember 11, 2026\nhworks.com\nWEEK 3\nSeptember 14, 2026 ~\nSeptember 18, 2026\nDay 9 (Tue, Sep 15): Quiz #1',
      '2026-09-15',
      'Day 9 (Tue, Sep 15): Quiz #1',
    ],
    // The demo's term format, across New Year.
    [
      'Course Syllabus 2026-2027 Winter\nDay 4 (Mon, Dec 28): Quiz #1',
      '2026-12-28',
      'Day 4 (Mon, Dec 28): Quiz #1',
    ],
    [
      'Winter 2026-2027. Day 13 (Fri, Jan 8): Quiz #1',
      '2027-01-08',
      'Day 13 (Fri, Jan 8): Quiz #1',
    ],
  ]) {
    const r = pipeline(src, iso, evidence);
    assert.equal(r.a.dateCheck, 'verified', src);
    assert.equal(r.a.yearAssumed, undefined, src);
    assert.deepEqual(r.item.anchor, { date: iso, source: 'syllabus' }, src);
  }
  // A term above an unrecognised heading line may be a wrapped clause (R001): confirm instead.
  const table =
    'Fall 2026\nMATERIAL & ASSIGNMENTS\nREFERENCE\nWEEK 2\nSeptember 7, 2026 ~\nSeptember 11, 2026\nhworks.com\nWEEK 3\nSeptember 14, 2026 ~\nSeptember 18, 2026\nDay 9 (Tue, Sep 15): Quiz #1';
  const held = pipeline(table, '2026-09-15', 'Day 9 (Tue, Sep 15): Quiz #1');
  assert.equal(held.a.yearAssumed, true);
  assertHeldBack(held, 'term above a heading');
  assertConfirmable(held, '2026-09-15');
  // A weekday that fits another year: rejected, as before.
  assert.equal(
    check('Fall 2026. Tue, Sep 15: Quiz #1', '2024-09-15', 'Tue, Sep 15: Quiz #1').ok,
    false,
  );
});

test('20: a weekday alone, or with two different terms, does not settle the year', () => {
  for (const src of [
    'Tue, Sep 15: Quiz #1',
    'Fall 2026. Previously offered Fall 2020. Tue, Sep 15: Quiz #1',
    'Textbook (2026 edition). Tue, Sep 15: Quiz #1',
  ]) {
    const r = pipeline(src, '2026-09-15', 'Tue, Sep 15: Quiz #1');
    assert.equal(r.a.yearAssumed, true, src);
    assertHeldBack(r, src);
    assertConfirmable(r, '2026-09-15');
  }
});

// ---------------------------------------------------------------- whose term it is

const TUE = 'Quiz #1: Tuesday, September 15.';

test('21–22: a previously offered or case-study term does not settle a weekday date', () => {
  for (const src of [
    `Course year: 2026.\nPreviously offered Fall 2020.\n${TUE}`,
    `Course year: 2026.\nCase study: Fall 2020 survey.\n${TUE}`,
  ]) {
    assert.equal(dateContext(src).termYears, null, src);
    const v = check(src, '2020-09-15', TUE);
    assert.ok(!v.ok || v.yearAssumed, `${src} ${JSON.stringify(v)}`);
    assertHeldBack(pipeline(src, '2020-09-15', TUE, '2019-01-01'), src);
  }
});

test('23: a lone historical or unrelated term is not the course’s just for being the only one', () => {
  for (const src of [
    `Archived from Spring 2020.\n${TUE}`,
    `Survey of Fall 2020 enrolments.\n${TUE}`,
    `Fall 2020 cohort results.\n${TUE}`,
  ]) {
    assert.equal(dateContext(src).termYears, null, src);
    const r = pipeline(src, '2020-09-15', TUE, '2019-01-01');
    assert.equal(r.a.yearAssumed, true, src);
    assertHeldBack(r, src);
    assertConfirmable(r, '2020-09-15', '2019-01-01');
  }
});

test('24: an unrelated term inside the course-year window does not settle it either', () => {
  // Monday, September 15 is 2025 alone among 2024–2026; 2025 is also within courseYears.
  const MON = 'Quiz #1: Monday, September 15.';
  const src = `Course year: 2026.\nCase study: Fall 2025 survey.\n${MON}`;
  assert.deepEqual(dateContext(src).courseYears, [2025, 2027]);
  const r = pipeline(src, '2025-09-15', MON, '2019-01-01');
  assert.equal(r.a.yearAssumed, true);
  assert.equal(r.needs.reason, 'year-unconfirmed');
  assertHeldBack(r, 'case study 2025');
  assertConfirmable(r, '2025-09-15');
});

test('25: a qualified term wrapped over lines is not the course’s', () => {
  for (const src of [
    `Course year: 2026.\nPreviously offered\nFall 2020.\n${TUE}`,
    `Course year: 2026.\nCase study data from\nFall 2020.\n${TUE}`,
    `Course year: 2026.\nArchived\nTerm: Fall 2020.\n${TUE}`,
  ]) {
    assert.equal(dateContext(src).termYears, null, src);
    assertHeldBack(pipeline(src, '2020-09-15', TUE, '2019-01-01'), src);
  }
});

test('26: the weekday never overrides the course years or the course range', () => {
  // The term reads as the course's, but other printed years say otherwise: no automatic year.
  for (const src of [
    `Term: Fall 2020.\nCourse: January 4, 2027 to May 1, 2027.\n${TUE}`,
    `Term: Fall 2020.\nCourse year: 2026.\n${TUE}`, // courseYears 2025–2027
  ]) {
    assert.equal(check(src, '2020-09-15', TUE).ok, false, src);
    assertHeldBack(pipeline(src, '2020-09-15', TUE, '2019-01-01'), src);
  }
});

test('27: the course’s own term with the item’s weekday still settles the year', () => {
  for (const [src, iso, evidence] of [
    [`Term: Fall 2026.\n${TUE}`, '2026-09-15', TUE],
    [`Fall 2026\n${TUE}`, '2026-09-15', TUE],
    [`MATH 201.\nFall 2026 semester\n${TUE}`, '2026-09-15', TUE],
    [
      'Course Syllabus\n2026-2027 WINTER ABROAD AT YONSEI\nDay 4 (Mon, Dec 28): Quiz #1',
      '2026-12-28',
      'Day 4 (Mon, Dec 28): Quiz #1',
    ],
  ]) {
    assert.ok(dateContext(src).termYears, src);
    const r = pipeline(src, iso, evidence, '2019-01-01');
    assert.equal(r.a.yearAssumed, undefined, src);
    assert.deepEqual(r.item.anchor, { date: iso, source: 'syllabus' }, src);
  }
  // An explicit year with the item needs no term at all.
  const r = pipeline(
    `Previously offered Fall 2020.\nQuiz #1: Tuesday, September 15, 2026.`,
    '2026-09-15',
    'Quiz #1: Tuesday, September 15, 2026.',
    '2019-01-01',
  );
  assert.deepEqual(r.item.anchor, { date: '2026-09-15', source: 'syllabus' });
});

// ------------------------------------------------- a qualifier wrapped after the term (R001)

const MON = 'Quiz #1: Monday, September 15.';

/** Held back before confirmation, and planned as the student's date after it. */
function assertWrapHeldBack(src) {
  assert.equal(dateContext(src).termYears, null, src);
  const r = pipeline(src, '2025-09-15', MON, '2019-01-01');
  assert.equal(r.a.yearAssumed, true, src);
  assert.equal(r.needs.reason, 'year-unconfirmed', src);
  assertHeldBack(r, src);
  assertConfirmable(r, '2025-09-15', '2019-01-01');
}

test('28–29: a trailing qualifier held the year back on one line, and still does wrapped', () => {
  for (const q of ['cohort results.', 'archived syllabus.']) {
    assertWrapHeldBack(`Course year: 2026.\nFall 2025 ${q}\n${MON}`);
    assertWrapHeldBack(`Course year: 2026.\nFall 2025\n${q}\n${MON}`);
  }
});

test('30: other trailing qualifiers, wrapped or not, do not make a term the course’s', () => {
  for (const q of ['enrolment report.', 'exchange programme (discontinued).', 'semester survey.']) {
    assertWrapHeldBack(`Course year: 2026.\nFall 2025 ${q}\n${MON}`);
    assertWrapHeldBack(`Course year: 2026.\nFall 2025\n${q}\n${MON}`);
  }
  // A labelled term continued on the next line is no different.
  assertWrapHeldBack(`Course year: 2026.\nTerm: Fall 2025\ncohort results.\n${MON}`);
});

test('31: a qualifier spread over several following lines does not either', () => {
  for (const tail of ['cohort\nresults.', 'archived\nsyllabus\n(not current).']) {
    assertWrapHeldBack(`Course year: 2026.\nFall 2025\n${tail}\n${MON}`);
  }
});

test('32: a term on its own line followed by a schedule row is still the course’s', () => {
  for (const [src, iso, evidence] of [
    [`Fall 2025\n${MON}`, '2025-09-15', MON],
    [`Course year: 2026.\nFall 2025\n${MON}`, '2025-09-15', MON],
    [`Linear Algebra.\nFall 2025\nWeek 1: Monday, September 8.\n${MON}`, '2025-09-15', MON],
    [`Term: Fall 2025\nWeek 1\n${MON}`, '2025-09-15', MON],
    [`Fall 2025 semester\nMon, Sep 15: Quiz #1`, '2025-09-15', 'Mon, Sep 15: Quiz #1'],
    [`Fall 2025.\ncohort results follow below.\n${MON}`, '2025-09-15', MON],
  ]) {
    assert.ok(dateContext(src).termYears, src);
    const r = pipeline(src, iso, evidence, '2019-01-01');
    assert.equal(r.a.yearAssumed, undefined, src);
    assert.deepEqual(r.item.anchor, { date: iso, source: 'syllabus' }, src);
  }
  // Deliberately conservative since round 3: a label followed by free text isn't a whole row,
  // so these real-looking layouts now ask the student to confirm the year.
  for (const src of [
    `Course year: 2026.\nFall 2025\nInstructor: Dr. Lee\n${MON}`,
    `Course year: 2026.\nTerm: Fall 2025\nWeek 1: Vectors.\n${MON}`,
  ]) {
    assertWrapHeldBack(src);
  }
});

test('33 (R001-A): a term under the syllabus title gets the same trailing checks', () => {
  for (const src of [
    `Course year: 2026.\nCourse Syllabus\nFall 2025\narchived syllabus.\n${MON}`,
    `Course year: 2026.\nCourse Syllabus\nFall 2025 archived syllabus.\n${MON}`,
    `Course year: 2026.\nCourse Syllabus Fall 2025 archived syllabus.\n${MON}`,
    `Course year: 2026.\nCourse Syllabus Fall 2025\ncohort results.\n${MON}`,
    // A repeated header whose next line is always the same qualifier is still one clause.
    `Course year: 2026.\nCourse Syllabus\nFall 2025\narchived syllabus.\nIntro.\nCourse Syllabus\nFall 2025\narchived syllabus.\n${MON}`,
  ]) {
    assertWrapHeldBack(src);
  }
});

test('34 (R001-B): a line that only starts with a date does not end an open term clause', () => {
  for (const q of [
    'September 15 enrolment snapshot.',
    'Mon, Sep 15 archive export.',
    'September 15: enrolment snapshot.',
  ]) {
    assertWrapHeldBack(`Course year: 2026.\nFall 2025 ${q}\n${MON}`);
    assertWrapHeldBack(`Course year: 2026.\nFall 2025\n${q}\n${MON}`);
  }
});

test('35: title terms followed by a schedule row still count', () => {
  const DEC = 'Day 4 (Mon, Dec 28): Quiz #1';
  for (const [src, iso, evidence] of [
    [`Course Syllabus\nFall 2025\n${MON}`, '2025-09-15', MON],
    [
      `Course Syllabus\nFall 2025 semester\nMon, Sep 15: Quiz #1`,
      '2025-09-15',
      'Mon, Sep 15: Quiz #1',
    ],
    [`Course Syllabus\n2026-2027 Winter Abroad at Yonsei\n${DEC}`, '2026-12-28', DEC],
  ]) {
    assert.ok(dateContext(src).termYears, src);
    const r = pipeline(src, iso, evidence, '2019-01-01');
    assert.equal(r.a.yearAssumed, undefined, src);
    assert.deepEqual(r.item.anchor, { date: iso, source: 'syllabus' }, src);
  }
  // Above a line that isn't a schedule row the title term needs confirming, however often the
  // title block repeats (the demo's own layout: round 3 removed the running-header exception).
  const once = `Course Syllabus\n2026-2027 Winter Abroad at Yonsei\n*Linear Algebra\n${DEC}`;
  const repeated = `Course Syllabus\n2026-2027 Winter Abroad at Yonsei\n*Linear Algebra\nIntro.\nCourse Syllabus\n2026-2027 Winter Abroad at Yonsei\n[Weekly Schedule]\n${DEC}`;
  for (const src of [once, repeated]) {
    assert.equal(dateContext(src).termYears, null, src);
    const r = pipeline(src, '2026-12-28', DEC, '2019-01-01');
    assert.equal(r.a.yearAssumed, true, src);
    assertHeldBack(r, src);
    assertConfirmable(r, '2026-12-28', '2019-01-01');
  }
});

test('36 (R001-A/B round 2): repetition or a recognised first word never ends an open clause', () => {
  // A repeated title block above different qualifiers is still an unclear clause.
  assertWrapHeldBack(
    `Course year: 2026.\nCourse Syllabus\nFall 2025\narchived syllabus.\nIntro.\nCourse Syllabus\nFall 2025\ncohort results.\n${MON}`,
  );
  // A date, label or item word at the start of the line doesn't make the rest course content.
  for (const q of [
    'September 15: class enrolment snapshot.',
    'Mon, Sep 15 - lab equipment inventory.',
    'Week 3: cohort survey results.',
    'Quiz #1: archived answer key.',
    'Instructor: emeritus cohort.',
  ]) {
    assertWrapHeldBack(`Course year: 2026.\nFall 2025 ${q}\n${MON}`);
    assertWrapHeldBack(`Course year: 2026.\nFall 2025\n${q}\n${MON}`);
  }
});

test('37 (R001-B round 3): free text in parentheses does not make a schedule row', () => {
  for (const q of [
    'Quiz #1 (archived answer key).',
    'September 15: class (enrolment snapshot).',
    'Lab (equipment inventory).',
    'Day 4 (cohort results): Quiz #1',
  ]) {
    assertWrapHeldBack(`Course year: 2026.\nFall 2025 ${q}\n${MON}`);
    assertWrapHeldBack(`Course year: 2026.\nFall 2025\n${q}\n${MON}`);
  }
  // A weekday or date in the parentheses is schedule syntax, and still ends the clause.
  for (const [row, iso, evidence] of [
    ['Day 4 (Mon, Dec 28): Quiz #1', '2026-12-28', 'Day 4 (Mon, Dec 28): Quiz #1'],
    ['Day 2 (Sep 9)', '2025-09-15', MON],
    ['Lab 1 (Tuesday)', '2025-09-15', MON],
  ]) {
    const src = `Fall 2025\n${row}\n${MON}`;
    assert.ok(dateContext(src).termYears, src);
    const r = pipeline(src, iso, evidence, '2019-01-01');
    assert.equal(r.a.yearAssumed, undefined, src);
    assert.deepEqual(r.item.anchor, { date: iso, source: 'syllabus' }, src);
  }
});

// ---------------------------------------------------------------- confirming the year

test('confirming the year makes it the student’s date, and then it is planned', () => {
  const src = 'Course: September 1, 2026 to December 20, 2027. Quiz #1: September 15.';
  const { outline, a } = pipeline(src, '2026-09-15');

  const before = planned(outline, a.id);
  assert.equal(before.scheduled, false);
  assert.equal(before.needs.reason, 'year-unconfirmed');

  const confirmed = {
    ...outline,
    assessments: [{ ...a, yearAssumed: false, yearConfirmed: true }],
  };
  assert.deepEqual(effectiveDates(confirmed).assessments.get(a.id), {
    date: '2026-09-15',
    source: 'user',
    via: 'own',
  });
  const after = planned(confirmed, a.id);
  assert.equal(after.item.date, '2026-09-15');
  assert.deepEqual(after.item.anchor, { date: '2026-09-15', source: 'user' });
  assert.equal(after.needs, null);
});

// ---------------------------------------------------------------- controls

test('d: a single-year course range still settles the year by itself', () => {
  const src = 'Course: September 1, 2026 to December 20, 2026. Quiz #1: September 15.';
  assert.deepEqual(check(src, '2026-09-15'), { ok: true });
  assert.equal(check(src, '2025-09-15').ok, false);
  const r = pipeline(src, '2026-09-15');
  assert.equal(r.eff.source, 'syllabus');
  assert.deepEqual(r.item.anchor, { date: '2026-09-15', source: 'syllabus' });
  assert.equal(r.needs, null);
});

test('d: a December–January course still settles the year of a January date', () => {
  const src =
    'Classes: December 22, 2026 to January 9, 2027. Final Exam on Jan 8. Quiz #1: Dec 28.';
  const v = (iso, quote, id) =>
    verifyDate({ quote, iso, identifiers: [id], ctx: dateContext(src) });
  assert.deepEqual(v('2027-01-08', 'Final Exam on Jan 8.', 'Final Exam'), { ok: true });
  assert.deepEqual(v('2026-12-28', 'Quiz #1: Dec 28.', 'Quiz #1'), { ok: true });
  assert.equal(v('2026-01-08', 'Final Exam on Jan 8.', 'Final Exam').ok, false);
  // The demo writes its weeks as "December 22, 2026 ~ December 24, 2026".
  const tilde = dateContext('Week 1 December 22, 2026 ~ December 24, 2026 Day 1 (Tue, Dec 22)');
  assert.equal(tilde.span.min.toISOString().slice(0, 10), '2026-12-22');
});

test('d: the demo syllabus still verifies every dated item, from its own evidence', async () => {
  const { text } = await readPdf(await readFile('demo/syllabus.pdf'));
  const ctx = dateContext(text);
  // WEEK 1 and 2 sit under unpunctuated table text, so they aren't trusted. WEEK 3 follows a
  // finished sentence, a clean heading, so its range is.
  assert.deepEqual(
    [ctx.span.min, ctx.span.max].map((d) => d.toISOString().slice(0, 10)),
    ['2027-01-04', '2027-01-08'],
  );
  // "Course Syllabus\n2026-2027 Winter Abroad at Yonsei" sits above lines that aren't schedule
  // rows, so it may be a wrapped clause: the term no longer settles years (R001 round 3).
  assert.equal(ctx.termYears, null);
  const { outline } = JSON.parse(await readFile('demo/extraction.json', 'utf8'));
  const items = [
    ...outline.sessions.map((s) => [s.date, s.evidence, [s.label]]),
    ...outline.topics.map((t) => [t.taughtOn, t.evidence, [t.title, t.reference]]),
    ...outline.assessments.map((a) => [a.date, a.evidence, [a.name]]),
  ].filter(([iso, quote]) => iso && quote);
  const tallyWith = (c) => {
    const tally = { verified: 0, yearAssumed: 0, rejected: 0 };
    for (const [iso, quote, ids] of items) {
      const v = verifyDate({ quote, iso, identifiers: ids.filter(Boolean), ctx: c });
      tally[!v.ok ? 'rejected' : v.yearAssumed ? 'yearAssumed' : 'verified']++;
    }
    return tally;
  };
  assert.deepEqual(tallyWith(ctx), { verified: 37, yearAssumed: 0, rejected: 0 });
  // The course range alone settles every year. Without it, nothing else does: all 37 would
  // need confirming (before round 3 the term settled the 34 with a printed weekday).
  assert.deepEqual(tallyWith({ ...ctx, span: null }), {
    verified: 0,
    yearAssumed: 37,
    rejected: 0,
  });
});

test('d: a year printed with the item itself is verified, even beside a textbook date', () => {
  const src = 'Textbook published January 1, 2024. Quiz #1: September 15, 2026.';
  const r = pipeline(src, '2026-09-15', 'Quiz #1: September 15, 2026.');
  assert.equal(r.a.dateCheck, 'verified');
  assert.equal(r.a.yearAssumed, undefined);
  assert.deepEqual(r.item.anchor, { date: '2026-09-15', source: 'syllabus' });
});

test('d: conflicting printed years for one item: rejected, in either order, never planned', () => {
  for (const src of [
    'Quiz #1: September 15, 2026. Quiz #1: September 15, 2027.',
    'Quiz #1: September 15, 2027. Quiz #1: September 15, 2026.',
  ]) {
    for (const iso of ['2026-09-15', '2027-09-15']) {
      const v = check(src, iso, src);
      assert.equal(v.ok, false, `${src} → ${iso}`);
      assert.match(v.reason, /2026 and 2027/);
    }
    const r = pipeline(src, '2026-09-15', src);
    assert.equal(r.a.dateCheck, 'unverified');
    assert.equal(r.a.date, null);
    assertHeldBack(r, src);
  }
});

test('d: repeated mentions agreeing on the year still pass', () => {
  const src = 'Quiz #1: September 15, 2026. Quiz #1: September 15, 2026.';
  assert.deepEqual(check(src, '2026-09-15', src), { ok: true });
  assert.equal(check(src, '2027-09-15', src).ok, false);
  // One mention with the year, one without: the stated year settles it.
  const mixed = 'Quiz #1: September 15, 2026. Reminder: Quiz #1 on September 15.';
  assert.deepEqual(check(mixed, '2026-09-15', mixed), { ok: true });
  assert.equal(pipeline(src, '2026-09-15', src).item.date, '2026-09-15');
});
