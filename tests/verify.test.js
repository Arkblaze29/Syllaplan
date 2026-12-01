import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readPdf } from '../server/lib/pdf.js';
import {
  verifyOutline,
  quoteInSource,
  normalize,
  matchSessionLabel,
} from '../server/lib/extract.js';
import { verifyDate, dateContext } from '../server/lib/dates.js';
import { assertPdf, assessTextQuality } from '../server/lib/pdf.js';
import { verifyIssues } from '../server/lib/consistency.js';

const { text } = await readPdf(await readFile('demo/syllabus.pdf'));

const fakeModelOutput = (assessments) => ({
  course: { title: 'Linear Algebra' },
  sessions: [],
  topics: [],
  grading: [
    { component: 'Midterm', weight: 30 },
    { component: 'Final', weight: 30 },
    { component: 'Quiz', weight: 20 },
    { component: 'Attendance', weight: 10 },
    { component: 'Others', weight: 10 },
  ],
  notes: [],
  assessments,
});

test('keeps dates the syllabus actually states', () => {
  const out = verifyOutline(
    fakeModelOutput([
      {
        name: 'Quiz #1',
        kind: 'quiz',
        date: '2026-12-28',
        evidence: 'Day 4 (Mon, Dec 28): Quiz #1.',
      },
      { name: 'Final Exam', kind: 'final', date: '2027-01-08', evidence: 'Final Exam on Jan 8' },
      {
        name: 'MATLAB Onramp proof',
        kind: 'assignment',
        date: '2026-12-28',
        evidence: 'MATLAB Onramp completion proof (PDF upload), due Dec 28.',
      },
    ]),
    text,
  );
  for (const a of out.assessments) assert.equal(a.dateCheck, 'verified', a.name);
  assert.equal(out.checks.gradingTotal, 100);
});

test('strips an invented midterm date and keeps it as a suggestion only', () => {
  const out = verifyOutline(
    fakeModelOutput([
      {
        name: 'Midterm Exam 1',
        kind: 'midterm',
        date: '2026-12-24',
        evidence: 'Midterm Exam 1 (LearnUs quiz) (Sections 1-2, MATLAB Chapters 1–2)',
      },
    ]),
    text,
  );
  const [m] = out.assessments;
  assert.equal(m.evidenceFound, true);
  assert.equal(m.date, null);
  assert.equal(m.suggestedDate, '2026-12-24');
  assert.equal(m.dateCheck, 'unverified');
});

test('rejects a fabricated quote', () => {
  const out = verifyOutline(
    fakeModelOutput([
      { name: 'Midterm', kind: 'midterm', date: '2026-12-30', evidence: 'Midterm Exam on Dec 30' },
    ]),
    text,
  );
  assert.equal(out.assessments[0].evidenceFound, false);
  assert.equal(out.assessments[0].date, null);
});

// Run one assessment through the real verification against the demo PDF text.
const check = (name, date, evidence) =>
  verifyOutline(fakeModelOutput([{ name, kind: 'other', date, evidence }]), text).assessments[0];

test('review finding 2: a real quote cannot vouch for a different item', () => {
  // Quiz #1's real quote offered as evidence for Midterm Exam 1.
  assert.equal(check('Midterm Exam 1', '2026-12-28', 'Day 4 (Mon, Dec 28): Quiz #1.').date, null);
  // Same quote, wrong quiz number.
  assert.equal(check('Quiz #2', '2026-12-28', 'Day 4 (Mon, Dec 28): Quiz #1.').date, null);
  // Ellipsis stitching Onramp's due date onto Midterm Exam 1.
  const stitched = check(
    'Midterm Exam 1',
    '2026-12-28',
    'due Dec 28. … Midterm Exam 1 (LearnUs quiz)',
  );
  assert.equal(stitched.date, null);
  assert.equal(stitched.evidenceFound, false);
  // Ellipsis with an invented short fragment.
  assert.equal(check('Midterm Exam 1', '2026-12-28', 'Midterm Exam 1 … Dec 28 … xyz').date, null);
  // "Midterm review" on Dec 30 must not date Midterm Exam 2 ("4.2" is not the number 2).
  assert.equal(
    check(
      'Midterm Exam 2',
      '2026-12-30',
      'Day 6 (Wed, Dec 30): Chapter 4. Determinants (4.1, 4.2, 4.4). Midterm review.',
    ).date,
    null,
  );
});

