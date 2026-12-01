import { useMemo } from 'react';
import { formatDate } from '../dates.js';
import { buildPlan } from '../lib/plan.js';
import { addDays, todayLocal, weekday } from '../lib/isoDate.js';
import { quizScore } from '../lib/quizState.js';
import { useQuiz } from '../quizContext.js';
import { QuizButton, QuizSlot } from './Quiz.jsx';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Calendar chip: weekday over the day number; the month only when it differs from the week's. */
function DateChip({ iso, weekStart }) {
  const month = Number(iso.slice(5, 7));
  return (
    <div className="plan-date">
      <span className="visually-hidden">{formatDate(iso)}</span>
      <span className="dow" aria-hidden>
        {DAY_NAMES[weekday(iso)]}
      </span>
      <span className="dom" aria-hidden>
        {Number(iso.slice(8, 10))}
      </span>
      {month !== Number(weekStart.slice(5, 7)) && (
        <span className="mon" aria-hidden>
          {MONTHS[month - 1]}
        </span>
      )}
    </div>
  );
}
const SOURCE = {
  syllabus: 'found in syllabus',
  user: 'set by you',
  calculated: 'calculated from your start date',
};

/** Why an item is on its day, and where the date it hangs on came from. */
function why(item, exam) {
  const src = SOURCE[item.anchor?.source] ?? 'source unknown';
  const at = `(${formatDate(item.anchor.date)}, ${src})`;
  switch (item.placement) {
    case 'on-date':
      return item.kind === 'study' ? `taught this day (${src})` : `date ${src}`;
    case 'moved':
      return `taught ${formatDate(item.anchor.date)} (${src}) — moved to your next free study day`;
    case 'before-exam':
      return `before ${exam.name} ${at}`;
    case 'before-class':
      return `before class 1 ${at}`;
    default:
      return null;
  }
}
const NEED_TEXT = {
  'no-start-date':
    'This syllabus has no dates. Enter the first class date under “class sessions” above.',
  'no-study-days': 'Pick at least one study day.',
  'no-date': 'No date in the syllabus — add one above to plan for it.',
  'year-unconfirmed': 'The syllabus doesn’t state the year — confirm the date above.',
  'session-order':
    'These class sessions are on or before an earlier session’s date — fix them under “class sessions” above.',
  'no-slot': 'No free study day within a year — add study days or raise new topics a day.',
};

/** Why an item needs input, in words (some reasons name what the syllabus says). */
function needText(n, outline) {
  if (n.reason === 'no-date' && n.dateText)
    return (
      <>The syllabus only says “{n.dateText}” — add the exact date above to plan reviews for it.</>
    );
  if (n.reason === 'after-last-exam') {
    const exam = outline.assessments?.find((a) => a.id === n.exam)?.name ?? 'the last exam';
    return `Not enough study days before ${exam} — add study days or raise new topics a day.`;
  }
  return NEED_TEXT[n.reason];
}

/** Monday of the ISO date's week, for grouping. */
const weekOf = (iso) => addDays(iso, -((weekday(iso) + 6) % 7));

