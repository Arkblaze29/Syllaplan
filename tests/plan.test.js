import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../src/lib/plan.js';
import { effectiveDates } from '../src/lib/effective.js';
import { calcSessionDates } from '../src/lib/sessions.js';
import { weekday } from '../src/lib/isoDate.js';
import { byName, calculusOutline, demoOutline } from './fixtures.js';

const demo = await demoOutline();
const items = (plan) => plan.days.flatMap((d) => d.items.map((i) => ({ ...i, date: d.date })));
const ofKind = (plan, kind) => items(plan).filter((i) => i.kind === kind);
const effTopics = effectiveDates(demo).topics;
const topicDate = (id) => effTopics.get(id).date;
const taughtBefore = (iso) =>
  demo.topics.filter((t) => topicDate(t.id) && topicDate(t.id) < iso).map((t) => t.id);
const quiz1 = byName(demo.assessments, 'Quiz #1');
const final = byName(demo.assessments, 'Final Exam');

test('Linear Algebra from 15 Dec: preview the first 5 topics on 17–21 Dec', () => {
  const plan = buildPlan({ outline: demo, from: '2026-12-15' });
  const preview = ofKind(plan, 'preview');
  assert.deepEqual(
    preview.map((i) => i.date),
    ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21'],
  );
  assert.deepEqual(
    preview.map((i) => i.topicId),
    demo.topics.slice(0, 5).map((t) => t.id),
  );
  assert.equal(plan.summary.classStart, '2026-12-22');
  assert.equal(plan.summary.previewStart, '2026-12-17');
});

test('one review day before a quiz, covering topics taught before it', () => {
  const plan = buildPlan({ outline: demo, from: '2026-12-15' });
  const reviews = ofKind(plan, 'review').filter((i) => i.assessmentId === quiz1.id);
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].date, '2026-12-27');
  const expected = taughtBefore('2026-12-28');
  assert.equal(expected.length, 6);
  assert.deepEqual(reviews[0].topicIds, expected);
  assert.equal(reviews[0].key, `review:${quiz1.id}:1`);
});

test('two review days before the final, cumulative (midterms are undated)', () => {
  const plan = buildPlan({ outline: demo, from: '2026-12-15' });
  const reviews = ofKind(plan, 'review').filter((i) => i.assessmentId === final.id);
  assert.deepEqual(
    reviews.map((r) => r.date),
    ['2027-01-06', '2027-01-07'],
  );
  const expected = taughtBefore('2027-01-08');
  for (const r of reviews) assert.deepEqual(r.topicIds, expected);
});

test('study: ≤ 2 topics a day, never before taught, nothing before "from"', () => {
  const plan = buildPlan({ outline: demo, from: '2026-12-15' });
  for (const d of plan.days) {
    assert.ok(d.date >= '2026-12-15');
    assert.ok(d.items.filter((i) => i.kind === 'study').length <= 2, d.date);
  }
  const study = ofKind(plan, 'study');
  assert.equal(study.length, demo.topics.length);
  for (const s of study) assert.ok(s.date >= topicDate(s.topicId));
  // Assessment items on their own dates.
  const quizDay = plan.days.find((d) => d.date === '2026-12-28');
  assert.ok(quizDay.items.some((i) => i.kind === 'assessment' && i.assessmentId === quiz1.id));
  // Item order within a day.
  const order = ['assessment', 'review', 'study', 'preview'];
  for (const d of plan.days) {
    const ks = d.items.map((i) => order.indexOf(i.kind));
    assert.deepEqual(
      ks,
      [...ks].sort((a, b) => a - b),
    );
  }
});

test('max 1 topic a day spreads study further', () => {
  const two = ofKind(buildPlan({ outline: demo, from: '2026-12-15' }), 'study');
  const p1 = buildPlan({ outline: demo, from: '2026-12-15', maxPerDay: 1 });
  const one = ofKind(p1, 'study');
  const perDay = Object.values(Object.groupBy(one, (i) => i.date)).map((x) => x.length);
  assert.ok(perDay.every((n) => n === 1));
  assert.ok(one.at(-1).date >= two.at(-1).date);
  // What no longer fits before the final is listed, not dropped.
  const held = p1.needsInput.filter((n) => n.reason === 'after-last-exam').length;
  assert.equal(one.length + held, two.length);
});