test('review finding 3: the year is checked', () => {
  const onramp = 'MATLAB Onramp completion proof (PDF upload), due Dec 28.';
  assert.equal(check('MATLAB Onramp completion proof', '2026-12-28', onramp).dateCheck, 'verified');
  // No year in the quote: must fall within the syllabus's own dated span (Dec 22 2026 – Jan 8 2027).
  const far = check('MATLAB Onramp completion proof', '2036-12-28', onramp);
  assert.equal(far.date, null);
  assert.match(far.dateCheckReason, /outside the course dates/);
  assert.equal(check('Final Exam', '2032-01-08', 'Final Exam on Jan 8').date, null);
  assert.equal(check('Final Exam', '2027-01-08', 'Final Exam on Jan 8').dateCheck, 'verified');
});

test('explicit years and weekdays must match', () => {
  const src = 'Course runs Aug 31, 2026 to Dec 11, 2026. Project due December 4, 2026.';
  const ctx = dateContext(src);
  const v = (iso, quote = 'Project due December 4, 2026') =>
    verifyDate({ quote, iso, identifiers: ['Project'], ctx });
  assert.equal(v('2026-12-04').ok, true);
  assert.equal(v('2027-12-04').ok, false); // explicit year disagrees
  // Jan 4 is a Monday in 2027 but a Sunday in 2026 (both within a wide span).
  const q = 'Day 9 (Mon, Jan 4): Quiz #2';
  const wide = { min: new Date(Date.UTC(2025, 11, 1)), max: new Date(Date.UTC(2027, 1, 1)) };
  assert.equal(
    verifyDate({ quote: q, iso: '2027-01-04', identifiers: ['Quiz #2'], ctx: { span: wide } }).ok,
    true,
  );
  assert.equal(
    verifyDate({ quote: q, iso: '2026-01-04', identifiers: ['Quiz #2'], ctx: { span: wide } }).ok,
    false,
  );
});

test('date formats and nearest-date pairing', () => {
  const v = (quote, iso, id = 'Essay') => verifyDate({ quote, iso, identifiers: [id], ctx: {} }).ok;
  assert.equal(v('Essay due December 3rd', '2026-12-03'), true);
  assert.equal(v('Essay due 3 Dec', '2026-12-03'), true);
  // 12/3 alone could be 12 Mar or 3 Dec: not read either way (see numeric tests).
  assert.equal(v('Essay due 12/3', '2026-12-03'), false);
  assert.equal(v('Essay due Dec 30', '2026-12-03'), false);
  // Two dated items in one passage: each gets the date next to it.
  const both = 'Quiz 1 on Oct 2. Essay due Oct 9.';
  assert.equal(v(both, '2026-10-09'), true);
  assert.equal(v(both, '2026-10-02'), false);
  assert.equal(v(both, '2026-10-02', 'Quiz 1'), true);
  // An earlier date in a previous sentence is not a heading: it can't date the next item.
  assert.equal(v('Quiz 1 on Oct 2. Essay draft review.', '2026-10-02'), false);
  // A heading date governs items listed well after it (here ~95 chars later).
  const row =
    'Day 5 (Tue, Dec 29): 3.6 Matrices with Special Forms, 3.7 LU-Decomposition, 3.8 Partitioned Matrices. MATLAB Chapter 4: Matrix Models';
  assert.equal(v(row, '2026-12-29', 'MATLAB Chapter 4: Matrix Models'), true);
  assert.equal(v(row, '2026-12-30', 'MATLAB Chapter 4: Matrix Models'), false);
  // The real make-up day heading has a comma clause before the colon.
  const makeup =
    'Day 8 (Sat, Jan 2, make-up): Chapter 6. Linear Transformations (2): 6.3–6.5 (kernel and range). MATLAB Chapter 5: Applications to Computer Graphics and Signals.';
  assert.equal(v(makeup, '2027-01-02', 'Linear Transformations (2)'), true);
  assert.equal(
    v(makeup, '2027-01-02', 'MATLAB Chapter 5: Applications to Computer Graphics and Signals'),
    true,
  );
  // A later heading's topic is located by its full name, not the earlier "(1)" part.
  const twoDays =
    'Day 9 (Mon, Jan 4): Chapter 7. Dimension and Structure (1): 7.1–7.5. Day 10 (Tue, Jan 5): Chapter 7. Dimension and Structure (2): 7.7–7.10';
  assert.equal(v(twoDays, '2027-01-05', 'Dimension and Structure (2)'), true);
  assert.equal(v(twoDays, '2027-01-04', 'Dimension and Structure (2)'), false);
  // No year anywhere in the syllabus: accepted, flagged as an assumed year.
  assert.equal(
    verifyDate({
      quote: 'Essay due Oct 9',
      iso: '2026-10-09',
      identifiers: ['Essay'],
      ctx: {},
    }).yearAssumed,
    true,
  );
});

