import { useState } from 'react';
import { formatDate } from '../dates.js';
import { parseMeetingDays } from '../lib/classDays.js';
import {
  editSessionDate,
  isDateless,
  recalcSessionDates,
  sessionOrderProblems,
} from '../lib/sessions.js';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SOURCE_TEXT = {
  syllabus: 'found in syllabus',
  calculated: 'calculated from your start date',
  user: 'set by you',
};

const sourceText = (s) => {
  if (!s.date) return 'no date';
  if (s.yearAssumed) return 'year not stated — ';
  if (s.dateSource === 'syllabus' && s.yearConfirmed)
    return 'day from syllabus, year confirmed by you';
  return SOURCE_TEXT[s.dateSource] ?? 'not verified';
};

/**
 * The course's class sessions and their dates. For a syllabus that numbers its sessions
 * but gives no dates, the student enters the first class date and the class days;
 * every date filled in that way is marked "calculated from your start date".
 *
 * The start date and class days are stored with the outline (`calc`), so they survive a
 * reload and belong to this syllabus only. `calc.applied` is what the current calculated
 * dates were made from, so unapplied changes can be flagged.
 */
export default function SessionCalendar({ sessions, calc, meetingTime, onChange }) {
  const dateless = isDateless(sessions);
  const [open, setOpen] = useState(dateless);
  if (!sessions?.length) return null;

  const start = calc?.start ?? '';
  const classDays = calc?.classDays ?? parseMeetingDays(meetingTime);
  const applied = calc?.applied ?? null;
  const setCalc = (patch) => onChange(sessions, { ...calc, start, classDays, ...patch });
  const hasCalculated = sessions.some((s) => s.dateSource === 'calculated');
  const hasUserDates = sessions.some((s) => s.dateSource === 'user');
  const pending =
    hasCalculated &&
    applied &&
    (applied.start !== start || applied.classDays.join() !== classDays.join());
  const conflicts = new Set(sessionOrderProblems(sessions));
  const dates = sessions.map((s) => s.date).filter(Boolean);
  const toggleDay = (d) =>
    setCalc({
      classDays: classDays.includes(d)
        ? classDays.filter((x) => x !== d)
        : [...classDays, d].sort((a, b) => a - b),
    });
  const calculate = () =>
    onChange(recalcSessionDates(sessions, { start, classDays }), {
      start,
      classDays,
      applied: { start, classDays },
    });
  // A holiday edit shifts later calculated sessions by the class days they were made with.
  const editDate = (i, iso) =>
    onChange(editSessionDate(sessions, i, iso, applied?.classDays ?? classDays), {
      ...calc,
      start,
      classDays,
    });

  return (
    <details className="sessions" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {sessions.length} class sessions
        {dates.length > 0 && ` · ${formatDate(dates[0])} – ${formatDate(dates.at(-1))}`}
        {dateless && ' · no dates in syllabus'}
        {conflicts.size > 0 && ' · some dates out of order'}
      </summary>

      {dateless && (
        <div className="start-date">
          <p>
            {hasCalculated
              ? 'Dates below were calculated from your start date. Change it here:'
              : 'This syllabus doesn’t give dates. When is the first class?'}
          </p>
          <div className="row-fields">
            <label className="inline">
              First class
              <input
                type="date"
                aria-label="First class date"
                value={start}
                onChange={(e) => setCalc({ start: e.target.value })}
              />
            </label>
            <span className="chips" role="group" aria-label="Class days">
              {DAY_NAMES.map((name, d) => (
                <button
                  key={name}
                  type="button"
                  className={`chip ${classDays.includes(d) ? 'on' : ''}`}
                  aria-pressed={classDays.includes(d)}
                  onClick={() => toggleDay(d)}
                >
                  {name}
                </button>
              ))}
            </span>
            <button
              className="btn small primary"
              disabled={!start || !classDays.length}
              onClick={calculate}
            >
              Calculate dates
            </button>
          </div>
          {!classDays.length && <p className="hint">Pick the days the class meets.</p>}
          {pending && (
            <p className="hint warn-text" role="status">
              Changes not applied yet — press Calculate dates to update the sessions.
            </p>
          )}
          {hasUserDates && (
            <p className="hint">Calculating replaces the session dates you set by hand.</p>
          )}
        </div>
      )}

      {conflicts.size > 0 && (
        <p className="hint warn-text" role="alert">
          Some sessions are on or before an earlier session’s date. Fix the highlighted dates — the
          plan treats them as they are.
        </p>
      )}

      <ul className="session-list">
        {sessions.map((s, i) => (
          <li key={i} className={conflicts.has(i) ? 'conflict' : undefined}>
            <span className="label">{s.label}</span>
            <input
              type="date"
              aria-label={`${s.label} date`}
              aria-invalid={conflicts.has(i) || undefined}
              value={s.date ?? ''}
              onChange={(e) => editDate(i, e.target.value)}
            />
            <span
              className={`source ${
                s.dateSource === 'syllabus' && !s.yearAssumed && !s.yearConfirmed ? 'ok-text' : ''
              }`}
            >
              {conflicts.has(i) ? 'out of order — ' : ''}
              {sourceText(s)}
              {s.date && s.yearAssumed && (
                <button
                  className="link"
                  onClick={() =>
                    onChange(
                      sessions.map((x, j) =>
                        j === i ? { ...x, yearAssumed: false, yearConfirmed: true } : x,
                      ),
                      { ...calc, start, classDays },
                    )
                  }
                >
                  confirm
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