test('undated midterms go to "needs your input" with what the syllabus says', () => {
  const plan = buildPlan({ outline: demo, from: '2026-12-15' });
  const needs = plan.needsInput.filter((n) => n.kind === 'assessment');
  assert.deepEqual(
    needs.map((n) => [n.name, n.reason, n.dateText]),
    [
      ['Midterm Exam 1', 'no-date', 'Week 1'],
      ['Midterm Exam 2', 'no-date', 'Week 2'],
    ],
  );
});

test('a topic studied on/after its covering quiz carries a warning', () => {
  const o = structuredClone(demo);
  // Pile 10 topics onto 26 Dec: with 2 a day they spill to 28 Dec, Quiz #1's day.
  for (const t of o.topics.slice(0, 10)) Object.assign(t, { taughtOn: '2026-12-26' });
  const plan = buildPlan({ outline: o, from: '2026-12-15' });
  const warned = ofKind(plan, 'study').filter((i) => i.warning);
  assert.ok(warned.length >= 1);
  assert.equal(warned[0].warning.after, quiz1.id);
});

test('"from" after the course started or ended', () => {
  const late = buildPlan({ outline: demo, from: '2027-01-07' });
  assert.ok(late.days.every((d) => d.date >= '2027-01-07'));
  assert.ok(!items(late).some((i) => i.assessmentId === quiz1.id));
  assert.ok(items(late).some((i) => i.kind === 'assessment' && i.assessmentId === final.id));
  assert.equal(ofKind(late, 'preview').length, 0);
  const after = buildPlan({ outline: demo, from: '2027-02-01' });
  assert.deepEqual(after.days, []);
});

test('study days: weekends off, or no days at all', () => {
  const weekdays = buildPlan({ outline: demo, from: '2026-12-15', studyDays: [1, 2, 3, 4, 5] });
  for (const i of items(weekdays)) {
    if (i.kind !== 'assessment')
      assert.ok(![0, 6].includes(weekday(i.date)), `${i.kind} ${i.date}`);
  }
  const none = buildPlan({ outline: demo, from: '2026-12-15', studyDays: [] });
  assert.ok(items(none).every((i) => i.kind === 'assessment'));
  assert.ok(none.needsInput.some((n) => n.kind === 'study-days'));
});

test('review fix 5: typing one session date keeps asking for the start date', () => {
  const o = calculusOutline();
  o.sessions[0] = { label: 'Day 1', date: '2026-12-28', dateSource: 'user' };
  const plan = buildPlan({ outline: o, from: '2026-12-15' });
  assert.ok(plan.needsInput.some((n) => n.kind === 'start-date'));
  assert.ok(!plan.needsInput.some((n) => n.kind === 'topic' && n.id === 't2'));
});

test('review fix 8: reviews and previews before calculated dates are marked calculated', () => {
  const o = calculusOutline();
  o.sessions = calcSessionDates(o.sessions, { start: '2026-12-28', classDays: [1, 2, 3, 4, 5] });
  const plan = buildPlan({ outline: o, from: '2026-12-15' });
  for (const i of items(plan).filter((x) => x.kind === 'review' || x.kind === 'preview')) {
    assert.equal(i.anchor.source, 'calculated', `${i.kind} ${i.date}`);
  }
  assert.equal(plan.summary.classStartSource, 'calculated');
  // On the Linear Algebra demo they come from the syllabus.
  const la = buildPlan({ outline: demo, from: '2026-12-15' });
  assert.ok(ofKind(la, 'review').every((i) => i.anchor.source === 'syllabus'));
});

test('dateless syllabus: asks for a start date, then plans from calculated dates', () => {
  const o = calculusOutline();
  const before = buildPlan({ outline: o, from: '2026-12-15' });
  assert.deepEqual(before.days, []);
  assert.ok(before.needsInput.some((n) => n.kind === 'start-date'));
  o.sessions = calcSessionDates(o.sessions, { start: '2026-12-28', classDays: [1, 2, 3, 4, 5] });
  const plan = buildPlan({ outline: o, from: '2026-12-15' });
  const mid = items(plan).find((i) => i.kind === 'assessment' && i.assessmentId === 'mid');
  assert.equal(mid.date, '2027-01-04');
  assert.equal(mid.anchor.source, 'calculated');
  assert.ok(!plan.needsInput.some((n) => n.kind === 'start-date'));
});

// ---- Codex review 3 ----