test('quote matching: whitespace/dash variants yes, ellipsis stitching no', () => {
  const src = normalize('MATLAB \tOnramp\ncompletion proof (Chapter 3 Practice 1–2) and more text');
  assert.ok(quoteInSource('MATLAB Onramp completion proof (Chapter 3 Practice 1-2)', src));
  assert.ok(!quoteInSource('MATLAB Onramp final project', src));
  assert.ok(!quoteInSource('MATLAB Onramp … and more text', src));
});

test('topic dates verify by title or by section numbers', () => {
  const out = verifyOutline(
    {
      ...fakeModelOutput([]),
      topics: [
        {
          title: 'Diagonalization (2)',
          reference: 'Sec. 8.6',
          taughtOn: '2027-01-07',
          evidence: 'Day 12 (Thu, Jan 7): Quiz #3 (Chapter 7). Chapter 8 (2): 8.6 Singular Value',
        },
        {
          title: 'Vectors',
          reference: 'Ch. 1 (1.1–1.3)',
          taughtOn: '2026-12-23', // wrong: taught Dec 22
          evidence: 'Day 1 (Tue, Dec 22): Course overview. Chapter 1. Vectors (1.1–1.3).',
        },
      ],
    },
    text,
  );
  assert.equal(out.topics[0].taughtOnCheck, 'verified');
  assert.equal(out.topics[1].taughtOn, null);
  assert.equal(out.topics[1].suggestedTaughtOn, '2026-12-23');
});

test('issues survive only when every quote is really in the syllabus', () => {
  const kept = verifyIssues(
    [
      {
        kind: 'contradiction',
        item: 'Final Exam',
        summary: 'MATLAB coverage differs.',
        quoteA: 'in-class open-book final exam using MATLAB (Chapters 6–8, MATLAB Chapters 1–6)',
        quoteB: 'Final Exam on Jan 8: Chapters 6–8 and MATLAB Chapters 5–6',
      },
      {
        // The real misquote Flash-Lite produced: the PDF says "MATLAB Chapters 1–4".
        kind: 'contradiction',
        item: 'Midterm',
        summary: 'One midterm vs two.',
        quoteA: 'an online midterm exam (Chapters 1–4, MATLAB Chapters 1–2)',
        quoteB: 'Midterm Exam 2 (LearnUs quiz)',
      },
      {
        kind: 'caveat',
        item: 'Quizzes',
        summary: 'Unannounced quizzes.',
        quoteA: 'Quizzes may be given without notice.',
      },
    ],
    text,
  );
  assert.deepEqual(
    kept.map((i) => i.item),
    ['Final Exam', 'Quizzes'],
  );
  assert.equal(kept[0].quotes.length, 2);
});

