// The study plan: a pure function of the checked outline. "Follow the class":
// study each topic on (or soon after) the day it's taught, review before each quiz and
// exam, and preview the first topics in the week before class 1. Every date used here
// comes from effectiveDates(), so the plan can never contain an invented date.
import { effectiveDates } from './effective.js';
import { needsStartDate, sessionOrderProblems } from './sessions.js';
import { addDays, compareIso, weekday } from './isoDate.js';

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const EXAMS = new Set(['quiz', 'midterm', 'final']);
const REVIEW_DAYS = { quiz: 1, midterm: 2, final: 2 };
const PREVIEW_WINDOW = 7;
const PREVIEW_MAX = 5;
/** How far ahead a study topic may be pushed when days are full. */
const HORIZON = 366;
const TRUSTED = new Set(['syllabus', 'user', 'calculated']);
const KIND_ORDER = ['assessment', 'review', 'study', 'preview'];

const byDate = (a, b) => compareIso(a.date, b.date);
/** A topic's name with its reference, so two parts with one title can be told apart. */
const topicName = (t) => [t.title, t.reference].filter(Boolean).join(' · ');

export function buildPlan({ outline, from, studyDays = ALL_DAYS, maxPerDay = 2 }) {
  const eff = effectiveDates(outline);
  const topics = (outline.topics ?? []).map((t) => ({ t, ...eff.topics.get(t.id) }));
  const assessments = (outline.assessments ?? []).map((a) => ({
    a,
    ...eff.assessments.get(a.id),
  }));
  const datedTopics = topics.filter((x) => x.date);
  const exams = assessments.filter((x) => x.date && EXAMS.has(x.a.kind)).sort(byDate);
  const allowed = (iso) => studyDays.includes(weekday(iso));
  const canStudy = studyDays.length > 0;
  /** Was there any study day in [from, to)? If so, a topic pushed past it hit full days. */
  const hadStudyDay = (fromIso, toIso) => {
    for (let d = fromIso; compareIso(d, toIso) < 0; d = addDays(d, 1)) if (allowed(d)) return true;
    return false;
  };

  // ---- what we can't place
  const dateless = needsStartDate(outline.sessions);
  const needsInput = [];
  if (dateless)
    needsInput.push({ kind: 'start-date', name: 'First class date', reason: 'no-start-date' });
  if (!canStudy)
    needsInput.push({ kind: 'study-days', name: 'Study days', reason: 'no-study-days' });
  const disorder = sessionOrderProblems(outline.sessions ?? []);
  if (disorder.length)
    needsInput.push({
      kind: 'session-order',
      name: disorder.map((i) => outline.sessions[i].label).join(', '),
      reason: 'session-order',
    });
  // With a dateless syllabus, items listed under a session get dated once the start date
  // is entered, so they aren't listed one by one.
  const waitsForStart = (x) => dateless && x.reason === 'no-date' && x.session;
  for (const x of topics) {
    if (!x.date && !waitsForStart({ ...x, session: x.t.session })) {
      needsInput.push({ kind: 'topic', id: x.t.id, name: topicName(x.t), reason: x.reason });
    }
  }
  for (const x of assessments) {
    if (!x.date && !waitsForStart({ ...x, session: x.a.session })) {
      needsInput.push({
        kind: 'assessment',
        id: x.a.id,
        name: x.a.name,
        reason: x.reason,
        dateText: x.a.dateText ?? null,
      });
    }
  }

  // ---- the calendar
  const days = new Map();
  const add = (date, item) => {
    if (compareIso(date, from) < 0) return;
    if (!days.has(date)) days.set(date, []);
    days.get(date).push(item);
  };

  // 1. Assessment days.
  for (const x of assessments.filter((x) => x.date).sort(byDate)) {
    add(x.date, {
      key: `assessment:${x.a.id}`,
      kind: 'assessment',
      assessmentId: x.a.id,
      placement: 'on-date',
      anchor: { date: x.date, source: x.source },
    });
  }

  // 2. Reviews before each quiz / midterm / final.
  if (canStudy) {
    exams.forEach((x, i) => {
      const earlier = exams.slice(0, i).filter((p) => compareIso(p.date, x.date) < 0);
      // A quiz covers what came since the previous exam of any kind, a midterm since the
      // previous midterm; a final is cumulative.
      const prev =
        x.a.kind === 'quiz'
          ? earlier.at(-1)
          : x.a.kind === 'midterm'
            ? earlier.filter((p) => p.a.kind !== 'quiz').at(-1)
            : null;
      const topicIds = datedTopics
        .filter(
          (t) => compareIso(t.date, x.date) < 0 && (!prev || compareIso(t.date, prev.date) >= 0),
        )
        .map((t) => t.t.id);
      if (!topicIds.length) return;
      const reviewDays = [];
      for (
        let d = addDays(x.date, -1), n = 0;
        reviewDays.length < REVIEW_DAYS[x.a.kind] && n < 14;
        n++, d = addDays(d, -1)
      ) {
        if (allowed(d)) reviewDays.push(d);
      }
      // Numbered back from the exam (1 = nearest), so a later "Plan from" date drops the
      // earliest review without renumbering — and without moving its done tick.
      reviewDays.forEach((d, k) =>
        add(d, {
          key: `review:${x.a.id}:${k + 1}`,
          kind: 'review',
          assessmentId: x.a.id,
          placement: 'before-exam',
          anchor: { date: x.date, source: x.source },
          topicIds,
        }),
      );
    });
  }

  // 3. Study each topic on the first free allowed day on/after it is taught.
  if (canStudy) {
    const load = new Map();
    const lastExam = exams.at(-1);
    for (const x of datedTopics) {
      if (compareIso(x.date, from) < 0) continue; // already taught before the plan starts
      let d = x.date;
      for (let n = 0; n < HORIZON && !(allowed(d) && (load.get(d) ?? 0) < maxPerDay); n++)
        d = addDays(d, 1);
      if (!(allowed(d) && (load.get(d) ?? 0) < maxPerDay)) {
        needsInput.push({ kind: 'topic', id: x.t.id, name: topicName(x.t), reason: 'no-slot' });
        continue;
      }
      // Studying after the last exam that covers it is no use: ask for more days instead.
      if (lastExam && compareIso(x.date, lastExam.date) < 0 && compareIso(d, lastExam.date) >= 0) {
        needsInput.push({
          kind: 'topic',
          id: x.t.id,
          name: topicName(x.t),
          reason: 'after-last-exam',
          exam: lastExam.a.id,
        });
        continue;
      }
      load.set(d, (load.get(d) ?? 0) + 1);
      const next = exams.find((e) => compareIso(e.date, x.date) > 0);
      add(d, {
        key: `study:${x.t.id}`,
        kind: 'study',
        topicId: x.t.id,
        placement: d === x.date ? 'on-date' : 'moved',
        anchor: { date: x.date, source: x.source },
        ...(next &&
          compareIso(d, next.date) >= 0 && {
            warning: {
              after: next.a.id,
              reason: hadStudyDay(x.date, next.date) ? 'full' : 'study-days',
            },
          }),
      });
    }
  }

  // 4. Preview the first topics in the days just before class 1.
  // Class 1: the earliest trusted session date, else the earliest dated topic — with its source.
  const firstClass =
    (outline.sessions ?? [])
      .filter((s) => s.date && TRUSTED.has(s.dateSource) && !s.yearAssumed)
      // A year the student confirmed is their input, as in effectiveDates.
      .map((s) => ({ date: s.date, source: s.yearConfirmed ? 'user' : s.dateSource }))
      .sort(byDate)[0] ??
    [...datedTopics].sort(byDate)[0] ??
    null;
  const classStart = firstClass?.date ?? null;
  let previewStart = null;
  if (classStart && canStudy) {
    const window = [];
    for (let k = PREVIEW_WINDOW; k >= 1; k--) {
      const d = addDays(classStart, -k);
      if (compareIso(d, from) >= 0 && allowed(d)) window.push(d);
    }
    const count = Math.min(PREVIEW_MAX, window.length, datedTopics.length);
    const previewDays = window.slice(window.length - count);
    previewDays.forEach((d, k) => {
      // Only topics with a usable date (an unconfirmed year is not one).
      const id = datedTopics[k].t.id;
      add(d, {
        key: `preview:${id}`,
        kind: 'preview',
        topicId: id,
        placement: 'before-class',
        anchor: { date: classStart, source: firstClass.source },
      });
    });
    previewStart = previewDays[0] ?? null;
  }

  // The last date the course itself has (a topic taught or an assessment held).
  const courseEnd =
    [...datedTopics, ...assessments.filter((x) => x.date)]
      .map((x) => x.date)
      .sort(compareIso)
      .at(-1) ?? null;

  const sortedDays = [...days.entries()]
    .sort(([a], [b]) => compareIso(a, b))
    .map(([date, items]) => ({
      date,
      items: items.sort((p, q) => KIND_ORDER.indexOf(p.kind) - KIND_ORDER.indexOf(q.kind)),
    }));

  return {
    days: sortedDays,
    needsInput,
    summary: {
      topics: topics.length,
      assessments: assessments.filter((x) => x.date).length,
      firstDay: sortedDays[0]?.date ?? null,
      lastDay: sortedDays.at(-1)?.date ?? null,
      courseEnd,
      classStart,
      classStartSource: firstClass?.source ?? null,
      previewStart,
    },
  };
}
