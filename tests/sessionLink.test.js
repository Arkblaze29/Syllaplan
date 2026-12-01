// R004: an undated item gets a session's date only when its own quote names it, in that
// session's row — through an explicit session label or by position. Offline: simulated model
// output only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyOutline } from '../server/lib/extract.js';
import { effectiveDates } from '../src/lib/effective.js';
import { buildPlan } from '../src/lib/plan.js';
import { calcSessionDates } from '../src/lib/sessions.js';

const SRC =
  'Day 1 (September 15, 2026): Vectors. Quiz #1.\nDay 2 (September 16, 2026): Eigenvalues. Quiz #2.';
const SESSIONS = [
  { label: 'Day 1', date: '2026-09-15', evidence: 'Day 1 (September 15, 2026)' },
  { label: 'Day 2', date: '2026-09-16', evidence: 'Day 2 (September 16, 2026)' },
];
const base = (sessions = SESSIONS) => ({
  course: { title: 'Linear Algebra' },
  sessions,
  topics: [],
  assessments: [],
  grading: [],
});

/** Verify → effective date → plan, for the one topic or assessment added. */
function run(addition, src = SRC, sessions = SESSIONS) {
  const outline = verifyOutline({ ...base(sessions), ...addition }, src);
  const item = outline.topics[0] ?? outline.assessments[0];
  const isTopic = Boolean(outline.topics[0]);
  const eff = (isTopic ? effectiveDates(outline).topics : effectiveDates(outline).assessments).get(
    item.id,
  );
  const plan = buildPlan({ outline, from: '2026-09-10' });
  const planned = plan.days.flatMap((d) =>
    d.items
      .filter((i) => (isTopic ? i.topicId === item.id : i.assessmentId === item.id))
      .map((i) => ({ ...i, date: d.date })),
  );
  const needs = plan.needsInput.some((n) => n.id === item.id);
  return { item, eff, planned, needs };
}

/** Unlinked, undated, not planned, and the student is asked. */
function assertUnlinked(r, label) {
  assert.equal(r.item.session, null, `${label}: session`);
  assert.equal(r.eff.date, null, `${label}: effective date`);
  assert.deepEqual(r.planned, [], `${label}: planned`);
  assert.ok(r.needs, `${label}: needs input`);
}

/** Linked to `session`, dated from it as a syllabus date, and planned. */
function assertLinked(r, session, date, label) {
  assert.equal(r.item.session, session, `${label}: session`);
  assert.deepEqual(r.eff, { date, source: 'syllabus', via: 'session' }, label);
  assert.ok(r.planned.length > 0, `${label}: planned`);
}

const quiz = (q) => ({ assessments: [{ kind: 'quiz', date: null, ...q }] });
const topic = (t) => ({ topics: [{ taughtOn: null, ...t }] });

test('R004: a quote for Quiz #1 cannot give Quiz #2 its session date', () => {
  assertUnlinked(
    run(
      quiz({
        name: 'Quiz #2',
        session: 'Day 1',
        evidence: 'Day 1 (September 15, 2026): Vectors. Quiz #1.',
      }),
    ),
    'Quiz #2 via Day 1',
  );
});

test('R004: a topic not named in its quote gets no session, by label or by position', () => {
  for (const [t, label] of [
    [
      { title: 'Eigenvalues', session: 'Day 1', evidence: 'Day 1 (September 15, 2026): Vectors.' },
      'explicit',
    ],
    [{ title: 'Eigenvalues', session: null, evidence: 'Vectors.' }, 'positional'],
  ]) {
    assertUnlinked(run(topic(t)), label);
  }
});

test('R004: an invented topic with a real but unrelated quote is unlinked too', () => {
  for (const t of [
    {
      title: 'Fourier series',
      session: 'Day 2',
      evidence: 'Day 2 (September 16, 2026): Eigenvalues.',
    },
    { title: 'Fourier series', session: null, evidence: 'Vectors.' },
  ]) {
    assertUnlinked(run(topic(t)), JSON.stringify(t));
  }
});