test('review finding 5: audit drops same-passage, off-item and stitched quotes', () => {
  const issue = (over) => ({
    kind: 'contradiction',
    item: 'Final Exam',
    summary: 'x',
    quoteA: 'final exam using MATLAB (Chapters 6–8, MATLAB Chapters 1–6)',
    quoteB: 'Final Exam on Jan 8: Chapters 6–8 and MATLAB Chapters 5–6',
    ...over,
  });
  const keep = (i) => verifyIssues([i], text).length === 1;
  assert.equal(keep(issue({})), true);
  // Same passage twice (or one inside the other) is not a contradiction.
  assert.equal(
    keep(issue({ quoteB: 'Final Exam on Jan 8', quoteA: 'Final Exam on Jan 8: Chapters 6–8' })),
    false,
  );
  // A quote that does not mention the item.
  assert.equal(keep(issue({ quoteB: 'Quizzes may be given without notice.' })), false);
  // Ellipsis stitching.
  assert.equal(keep(issue({ quoteB: 'Final Exam on Jan 8 … MATLAB Chapters 1–6' })), false);
  // Singular/plural: "Quizzes" is mentioned by "Quiz #1" (and vice versa). Whether the
  // summary reads these real quotes correctly can't be checked, hence the UI's
  // "Possible inconsistency" wording.
  const quizIssue = (item) => ({
    kind: 'contradiction',
    item,
    summary: 'x',
    quoteA: 'Quizzes may be given without notice.',
    quoteB: 'Day 4 (Mon, Dec 28): Quiz #1.',
  });
  assert.equal(keep(quizIssue('Quizzes')), true);
  assert.equal(keep(quizIssue('Quiz')), true);
  // But a word that merely starts the same way is not the item ("final" ≠ "finally").
  assert.equal(
    keep({ ...quizIssue('Finals'), quoteB: 'Final Exam on Jan 8: Chapters 6–8' }),
    false,
  );
  // The real issues Flash-Lite produced still pass.
  assert.equal(
    keep({
      kind: 'contradiction',
      item: 'Midterm Exam',
      summary: 'x',
      quoteA: 'an online midterm exam (Chapters 1–4, MATLAB Chapters 1–4)',
      quoteB: 'Midterm Exam 1 (LearnUs quiz) (Sections 1-2, MATLAB Chapters 1–2)',
    }),
    true,
  );
});

test('audit drops caveats about empty template rows ("Assignment %")', () => {
  const src = 'Evaluation Attendance 20% Quiz % Assignment \t% Mid-term Exam 40% Final Exam 40%';
  const caveat = (quoteA, item) => ({ kind: 'caveat', item, summary: 'x', quoteA });
  const kept = verifyIssues(
    [caveat('Assignment \t%', 'Assignment'), caveat('Mid-term Exam 40%', 'Mid-term Exam')],
    src,
  );
  assert.deepEqual(
    kept.map((i) => i.item),
    ['Mid-term Exam'],
  );
});

test('audit: overlapping quotes are one passage, by position in the source', () => {
  const src = 'Final Exam on Jan 8: Chapters 6–8 and MATLAB Chapters 5–6. Later text.';
  const issue = (quoteA, quoteB) => ({
    kind: 'contradiction',
    item: 'Final',
    summary: 'x',
    quoteA,
    quoteB,
  });
  // Partial overlap (neither contains the other) is still the same place.
  assert.equal(
    verifyIssues(
      [issue('Final Exam on Jan 8: Chapters 6–8', 'Chapters 6–8 and MATLAB Chapters 5–6')],
      src,
    ).length,
    0,
  );
});

// ---- Codex review #2 regressions (date verification) ----

const vd = (quote, iso, id, ctx = dateContext(quote)) =>
  verifyDate({ quote, iso, identifiers: [id], ctx }).ok;

