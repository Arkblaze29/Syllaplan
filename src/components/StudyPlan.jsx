import { useMemo } from 'react';
import { formatDate } from '../dates.js';
import { buildPlan } from '../lib/plan.js';
import { addDays, todayLocal, weekday } from '../lib/isoDate.js';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SOURCE_NOTE = {
  calculated: 'date calculated from your start date',
  user: 'date set by you',
};
const NEED_TEXT = {
  'no-start-date':
    'This syllabus has no dates. Enter the first class date under “class sessions” above.',
  'no-study-days': 'Pick at least one study day.',
  'no-date': 'No date in the syllabus — add one above to plan for it.',
  'year-unconfirmed': 'The syllabus doesn’t state the year — confirm the date above.',
};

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
            Topics a day
            <select
              aria-label="Topics a day"
              value={settings.maxPerDay}
              onChange={(e) => onSettings({ maxPerDay: Number(e.target.value) })}
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
            </select>
          </label>
        </div>
        <p className="hint">
          Every date below comes from your syllabus, from you, or from your start date — none are
          guessed.
        </p>
      </div>

      {plan.needsInput.length > 0 && (
        <div className="card needs-input">
          <h3>Needs your input · {plan.needsInput.length}</h3>
          <ul>
            {plan.needsInput.map((n) => (
              <li key={`${n.kind}:${n.id ?? n.reason}`}>
                <strong>{n.name}</strong>
                {n.dateText && <> (syllabus says “{n.dateText}”)</>} — {NEED_TEXT[n.reason]}
              </li>
            ))}
          </ul>
        </div>
      )}

      {plan.summary.previewStart && from < plan.summary.previewStart && (
        <p className="hint">
          Classes start {formatDate(plan.summary.classStart)} — previews begin{' '}
          {formatDate(plan.summary.previewStart)}.
          {SOURCE_NOTE[plan.summary.classStartSource] &&
            ` (Class 1 ${SOURCE_NOTE[plan.summary.classStartSource]}.)`}
        </p>
      )}

      {plan.days.length === 0 && plan.needsInput.length === 0 && (
        <p className="hint">Nothing left to plan from {formatDate(from)}.</p>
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
                <div className="plan-date">{formatDate(day.date)}</div>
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

  return (
    <li className={`plan-item ${item.kind}${done ? ' done' : ''}`}>
      <label>
        <input type="checkbox" checked={done} onChange={onToggle} />
        <span className="kind">{item.kind === 'assessment' ? '★' : ''}</span>
        <span className="what">{label}</span>
      </label>
      {SOURCE_NOTE[item.source] && <span className="source">{SOURCE_NOTE[item.source]}</span>}
      {warnExam && (
        <span className="source warn-text">after {warnExam.name} — too many topics that week</span>
      )}
    </li>
  );
}