export default function StudyPlan({ outline, settings, onSettings, done, onToggleDone }) {
  const from = settings.from || todayLocal();
  const plan = useMemo(
    () =>
      buildPlan({
        outline,
        from,
        studyDays: settings.studyDays,
        maxPerDay: settings.maxPerDay,
      }),
    [outline, from, settings.studyDays, settings.maxPerDay],
  );
  const ended = Boolean(plan.summary.courseEnd) && plan.summary.courseEnd < from;
  const topics = new Map(outline.topics.map((t) => [t.id, t]));
  const assessments = new Map(outline.assessments.map((a) => [a.id, a]));

  const weeks = [];
  for (const day of plan.days) {
    const w = weekOf(day.date);
    if (weeks.at(-1)?.week !== w) weeks.push({ week: w, days: [] });
    weeks.at(-1).days.push(day);
  }
  const allItems = plan.days.flatMap((d) => d.items);
  const doneCount = allItems.filter((i) => done[i.key]).length;

  const toggleStudyDay = (d) =>
    onSettings({
      studyDays: settings.studyDays.includes(d)
        ? settings.studyDays.filter((x) => x !== d)
        : [...settings.studyDays, d].sort(),
    });

  return (
    <div className="plan">
      <div className="card plan-settings">
        <p className="plan-summary">
          {plan.days.length ? (
            <>
              <strong>
                {formatDate(plan.summary.firstDay)} – {formatDate(plan.summary.lastDay)}
              </strong>{' '}
              · {plan.summary.topics} topics · {plan.summary.assessments} dated assessments ·{' '}
              {doneCount}/{allItems.length} done
            </>
          ) : ended ? (
            `The course ended ${formatDate(plan.summary.courseEnd)}.`
          ) : (
            'Nothing to plan yet.'
          )}
        </p>
        <div className="row-fields">
          <label className="inline">
            Plan from
            <input
              type="date"
              aria-label="Plan from"
              value={from}
              onChange={(e) => onSettings({ from: e.target.value || null })}
            />
          </label>
          <span className="chips" role="group" aria-label="Study days">
            {DAY_NAMES.map((name, d) => (
              <button
                key={name}
                type="button"
                className={`chip ${settings.studyDays.includes(d) ? 'on' : ''}`}
                aria-pressed={settings.studyDays.includes(d)}
                onClick={() => toggleStudyDay(d)}
              >
                {name}
              </button>
            ))}
          </span>
          <label className="inline">
            New topics a day
            <select
              aria-label="New topics a day"
              value={settings.maxPerDay}
              onChange={(e) => onSettings({ maxPerDay: Number(e.target.value) })}
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
            </select>
          </label>
        </div>
        <p className="hint">
          New topics a day doesn’t count reviews, which are added before each quiz and exam. Every
          date below comes from your syllabus, from you, or from your start date — none are guessed.
        </p>
      </div>

      {plan.needsInput.length > 0 && (
        <div className="card needs-input">
          <h3>Needs your input · {plan.needsInput.length}</h3>
          <ul>
            {plan.needsInput.map((n) => (
              <li key={`${n.kind}:${n.id ?? n.reason}`}>
                <strong>{n.name}</strong> — {needText(n, outline)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {plan.summary.previewStart && from < plan.summary.previewStart && (
        <p className="hint">
          Classes start {formatDate(plan.summary.classStart)} — previews begin{' '}
          {formatDate(plan.summary.previewStart)}.
          {SOURCE[plan.summary.classStartSource] &&
            ` (Class 1 date ${SOURCE[plan.summary.classStartSource]}.)`}
        </p>
      )}

      {plan.days.length === 0 && (ended || plan.needsInput.length === 0) && (
        <p className="hint">
          Nothing left to plan from {formatDate(from)}
          {ended && plan.needsInput.length > 0
            ? ' — the items above never got a date. Set “Plan from” earlier if you still need them.'
            : '.'}
        </p>
      )}

      {weeks.map((w) => (
        <section
          key={w.week}
          className="card plan-week"
          aria-label={`Week of ${formatDate(w.week)}`}
        >
          <h3>Week of {formatDate(w.week)}</h3>
          <ol className="plan-days">
            {w.days.map((day) => (
              <li key={day.date} className="plan-day">
                <DateChip iso={day.date} weekStart={w.week} />
                <ul className="plan-items">
                  {day.items.map((item) => (
                    <PlanItem
                      key={item.key}
                      item={item}
                      topics={topics}
                      assessments={assessments}
                      done={Boolean(done[item.key])}
                      onToggle={() => onToggleDone(item.key)}
                    />
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

function PlanItem({ item, topics, assessments, done, onToggle }) {
  const topic = item.topicId && topics.get(item.topicId);
  const exam = item.assessmentId && assessments.get(item.assessmentId);
  const topicLabel = (t) => [t.title, t.reference].filter(Boolean).join(' · ');

  let label;
  if (item.kind === 'study') label = <>Study · {topicLabel(topic)}</>;
  else if (item.kind === 'preview') label = <>Preview · {topicLabel(topic)}</>;
  else if (item.kind === 'review') {
    label = (
      <details>
        <summary>
          Review for {exam.name} · {item.topicIds.length} topics
        </summary>
        <ul className="review-topics">
          {item.topicIds.map((id) => (
            <li key={id}>{topicLabel(topics.get(id))}</li>
          ))}
        </ul>
      </details>
    );
  } else {
    const due = ['assignment', 'homework', 'project', 'other'].includes(exam.kind);
    label = due ? <>Due · {exam.name}</> : <>{exam.name} today</>;
  }
  const warnExam = item.warning && assessments.get(item.warning.after);
  const quizzes = useQuiz()?.quizzes ?? {};
  const quiz = topic && quizzes[topic.id];
  const score = quizScore(quiz);

  return (
    <li className={`plan-item ${item.kind}${done ? ' done' : ''}`}>
      <label>
        <input type="checkbox" checked={done} onChange={onToggle} />
        <span className="kind">{item.kind === 'assessment' ? '★' : ''}</span>
        <span className="what">{label}</span>
      </label>
      {topic && <QuizButton topicId={topic.id} where={`plan:${item.key}`} />}
      {item.kind === 'study' && (quiz?.task || score.answered > 0) && (
        <span className="task-line">
          {quiz.task && (
            <>
              <span className="pill ai">AI suggestion</span> {quiz.task}
            </>
          )}
          {score.answered > 0 && (
            <span className="hint">
              {quiz.task && ' · '}
              quiz {score.correct}/{score.total}
            </span>
          )}
        </span>
      )}
      {why(item, exam) && <span className="source">{why(item, exam)}</span>}
      {warnExam && (
        <span className="source warn-text">
          after {warnExam.name} —{' '}
          {item.warning.reason === 'study-days'
            ? 'no study day between class and the exam'
            : 'your study days before it were full'}
        </span>
      )}
      <QuizSlot topic={topic} where={`plan:${item.key}`} />
    </li>
  );
}