test('review 2 finding 1: the name must appear as one phrase, numbers attached', () => {
  // "Quiz" from Quiz #1 and "2" from "(2)" must not combine into Quiz #2.
  assert.equal(
    check(
      'Quiz #2',
      '2026-12-28',
      'Day 4 (Mon, Dec 28): Quiz #1. Chapter 3. Matrices and Matrix Algebra (2): 3.4 Subspaces',
    ).date,
    null,
  );
  // A MATLAB topic can't borrow the main course's section numbers.
  const topic = verifyOutline(
    {
      ...fakeModelOutput([]),
      topics: [
        {
          title: 'MATLAB Invented Topic',
          track: 'MATLAB',
          reference: 'Sec. 3.1–3.3',
          taughtOn: '2026-12-24',
          evidence: 'Day 3 (Thu, Dec 24): Chapter 3. Matrices and Matrix Algebra (1): 3.1–3.3.',
        },
      ],
    },
    text,
  ).topics[0];
  assert.equal(topic.taughtOn, null);
  // Titles joined from several sections still match ("…Independence, 3.5 Geometry…").
  assert.equal(
    vd(
      'Day 4 (Mon, Dec 28): Quiz #1. Chapter 3. Matrices and Matrix Algebra (2): 3.4 Subspaces and Linear Independence, 3.5 Geometry of Linear Systems.',
      '2026-12-28',
      'Subspaces and Linear Independence and Geometry of Linear Systems',
    ),
    true,
  );
});

test('review 2 finding 2: a date does not cross other items or rows', () => {
  assert.equal(vd('Quiz #1, Quiz #2 on Dec 29.', '2026-12-29', 'Quiz #1'), false);
  assert.equal(vd('Quiz #1, Quiz #2 on Dec 29.', '2026-12-29', 'Quiz #2'), true);
  const rows = 'Day 4 (Mon, Dec 28): Vectors. Day 5: Matrices. Day 6: Final Exam.';
  assert.equal(vd(rows, '2026-12-28', 'Final Exam'), false);
  assert.equal(vd(rows, '2026-12-28', 'Vectors'), true);
  // A second mention carries the date.
  assert.equal(
    vd('Final Exam details follow. Final Exam on Jan 8.', '2027-01-08', 'Final Exam'),
    true,
  );
  // Two mentions giving different dates: not verified.
  assert.equal(vd('Final Exam on Jan 8. Final Exam on Jan 9.', '2027-01-08', 'Final Exam'), false);
});

test('review 2 finding 3: printed course year limits years; none → assumed', () => {
  const fall = dateContext('Fall 2026 syllabus. Textbook (2019 edition). Quiz #1 on Sep 15');
  assert.deepEqual(fall.courseYears, [2025, 2027]);
  const v = (iso, quote = 'Quiz #1 on Sep 15', id = 'Quiz #1') =>
    verifyDate({ quote, iso, identifiers: [id], ctx: fall });
  assert.equal(v('2026-09-15').ok, true);
  assert.equal(v('2036-09-15').ok, false);
  assert.equal(v('2027-01-12', 'Final Exam on Jan 12', 'Final Exam').ok, true); // January finals
  // A year printed elsewhere ("Fall 2026") only narrows the range; the date's own year is
  // still unconfirmed, so the student is asked.
  assert.equal(v('2026-09-15').yearAssumed, true);
  // No year anywhere: kept, and the topic carries the flag too.
  const topic = verifyOutline(
    {
      ...fakeModelOutput([]),
      topics: [{ title: 'Limits', taughtOn: '2026-09-15', evidence: 'Sep 15: Limits' }],
    },
    'Sep 15: Limits and more',
  ).topics[0];
  assert.equal(topic.taughtOnCheck, 'verified');
  assert.equal(topic.yearAssumed, true);
});