const calcOutline = () => {
  const o = calculusOutline();
  o.sessions = calcSessionDates(o.sessions, { start: '2026-12-28', classDays: [1, 2, 3, 4, 5] });
  return o;
};

test('codex3 F2: every item says why it is on its day, and where the anchor date came from', () => {
  const p = items(buildPlan({ outline: demo, from: '2026-12-15', maxPerDay: 1 }));
  const preview = p.find((i) => i.kind === 'preview');
  assert.deepEqual(
    [preview.placement, preview.anchor],
    ['before-class', { date: '2026-12-22', source: 'syllabus' }],
  );
  const review = p.find((i) => i.kind === 'review' && i.assessmentId === quiz1.id);
  assert.deepEqual(
    [review.placement, review.anchor],
    ['before-exam', { date: '2026-12-28', source: 'syllabus' }],
  );
  const study = p.filter((i) => i.kind === 'study');
  assert.ok(study.every((i) => i.placement === (i.date === i.anchor.date ? 'on-date' : 'moved')));
  assert.ok(study.some((i) => i.placement === 'moved'));
  const exam = p.find((i) => i.kind === 'assessment');
  assert.equal(exam.placement, 'on-date');
  assert.ok(p.every((i) => !('source' in i)));
});

test('codex3 F3: previews only use topics with a usable date', () => {
  const o = structuredClone(demo);
  Object.assign(o.topics[0], { yearAssumed: true });
  const p = items(buildPlan({ outline: o, from: '2026-12-15' }));
  assert.ok(!p.some((i) => i.kind === 'preview' && i.topicId === o.topics[0].id));
  assert.equal(p.filter((i) => i.kind === 'preview').length, 5);
});

test('codex3 F4: the final review is cumulative even when a midterm is dated', () => {
  const p = items(buildPlan({ outline: calcOutline(), from: '2026-12-15' }));
  for (const r of p.filter((i) => i.kind === 'review' && i.assessmentId === 'fin')) {
    assert.deepEqual(r.topicIds, ['t1', 't2', 't3', 't4']);
  }
  // The midterm still reviews only what came before it.
  const mid = p.find((i) => i.kind === 'review' && i.assessmentId === 'mid');
  assert.deepEqual(mid.topicIds, ['t1', 't2']);
});

test('codex3 F5: review keys count back from the exam, so later "from" dates keep them', () => {
  const fin = byName(demo.assessments, 'Final Exam').id;
  const keys = (from) =>
    Object.fromEntries(
      items(buildPlan({ outline: demo, from }))
        .filter((i) => i.kind === 'review' && i.assessmentId === fin)
        .map((i) => [i.date, i.key]),
    );
  assert.deepEqual(keys('2026-12-15'), {
    '2027-01-06': `review:${fin}:2`,
    '2027-01-07': `review:${fin}:1`,
  });
  assert.deepEqual(keys('2027-01-07'), { '2027-01-07': `review:${fin}:1` });
});

test('codex3 F6: a session calendar out of order goes to needs-input', () => {
  const o = calcOutline();
  o.sessions[7] = { ...o.sessions[7], date: o.sessions[5].date, dateSource: 'user' };
  const p = buildPlan({ outline: o, from: '2026-12-15' });
  assert.ok(p.needsInput.some((n) => n.kind === 'session-order' && /Day 8/.test(n.name)));
});

test('codex3 deferred: a topic that finds no free day is listed, not dropped', () => {
  const o = structuredClone(demo);
  o.assessments = []; // no final to stop at, so the one-year horizon is what runs out
  for (let i = 0; i < 60; i++) {
    o.topics.push({
      id: `x${i}`,
      title: `Extra ${i}`,
      taughtOn: '2026-12-22',
      taughtOnCheck: 'verified',
    });
  }
  const p = buildPlan({ outline: o, from: '2026-12-15', studyDays: [3], maxPerDay: 1 });
  const placed = items(p).filter((i) => i.kind === 'study').length;
  const unplaced = p.needsInput.filter((n) => n.reason === 'no-slot').length;
  assert.equal(placed + unplaced, o.topics.length);
  assert.ok(unplaced > 0);
});

