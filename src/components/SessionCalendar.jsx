import { useState } from 'react';
import { formatDate } from '../dates.js';
import { parseMeetingDays } from '../lib/classDays.js';
import { editSessionDate, isDateless, recalcSessionDates } from '../lib/sessions.js';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SOURCE_TEXT = {
  syllabus: 'found in syllabus',
  calculated: 'calculated from your start date',
  user: 'set by you',
};

/**
 * The course's class sessions and their dates. For a syllabus that numbers its sessions
 * but gives no dates, the student enters the first class date and the class days;
 * every date filled in that way is marked "calculated from your start date".
 *
 * The start date and class days are stored with the outline (`calc`), so they survive a
 * reload and belong to this syllabus only.
 */
export default function SessionCalendar({ sessions, calc, meetingTime, onChange }) {
  const dateless = isDateless(sessions);
  const [open, setOpen] = useState(dateless);
  if (!sessions?.length) return null;

  const start = calc?.start ?? '';
  const classDays = calc?.classDays ?? parseMeetingDays(meetingTime);
  const setCalc = (patch) => onChange(sessions, { start, classDays, ...patch });
  const hasCalculated = sessions.some((s) => s.dateSource === 'calculated');
  const hasUserDates = sessions.some((s) => s.dateSource === 'user');
  const dates = sessions.map((s) => s.date).filter(Boolean);
  const toggleDay = (d) =>
    setCalc({
      classDays: classDays.includes(d)
        ? classDays.filter((x) => x !== d)
        : [...classDays, d].sort((a, b) => a - b),
    });

  return (
    <details className="sessions" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {sessions.length} class sessions
        {dates.length > 0 && ` · ${formatDate(dates[0])} – ${formatDate(dates.at(-1))}`}
        {dateless && ' · no dates in syllabus'}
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
              onClick={() =>
                onChange(recalcSessionDates(sessions, { start, classDays }), { start, classDays })
              }
            >
              Calculate dates
            </button>
          </div>
          {!classDays.length && <p className="hint">Pick the days the class meets.</p>}
          {hasUserDates && (
            <p className="hint">Calculating replaces the session dates you set by hand.</p>
          )}
        </div>
      )}

      <ul className="session-list">
        {sessions.map((s, i) => (
          <li key={i}>
            <span className="label">{s.label}</span>
            <input
              type="date"
              aria-label={`${s.label} date`}
              value={s.date ?? ''}
              onChange={(e) =>
                onChange(editSessionDate(sessions, i, e.target.value, classDays), {
                  start,
                  classDays,
                })
              }
            />
            <span
              className={`source ${s.dateSource === 'syllabus' && !s.yearAssumed ? 'ok-text' : ''}`}
            >
              {!s.date
                ? 'no date'
                : s.yearAssumed
                  ? 'year not stated — '
                  : (SOURCE_TEXT[s.dateSource] ?? 'not verified')}
              {s.date && s.yearAssumed && (
                <button
                  className="link"
                  onClick={() =>
                    onChange(
                      sessions.map((x, j) => (j === i ? { ...x, yearAssumed: false } : x)),
                      { start, classDays },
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