test('a year printed elsewhere never makes a yearless date "found in syllabus"', () => {
  // Only a textbook edition year: 2024 for "September 15" must not pass as verified.
  const book = dateContext('Textbook: Linear Algebra, 2023 edition. Quiz #1: September 15.');
  const chk = (ctx, iso) =>
    verifyDate({ quote: 'Quiz #1: September 15', iso, identifiers: ['Quiz #1'], ctx });
  assert.equal(chk(book, '2024-09-15').yearAssumed, true);
  // "Fall 2026" plus a yearless date: neighbouring years are not silently accepted.
  const fall = dateContext('MATH 101 Fall 2026. Quiz #1: September 15.');
  assert.equal(chk(fall, '2025-09-15').yearAssumed, true);
  assert.equal(chk(fall, '2026-09-15').yearAssumed, true);
  assert.equal(chk(fall, '2029-09-15').ok, false);
  // A year printed with the date itself is still verified outright.
  const dated = verifyDate({
    quote: 'Quiz #1: September 15, 2026',
    iso: '2026-09-15',
    identifiers: ['Quiz #1'],
    ctx: fall,
  });
  assert.equal(dated.ok, true);
  assert.equal(dated.yearAssumed, undefined);
});

test('review 2 finding 4: numeric dates (SG/KR/US) and weekdays', () => {
  assert.equal(vd('Tue, 1/4/2027: Quiz #1', '2027-01-04', 'Quiz #1'), false); // weekday checked
  assert.equal(vd('Quiz #1 on 28/12/2026', '2026-12-28', 'Quiz #1'), true); // SG
  assert.equal(vd('Quiz #1: 2026.12.28', '2026-12-28', 'Quiz #1'), true); // KR
  assert.equal(vd('Quiz #1: 2026년 12월 28일', '2026-12-28', 'Quiz #1'), true); // KR
  assert.equal(vd('Quiz #1 on 2026-09-15', '2026-09-15', 'Quiz #1'), true); // ISO
  assert.equal(vd('Quiz #1 on 9/15/26', '2026-09-15', 'Quiz #1'), true); // US, 2-digit year
  // "1/4" alone is ambiguous: not read either way.
  assert.equal(vd('Quiz #1 on 1/4', '2027-01-04', 'Quiz #1'), false);
  assert.equal(vd('Quiz #1 on 1/4', '2027-04-01', 'Quiz #1'), false);
  // The syllabus's other dates settle the order.
  const dayFirst = { ...dateContext('Quiz #2 on 15/9'), span: null };
  const monthFirst = { ...dateContext('Quiz #2 on 9/15'), span: null };
  assert.equal(vd('Quiz #1 on 1/4', '2026-04-01', 'Quiz #1', dayFirst), true);
  assert.equal(vd('Quiz #1 on 1/4', '2026-01-04', 'Quiz #1', monthFirst), true);
  // Ranges are not dates.
  assert.equal(vd('Quiz #1 covers Chapters 1-2', '2026-01-02', 'Quiz #1'), false);
});

// ---- Milestone 2: sessions ----

test('session dates are verified from their heading quote', () => {
  const out = verifyOutline(
    {
      ...fakeModelOutput([]),
      sessions: [
        { label: 'Day 4', date: '2026-12-28', evidence: 'Day 4 (Mon, Dec 28)' },
        { label: 'Day 5', date: '2026-12-30', evidence: 'Day 5 (Tue, Dec 29)' }, // wrong day
        { label: 'Day 6', date: '2026-12-30', evidence: 'Day 6 (Wed, Dec 31)' }, // not in PDF
      ],
    },
    text,
  );
  assert.deepEqual(
    out.sessions.map((s) => [s.date, s.dateSource]),
    [
      ['2026-12-28', 'syllabus'],
      [null, null],
      [null, null],
    ],
  );
});

test('session labels are kept only when the evidence shows them', () => {
  const labels = ['Day 1', 'Day 4', 'Day 10'];
  const ev = 'Day 4 (Mon, Dec 28): Quiz #1.';
  const q1 = ['Quiz #1'];
  assert.equal(matchSessionLabel('Day 4', ev, true, labels, q1), 'Day 4');
  assert.equal(matchSessionLabel('day 4', ev, true, labels, q1), 'Day 4'); // session's spelling
  assert.equal(matchSessionLabel('Day 5', ev, true, labels, q1), null); // not in quote
  assert.equal(matchSessionLabel('Day 4', ev, false, labels, q1), null); // quote not in PDF
  // R004: a quote that doesn't name the item vouches for nothing, even with one label.
  assert.equal(matchSessionLabel('Day 4', ev, true, labels, ['Quiz #2']), null);
  assert.equal(matchSessionLabel('Day 4', ev, true, labels), null);
  assert.equal(matchSessionLabel('Day 1', 'Day 10 Final Q&A; Final exam', true, labels), null);
  assert.equal(matchSessionLabel('Day 7', 'Day 7 Applications', true, labels), null); // no session
});