test('a topic that only fits on or after the final is listed for input, not scheduled', () => {
  // Weekdays only, 1 new topic a day: the later topics run out of days before the final.
  const p = buildPlan({
    outline: demo,
    from: '2026-12-15',
    studyDays: [1, 2, 3, 4, 5],
    maxPerDay: 1,
  });
  const finalDate = effectiveDates(demo).assessments.get(final.id).date;
  const late = ofKind(p, 'study').filter(
    (i) => i.date >= finalDate && topicDate(i.topicId) < finalDate,
  );
  assert.deepEqual(late, []);
  const squeezed = p.needsInput.filter((n) => n.reason === 'after-last-exam');
  assert.ok(squeezed.length > 0);
  assert.ok(squeezed.every((n) => n.kind === 'topic' && n.exam === final.id));
  // Two parts sharing a title are told apart by their reference.
  assert.equal(new Set(squeezed.map((n) => n.name)).size, squeezed.length);
  // Nothing is lost: every dated topic is either studied or listed.
  const studied = ofKind(p, 'study').length;
  const taught = demo.topics.filter((t) => topicDate(t.id) && topicDate(t.id) >= '2026-12-15');
  assert.equal(studied + squeezed.length, taught.length);
});

// ---- Deferred minors ----

test('minor 11: the warning says why a topic landed after its quiz', () => {
  // Full days: 10 topics on Sat 26 Dec, 2 a day, every day a study day.
  const full = structuredClone(demo);
  for (const t of full.topics.slice(0, 10)) Object.assign(t, { taughtOn: '2026-12-26' });
  const w1 = ofKind(buildPlan({ outline: full, from: '2026-12-15' }), 'study').find(
    (i) => i.warning,
  );
  assert.deepEqual(w1.warning, { after: quiz1.id, reason: 'full' });
  // Study days off: taught Sat 26 Dec, weekends off, so the first study day is the quiz day.
  const off = structuredClone(demo);
  Object.assign(off.topics[0], { taughtOn: '2026-12-26' });
  const w2 = ofKind(
    buildPlan({ outline: off, from: '2026-12-15', studyDays: [1, 2, 3, 4, 5] }),
    'study',
  ).find((i) => i.topicId === off.topics[0].id);
  assert.deepEqual(w2.warning, { after: quiz1.id, reason: 'study-days' });
});

test('minor 14: the summary knows when the course has ended', () => {
  const eff = effectiveDates(demo);
  const last = [...eff.topics.values(), ...eff.assessments.values()]
    .map((x) => x.date)
    .filter(Boolean)
    .sort()
    .at(-1);
  assert.equal(buildPlan({ outline: demo, from: '2027-02-01' }).summary.courseEnd, last);
  assert.equal(buildPlan({ outline: demo, from: '2026-12-15' }).summary.courseEnd, last);
});

// ---- R002: a confirmed year is the student's date in previews too ----

const firstSession = (s) => ({
  course: {},
  sessions: [{ label: 'Day 1', date: '2026-12-22', ...s }],
  topics: [{ id: 't1', title: 'Vectors', session: 'Day 1', taughtOn: null }],
  assessments: [],
});
const sources = (outline) => {
  const plan = buildPlan({ outline, from: '2026-12-15' });
  const p = items(plan);
  return {
    effective: effectiveDates(outline).topics.get('t1').source ?? null,
    study: p.find((i) => i.kind === 'study')?.anchor.source ?? null,
    preview: p.find((i) => i.kind === 'preview')?.anchor ?? null,
    classStartSource: plan.summary.classStartSource,
    needs: plan.needsInput.some((n) => n.reason === 'year-unconfirmed'),
  };
};

test('R002: a first class whose year the student confirmed anchors previews as theirs', () => {
  const r = sources(
    firstSession({ dateSource: 'syllabus', yearAssumed: false, yearConfirmed: true }),
  );
  assert.equal(r.effective, 'user');
  assert.equal(r.study, 'user');
  assert.deepEqual(r.preview, { date: '2026-12-22', source: 'user' });
  assert.equal(r.classStartSource, 'user');
});

test('R002 controls: unconfirmed, verified, calculated and manual first classes', () => {
  // Unconfirmed year: no preview, no class start, and it asks the student.
  const held = sources(firstSession({ dateSource: 'syllabus', yearAssumed: true }));
  assert.deepEqual(
    [held.effective, held.study, held.preview, held.classStartSource, held.needs],
    [null, null, null, null, true],
  );
  for (const source of ['syllabus', 'calculated', 'user']) {
    const r = sources(firstSession({ dateSource: source }));
    assert.deepEqual(r.preview, { date: '2026-12-22', source }, source);
    assert.equal(r.classStartSource, source, source);
    assert.equal(r.study, source, source);
  }
});
