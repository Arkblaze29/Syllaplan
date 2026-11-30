import { useMemo } from 'react';
import { formatDate } from '../dates.js';
import { effectiveDates } from '../lib/effective.js';
import SessionCalendar from './SessionCalendar.jsx';
import { QuizButton, QuizSlot } from './Quiz.jsx';

const KINDS = ['quiz', 'midterm', 'final', 'assignment', 'homework', 'project', 'other'];
const COURSE_FIELDS = [
  ['title', 'Course title'],
  ['code', 'Code / section'],
  ['institution', 'Institution'],
  ['term', 'Term'],
  ['instructor', 'Instructor'],
  ['meetingTime', 'Class time'],
  ['timezone', 'Time zone'],
];

const newId = () => crypto.randomUUID();

export default function OutlineEditor({ outline, onChange, onBuildPlan }) {
  const set = (patch) => onChange({ ...outline, ...patch });
  const { course, topics, assessments, grading, sessions, notes } = outline;

  const updateIn = (key, id, patch) =>
    set({ [key]: outline[key].map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  const removeIn = (key, id) => set({ [key]: outline[key].filter((x) => x.id !== id) });

  const eff = useMemo(() => effectiveDates(outline), [outline]);
  const effDate = (a) => eff.assessments.get(a.id)?.date;
  const dated = assessments.filter(effDate).sort((a, b) => effDate(a).localeCompare(effDate(b)));
  const undated = assessments.filter((a) => !effDate(a));
  const gradingTotal = grading.reduce((s, g) => s + (Number(g.weight) || 0), 0);
  const categories = grading.map((g) => g.component).filter(Boolean);

  return (
    <div className="outline">
      <DoubleCheck issues={outline.issues ?? []} notes={notes} />

      {/* ---------- course ---------- */}
      <div className="card">
        <h3>Course</h3>
        <div className="grid-fields">
          {COURSE_FIELDS.map(([k, label]) => (
            <label key={k} className={k === 'title' ? 'span-2' : ''}>
              <span>{label}</span>
              <input
                value={course[k] ?? ''}
                onChange={(e) => set({ course: { ...course, [k]: e.target.value || null } })}
              />
            </label>
          ))}
        </div>
        <SessionCalendar
          sessions={sessions}
          meetingTime={course.meetingTime}
          calc={outline.sessionCalc}
          onChange={(next, sessionCalc) => set({ sessions: next, sessionCalc })}
        />
      </div>

      {/* ---------- assessments ---------- */}
      <div className="card">
        <div className="card-head">
          <h3>Assessments &amp; deadlines</h3>
          <button
            className="btn small"
            onClick={() =>
              set({
                assessments: [
                  ...assessments,
                  { id: newId(), name: 'New item', kind: 'assignment', date: null, weight: null },
                ],
              })
            }
          >
            + Add
          </button>
        </div>

        <h4 className="group-title">Dated · {dated.length}</h4>
        {dated.length === 0 && <p className="hint">No dated assessments found.</p>}
        <ul className="rows">
          {dated.map((a) => (
            <AssessmentRow
              key={a.id}
              a={a}
              eff={eff.assessments.get(a.id)}
              categories={categories}
              onChange={(p) => updateIn('assessments', a.id, p)}
              onRemove={() => removeIn('assessments', a.id)}
            />
          ))}
        </ul>

        {undated.length > 0 && (
          <>
            <h4 className="group-title warn-text">
              Not scheduled · {undated.length} — add or confirm a date to plan for it
            </h4>
            <ul className="rows">
              {undated.map((a) => (
                <AssessmentRow
                  key={a.id}
                  a={a}
                  eff={eff.assessments.get(a.id)}
                  categories={categories}
                  onChange={(p) => updateIn('assessments', a.id, p)}
                  onRemove={() => removeIn('assessments', a.id)}
                />
              ))}
            </ul>
          </>
        )}
      </div>

      {/* ---------- topics ---------- */}
      <div className="card">
        <div className="card-head">
          <h3>Topics, in syllabus order · {topics.length}</h3>
          <button
            className="btn small"
            onClick={() =>
              set({
                topics: [
                  ...topics,
                  { id: newId(), title: 'New topic', reference: null, subtopics: [] },
                ],
              })
            }
          >
            + Add
          </button>
        </div>
        <ol className="rows topics">
          {topics.map((t, i) => (
            <TopicRow
              key={t.id}
              t={t}
              eff={eff.topics.get(t.id)}
              n={i + 1}
              onChange={(p) => updateIn('topics', t.id, p)}
              onRemove={() => removeIn('topics', t.id)}
              onUp={i > 0 ? () => set({ topics: move(topics, i, i - 1) }) : null}
              onDown={i < topics.length - 1 ? () => set({ topics: move(topics, i, i + 1) }) : null}
            />
          ))}
        </ol>
      </div>

      {/* ---------- grading ---------- */}
      <div className="card">
        <div className="card-head">
          <h3>Grading</h3>
          <span className={`total ${Math.abs(gradingTotal - 100) > 0.5 ? 'warn-text' : ''}`}>
            Total {gradingTotal}%
          </span>
        </div>
        <ul className="rows grading">
          {grading.map((g) => (
            <li key={g.id} className="row">
              <input
                className="grow"
                aria-label="Component"
                value={g.component}
                onChange={(e) => updateIn('grading', g.id, { component: e.target.value })}
              />
              <label className="pct">
                <input
                  type="number"
                  min="0"
                  max="100"
                  aria-label={`${g.component} weight`}
                  value={g.weight}
                  onChange={(e) => updateIn('grading', g.id, { weight: Number(e.target.value) })}
                />
                %
              </label>
              <button
                className="icon"
                aria-label="Remove"
                onClick={() => removeIn('grading', g.id)}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <button
          className="btn small"
          onClick={() =>
            set({ grading: [...grading, { id: newId(), component: 'Component', weight: 0 }] })
          }
        >
          + Add component
        </button>
      </div>

      <div className="confirm-bar">
        <button className="btn primary" onClick={onBuildPlan}>
          Looks right — build my study plan
        </button>
      </div>
    </div>
  );
}

const SUBTOPIC_SEP = ' · ';

/** Where a verified date came from — the year may be the student's. */
const yearText = (item) =>
  item.yearConfirmed ? ' · day from syllabus, year confirmed by you' : ' · found in syllabus';

/** The syllabus gave day and month but no year: the year is ours, so ask the student. */
function YearNote({ item, onChange }) {
  if (!item.yearAssumed) return null;
  return (
    <span className="pill warn">
      Year not stated in syllabus — please confirm{' '}
      <button
        className="link"
        onClick={() => onChange({ yearAssumed: false, yearConfirmed: true })}
      >
        Confirm
      </button>
    </span>
  );
}

function TopicRow({ t, eff, n, onChange, onRemove, onUp, onDown }) {
  return (
    <li className="row topic">
      <span className="num">{n}</span>
      <div className="row-main">
        <div className="row-fields">
          {t.track && <span className="pill track">{t.track}</span>}
          <input
            className="grow"
            aria-label="Topic title"
            value={t.title}
            onChange={(e) => onChange({ title: e.target.value })}
          />
          <input
            className="ref"
            aria-label="Chapter reference"
            placeholder="Ch. / section"
            value={t.reference ?? ''}
            onChange={(e) => onChange({ reference: e.target.value || null })}
          />
          <input
            type="date"
            aria-label="Date taught"
            title="Date taught"
            value={t.taughtOn ?? ''}
            onChange={(e) =>
              onChange({
                taughtOn: e.target.value || null,
                taughtOnCheck: 'user',
                yearAssumed: false,
              })
            }
          />
        </div>
        <input
          className="subtopics"
          aria-label="Subtopics"
          placeholder="Subtopics, separated by ·"
          value={(t.subtopics ?? []).join(SUBTOPIC_SEP)}
          onChange={(e) =>
            onChange({
              subtopics: e.target.value
                .split(/\s*[·;]\s*/)
                .filter((s, i, all) => s || i === all.length - 1),
            })
          }
        />
        <p className="meta">
          {t.taughtOn ? (
            <>
              <span
                className={`pill ${t.taughtOnCheck === 'verified' && !t.yearAssumed && !t.yearConfirmed ? 'ok' : ''}`}
              >
                Taught {formatDate(t.taughtOn)}
                {t.taughtOnCheck === 'verified' && yearText(t)}
                {t.taughtOnCheck === 'user' && ' · set by you'}
              </span>
              <YearNote item={t} onChange={onChange} />
            </>
          ) : eff?.via === 'session' ? (
            <SessionDate item={t} eff={eff} prefix="Taught " />
          ) : (
            <span className="pill">No class date</span>
          )}
        </p>
        {!t.taughtOn && t.suggestedTaughtOn && (
          <p className="suggest">
            AI guessed <strong>{formatDate(t.suggestedTaughtOn)}</strong>, but {t.taughtOnReason},
            so we didn&rsquo;t use it.{' '}
            <button
              className="link"
              onClick={() => onChange({ taughtOn: t.suggestedTaughtOn, taughtOnCheck: 'user' })}
            >
              Use it anyway
            </button>
          </p>
        )}
        <QuizSlot topic={t} where="outline" />
      </div>
      <div className="row-actions">
        <QuizButton topicId={t.id} where="outline" />
        <button className="icon" aria-label="Move up" disabled={!onUp} onClick={onUp}>
          ↑
        </button>
        <button className="icon" aria-label="Move down" disabled={!onDown} onClick={onDown}>
          ↓
        </button>
        <button className="icon" aria-label="Remove topic" onClick={onRemove}>
          ✕
        </button>
      </div>
    </li>
  );
}

function AssessmentRow({ a, eff, categories, onChange, onRemove }) {
  return (
    <li className={`row assessment${eff?.date ? '' : ' undated'}`}>
      <div className="row-main">
        <div className="row-fields">
          <input
            className="grow"
            aria-label="Assessment name"
            value={a.name}
            onChange={(e) => onChange({ name: e.target.value })}
          />
          <select
            aria-label="Type"
            value={a.kind}
            onChange={(e) => onChange({ kind: e.target.value })}
          >
            {KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <input
            type="date"
            aria-label="Date"
            value={a.date ?? ''}
            onChange={(e) =>
              onChange({ date: e.target.value || null, dateCheck: 'user', yearAssumed: false })
            }
          />
          <label className="pct" title="This item's own share of the grade, if it has one">
            <input
              type="number"
              min="0"
              max="100"
              placeholder="—"
              aria-label="Weight"
              value={a.weight ?? ''}
              onChange={(e) =>
                onChange({ weight: e.target.value === '' ? null : Number(e.target.value) })
              }
            />
            %
          </label>
        </div>

        <div className="row-fields secondary">
          <input
            className="grow"
            aria-label="What it covers"
            placeholder="What it covers, e.g. Chapters 1–2"
            value={a.coverage ?? ''}
            onChange={(e) => onChange({ coverage: e.target.value || null })}
          />
          <label className="inline">
            Counts toward
            <select
              aria-label="Grading category"
              value={a.gradingCategory ?? ''}
              onChange={(e) => onChange({ gradingCategory: e.target.value || null })}
            >
              <option value="">—</option>
              {[...new Set([...categories, a.gradingCategory].filter(Boolean))].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>

        <p className="meta">
          {a.date ? (
            <>
              <span
                className={`pill ${a.dateCheck === 'verified' && !a.yearAssumed && !a.yearConfirmed ? 'ok' : ''}`}
              >
                {formatDate(a.date)}
                {a.dateCheck === 'verified' && yearText(a)}
                {a.dateCheck === 'user' && ' · set by you'}
              </span>
              <YearNote item={a} onChange={onChange} />
            </>
          ) : eff?.via === 'session' ? (
            <SessionDate item={a} eff={eff} prefix="" />
          ) : (
            <span className="pill warn">
              No date{a.dateText ? ` — syllabus says “${a.dateText}”` : ' in syllabus'}
            </span>
          )}
        </p>

        {!a.date && a.suggestedDate && (
          <p className="suggest">
            AI guessed <strong>{formatDate(a.suggestedDate)}</strong>, but {a.dateCheckReason}, so
            we didn&rsquo;t use it.{' '}
            <button
              className="link"
              onClick={() => onChange({ date: a.suggestedDate, dateCheck: 'user' })}
            >
              Use it anyway
            </button>
          </p>
        )}

        {a.evidence && (
          <details className="evidence">
            <summary>Source {a.evidenceFound ? '✓' : '⚠ quote not found in PDF text'}</summary>
            <blockquote>{a.evidence}</blockquote>
          </details>
        )}
      </div>
      <div className="row-actions">
        <button className="icon" aria-label="Remove assessment" onClick={onRemove}>
          ✕
        </button>
      </div>
    </li>
  );
}

function DoubleCheck({ issues, notes }) {
  if (!issues.length && !notes.length) return null;
  return (
    <div className="card doublecheck">
      <h3>⚠ Worth double-checking</h3>
      <p className="hint">
        AI spotted places where the syllabus may disagree with itself or leave something open. The
        quotes below were found word for word in your syllabus; the reading of them is the
        AI&rsquo;s, so check with your instructor if it matters.
      </p>
      <ul className="issues">
        {issues.map((i) => (
          <li key={i.summary} className={i.kind}>
            <span className={`pill ${i.kind === 'contradiction' ? 'warn' : ''}`}>
              {i.kind === 'contradiction' ? 'Possible inconsistency' : 'Heads-up'}
            </span>{' '}
            <strong>{i.item}:</strong> {i.summary}
            <div className={`quotes n${i.quotes.length}`}>
              {i.quotes.map((q) => (
                <blockquote key={q}>“{q}”</blockquote>
              ))}
            </div>
          </li>
        ))}
        {notes.map((n) => (
          <li key={n}>
            <span className="pill">Check</span> {n}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A date that comes from the item's class session, not from its own line in the syllabus. */
function SessionDate({ item, eff, prefix }) {
  return (
    <span className={`pill ${eff.source === 'syllabus' ? 'ok' : ''}`}>
      {prefix}
      {formatDate(eff.date)} · {item.session}
      {eff.source === 'calculated' && ' · calculated from your start date'}
      {eff.source === 'syllabus' && ' · from the class schedule'}
      {eff.source === 'user' && ' · session date set or confirmed by you'}
    </span>
  );
}
function move(arr, from, to) {
  const next = arr.slice();
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}