test('R004 controls: the right item in its own row still links, by label', () => {
  assertLinked(
    run(
      quiz({
        name: 'Quiz #2',
        session: 'Day 2',
        evidence: 'Day 2 (September 16, 2026): Eigenvalues. Quiz #2.',
      }),
    ),
    'Day 2',
    '2026-09-16',
    'Quiz #2 via Day 2',
  );
  assertLinked(
    run(
      quiz({
        name: 'Quiz #1',
        session: 'Day 1',
        evidence: 'Day 1 (September 15, 2026): Vectors. Quiz #1.',
      }),
    ),
    'Day 1',
    '2026-09-15',
    'Quiz #1 via Day 1',
  );
  assertLinked(
    run(
      topic({
        title: 'Eigenvalues',
        session: 'Day 2',
        evidence: 'Day 2 (September 16, 2026): Eigenvalues.',
      }),
    ),
    'Day 2',
    '2026-09-16',
    'Eigenvalues via Day 2',
  );
  // Named in the quote, but in another row: still not this session's.
  assertUnlinked(
    run(
      quiz({
        name: 'Quiz #2',
        session: 'Day 1',
        evidence:
          'Day 1 (September 15, 2026): Vectors. Quiz #1.\nDay 2 (September 16, 2026): Eigenvalues. Quiz #2.',
      }),
    ),
    'Quiz #2 named in Day 2 row',
  );
});

test('R004 controls: by position, only inside a closed row and only when named', () => {
  const src3 = `${SRC}\nDay 3 (September 17, 2026): Review.`;
  const s3 = [
    ...SESSIONS,
    { label: 'Day 3', date: '2026-09-17', evidence: 'Day 3 (September 17, 2026)' },
  ];
  assertLinked(
    run(topic({ title: 'Vectors', session: null, evidence: 'Vectors.' }), src3, s3),
    'Day 1',
    '2026-09-15',
    'Vectors',
  );
  assertLinked(
    run(topic({ title: 'Eigenvalues', session: null, evidence: 'Eigenvalues.' }), src3, s3),
    'Day 2',
    '2026-09-16',
    'Eigenvalues (Day 2)',
  );
  // The last row isn't closed by a later row label: never placed by position.
  assertUnlinked(
    run(topic({ title: 'Review', session: null, evidence: 'Review.' }), src3, s3),
    'last row',
  );
  // A quote carrying its own row label is matched by label, never by position.
  assertUnlinked(
    run(
      topic({
        title: 'Eigenvalues',
        session: null,
        evidence: 'Day 2 (September 16, 2026): Eigenvalues.',
      }),
      src3,
      s3,
    ),
    'own row label, no session given',
  );
});

test('R004 controls: a section reference identifies a topic; a track reference needs its track', () => {
  const src =
    'Day 1 (September 15, 2026): Sec. 5.1-5.2. MATLAB 3.1 plots.\nDay 2 (September 16, 2026): Review.';
  // The reference, not the display title, is what the row prints.
  assertLinked(
    run(
      topic({
        title: 'Eigenvalues and eigenvectors',
        reference: 'Sec. 5.1-5.2',
        session: 'Day 1',
        evidence: 'Day 1 (September 15, 2026): Sec. 5.1-5.2.',
      }),
      src,
    ),
    'Day 1',
    '2026-09-15',
    'by reference',
  );
  assertLinked(
    run(
      topic({
        title: 'Plotting',
        track: 'MATLAB',
        reference: '3.1',
        session: 'Day 1',
        evidence: 'Day 1 (September 15, 2026): Sec. 5.1-5.2. MATLAB 3.1 plots.',
      }),
      src,
    ),
    'Day 1',
    '2026-09-15',
    'track reference',
  );
  // The same numbers without the track name don't identify a track topic.
  assertUnlinked(
    run(
      topic({
        title: 'Plotting',
        track: 'MATLAB',
        reference: '5.1-5.2',
        session: 'Day 1',
        evidence: 'Day 1 (September 15, 2026): Sec. 5.1-5.2.',
      }),
      src,
    ),
    'track reference without the track',
  );
});

test('R004 controls: dateless sessions still link by identity and get calculated dates', () => {
  const src = 'Day 1: Limits.\nDay 2: Derivatives.\nDay 3: Integrals.';
  const sessions = ['Day 1', 'Day 2', 'Day 3'].map((label) => ({
    label,
    date: null,
    evidence: `${label}:`,
  }));
  const outline = verifyOutline(
    {
      ...base(sessions),
      topics: [
        { title: 'Derivatives', taughtOn: null, session: 'Day 2', evidence: 'Day 2: Derivatives.' },
      ],
    },
    src,
  );
  assert.equal(outline.topics[0].session, 'Day 2');
  outline.sessions = calcSessionDates(outline.sessions, {
    start: '2026-09-14',
    classDays: [1, 2, 3, 4, 5],
  });
  assert.deepEqual(effectiveDates(outline).topics.get(outline.topics[0].id), {
    date: '2026-09-15',
    source: 'calculated',
    via: 'session',
  });
});