test('topics and assessments carry their verified session label', () => {
  const out = verifyOutline(
    {
      ...fakeModelOutput([
        {
          name: 'Quiz #1',
          kind: 'quiz',
          date: '2026-12-28',
          session: 'Day 4',
          evidence: 'Day 4 (Mon, Dec 28): Quiz #1.',
        },
      ]),
      sessions: [{ label: 'Day 4', date: '2026-12-28', evidence: 'Day 4 (Mon, Dec 28)' }],
      topics: [
        {
          title: 'Vectors',
          session: 'Day 4', // wrong: its quote is Day 1's row
          taughtOn: '2026-12-22',
          evidence: 'Day 1 (Tue, Dec 22): Course overview. Chapter 1. Vectors (1.1–1.3).',
        },
      ],
    },
    text,
  );
  assert.equal(out.assessments[0].session, 'Day 4');
  assert.equal(out.topics[0].session, null);
});

test('a topic quote without its day label gets the session row it sits in', () => {
  const sessions = [
    { label: 'Day 1', date: '2026-12-22', evidence: 'Day 1 (Tue, Dec 22)' },
    { label: 'Day 2', date: '2026-12-23', evidence: 'Day 2 (Wed, Dec 23)' },
    { label: 'Day 5', date: '2026-12-29', evidence: 'Day 5 (Tue, Dec 29)' },
  ];
  const out = verifyOutline(
    {
      ...fakeModelOutput([]),
      sessions,
      topics: [
        // The exact quotes Flash-Lite gave (no day label).
        {
          title: 'Vectors and Matrices',
          track: 'MATLAB',
          evidence: 'MATLAB Chapter 1: Vectors and Matrices.',
        },
        { title: 'Matrix Models', track: 'MATLAB', evidence: 'MATLAB Chapter 4: Matrix Models' },
        // Not under any session row: the course description.
        { title: 'Vectors', evidence: 'Quizzes may be given without notice.' },
      ],
    },
    text,
  );
  assert.deepEqual(
    out.topics.map((t) => t.session),
    ['Day 1', 'Day 5', null],
  );
  // Never a date of its own: the date comes from the (verified) session.
  assert.equal(out.topics[0].taughtOn, null);
});

// ---- Final review fixes ----

// Realistic titles (each named in its quote), so a null comes from the row rules, not from
// the quote failing to name the topic (R004).
const positional = (src, sessions, evidence, title) =>
  verifyOutline({ ...fakeModelOutput([]), sessions, topics: [{ title, evidence }] }, src).topics[0]
    .session;

test('review fix 1: position fallback never borrows a neighbouring row', () => {
  const sessions = [
    { label: 'Day 1', date: '2026-12-22', evidence: 'Day 1 (Tue, Dec 22)' },
    { label: 'Day 2', date: '2026-12-23', evidence: 'Day 2 (Wed, Dec 23)' },
  ];
  // A quote that starts with its own row label (session left null) must not fall to Day 1.
  assert.equal(
    positional(
      text,
      sessions,
      'Day 2 (Wed, Dec 23): Chapter 2. Systems of Linear Equations',
      'Systems of Linear Equations',
    ),
    null,
  );
  // Column-major flattening: headings back to back, content after — ambiguous.
  const cm =
    'Day 1 (Tue, Dec 22) Day 2 (Wed, Dec 23) Day 3 (Thu, Dec 24) Chapter 1. Vectors Chapter 2. Systems';
  const cmSessions = [
    ...sessions,
    { label: 'Day 3', date: '2026-12-24', evidence: 'Day 3 (Thu, Dec 24)' },
  ];
  assert.equal(positional(cm, cmSessions, 'Chapter 1. Vectors', 'Vectors'), null);
  // "Session 1" must not be found inside "Session 10".
  const ten = 'Session 1 Intro text here. Session 10 Chapter 9. Numerical methods';
  assert.equal(
    positional(
      ten,
      [{ label: 'Session 1', evidence: 'Session 1' }],
      'Chapter 9. Numerical methods',
      'Numerical methods',
    ),
    null,
  );
});

test('review fix 2: a session date with no stated year carries yearAssumed', () => {
  const src = 'Schedule. Week 3 (Tue, Sep 15): Limits and continuity.';
  const out = verifyOutline(
    {
      ...fakeModelOutput([]),
      sessions: [{ label: 'Week 3', date: '2026-09-15', evidence: 'Week 3 (Tue, Sep 15)' }],
    },
    src,
  );
  assert.equal(out.sessions[0].date, '2026-09-15');
  assert.equal(out.sessions[0].yearAssumed, true);
});

test('non-PDF bytes are rejected', () => {
  assert.throws(() => assertPdf(Buffer.from('hello world')), /not a PDF/);
});

test('demo text quality is acceptable; junk text is poor', () => {
  assert.notEqual(assessTextQuality(text, 4).level, 'poor');
  const junk = Array.from({ length: 400 }, () => '�\u0003').join(' ');
  assert.equal(assessTextQuality(junk, 4).level, 'poor');
  assert.equal(assessTextQuality('', 4).level, 'poor');
});

// ---- Codex review 3 ----

test('codex3 F1: a session label must own the item; a rejected date links no session', () => {
  const src =
    'Winter 2026 schedule. Day 1 (Mon, Dec 28): Vectors. Day 2 (Tue, Dec 29): Final exam. End.';
  const sessions = [
    { label: 'Day 1', date: '2026-12-28', evidence: 'Day 1 (Mon, Dec 28)' },
    { label: 'Day 2', date: '2026-12-29', evidence: 'Day 2 (Tue, Dec 29)' },
  ];
  const ev = 'Day 1 (Mon, Dec 28): Vectors. Day 2 (Tue, Dec 29): Final exam.';
  const run = (a) =>
    verifyOutline({ course: {}, topics: [], grading: [], sessions, assessments: [a] }, src)
      .assessments[0];
  // Wrong date + wrong session: both rejected.
  const bad = run({
    name: 'Final exam',
    kind: 'final',
    date: '2026-12-28',
    session: 'Day 1',
    evidence: ev,
  });
  assert.deepEqual([bad.date, bad.session], [null, null]);
  // No own date, wrong session: the label is in the quote but doesn't own the final.
  const wrong = run({
    name: 'Final exam',
    kind: 'final',
    date: null,
    session: 'Day 1',
    evidence: ev,
  });
  assert.equal(wrong.session, null);
  // The right session is kept.
  const right = run({
    name: 'Final exam',
    kind: 'final',
    date: null,
    session: 'Day 2',
    evidence: ev,
  });
  assert.equal(right.session, 'Day 2');
});

test('codex3 deferred: position fallback needs a following session heading', () => {
  const src =
    'Day 12 (Thu, Jan 7): Diagonalization. Day 13 (Fri, Jan 8): Final exam. Optional reading: Chapter 9. Numerical methods';
  const sessions = [
    { label: 'Day 12', date: '2027-01-07', evidence: 'Day 12 (Thu, Jan 7)' },
    { label: 'Day 13', date: '2027-01-08', evidence: 'Day 13 (Fri, Jan 8)' },
  ];
  const out = verifyOutline(
    {
      ...fakeModelOutput([]),
      sessions,
      topics: [{ title: 'Numerical methods', evidence: 'Chapter 9. Numerical methods' }],
    },
    src,
  );
  assert.equal(out.topics[0].session, null);
});