test('R004 controls: a linked item under a yearless session still waits for the year', () => {
  const src = 'Day 1 (Tue, Sep 15): Vectors. Quiz #1.\nDay 2 (Wed, Sep 16): Eigenvalues.';
  const sessions = [
    { label: 'Day 1', date: '2026-09-15', evidence: 'Day 1 (Tue, Sep 15)' },
    { label: 'Day 2', date: '2026-09-16', evidence: 'Day 2 (Wed, Sep 16)' },
  ];
  const r = run(
    quiz({ name: 'Quiz #1', session: 'Day 1', evidence: 'Day 1 (Tue, Sep 15): Vectors. Quiz #1.' }),
    src,
    sessions,
  );
  assert.equal(r.item.session, 'Day 1');
  assert.deepEqual(r.eff, { date: null, reason: 'year-unconfirmed' });
  assert.deepEqual(r.planned, []);
  assert.ok(r.needs);
});

// ---- R005: a row heading the model left out still ends the row before it ----

const SRC3 =
  'Day 1 (September 15, 2026): Vectors.\nDay 2 (September 16, 2026): Eigenvalues. Quiz #2.\nDay 3 (September 17, 2026): Matrices.';
const DAY1 = { label: 'Day 1', date: '2026-09-15', evidence: 'Day 1 (September 15, 2026)' };
const DAY2 = { label: 'Day 2', date: '2026-09-16', evidence: 'Day 2 (September 16, 2026)' };
const TWO_ROWS =
  'Day 1 (September 15, 2026): Vectors.\nDay 2 (September 16, 2026): Eigenvalues. Quiz #2.';
const eigen = (session, evidence = TWO_ROWS) => topic({ title: 'Eigenvalues', session, evidence });
const quiz2 = (session, evidence = TWO_ROWS) => quiz({ name: 'Quiz #2', session, evidence });

test('R005: Day 1 cannot own Day 2’s items when the model left Day 2 out', () => {
  for (const [addition, label] of [
    [eigen('Day 1'), 'topic'],
    [quiz2('Day 1'), 'assessment'],
  ]) {
    assertUnlinked(run(addition, SRC3, [DAY1]), `omitted Day 2: ${label}`);
    // With Day 2 extracted too, the same wrong link is still rejected.
    assertUnlinked(run(addition, SRC3, [DAY1, DAY2]), `complete list: ${label}`);
  }
});

test('R005: an omitted row heading is a boundary for dateless sessions too', () => {
  const src = 'Day 1: Limits.\nDay 2: Derivatives.\nDay 3: Integrals.';
  const outline = verifyOutline(
    {
      ...base([{ label: 'Day 1', date: null, evidence: 'Day 1:' }]),
      topics: [
        {
          title: 'Derivatives',
          taughtOn: null,
          session: 'Day 1',
          evidence: 'Day 1: Limits.\nDay 2: Derivatives.',
        },
      ],
    },
    src,
  );
  assert.equal(outline.topics[0].session, null);
  outline.sessions = calcSessionDates(outline.sessions, {
    start: '2026-09-14',
    classDays: [1, 2, 3, 4, 5],
  });
  // Day 1's calculated date doesn't leak to Day 2's topic.
  assert.deepEqual(effectiveDates(outline).topics.get(outline.topics[0].id), {
    date: null,
    reason: 'no-date',
  });
});

test('R005 controls: same-row items still link, with or without the other rows listed', () => {
  assertLinked(
    run(topic({ title: 'Vectors', session: 'Day 1', evidence: TWO_ROWS }), SRC3, [DAY1]),
    'Day 1',
    '2026-09-15',
    'Vectors via Day 1, Day 2 omitted',
  );
  for (const [addition, label] of [
    [eigen('Day 2'), 'topic'],
    [quiz2('Day 2'), 'assessment'],
  ]) {
    assertLinked(run(addition, SRC3, [DAY1, DAY2]), 'Day 2', '2026-09-16', `Day 2 ${label}`);
  }
});
