import { formatDate } from '../dates.js';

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

export default function OutlineEditor({ outline, onChange }) {
  const set = (patch) => onChange({ ...outline, ...patch });
  const { course, topics, assessments, grading, sessions, notes } = outline;

  const updateIn = (key, id, patch) =>
    set({ [key]: outline[key].map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  const removeIn = (key, id) => set({ [key]: outline[key].filter((x) => x.id !== id) });

  const dated = assessments.filter((a) => a.date).sort((a, b) => a.date.localeCompare(b.date));
  const undated = assessments.filter((a) => !a.date);
  const gradingTotal = grading.reduce((s, g) => s + (Number(g.weight) || 0), 0);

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
        <SessionsSummary sessions={sessions} />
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
              onChange={(p) => updateIn('assessments', a.id, p)}
              onRemove={() => removeIn('assessments', a.id)}
            />
          ))}
        </ul>

        {undated.length > 0 && (
          <>
            <h4 className="group-title warn-text">
              Undated · {undated.length} — not scheduled until you add a date
            </h4>
            <ul className="rows">
              {undated.map((a) => (
                <AssessmentRow
                  key={a.id}
                  a={a}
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
            <li key={t.id} className="row">
              <span className="num">{i + 1}</span>
              <div className="row-main">
                <div className="row-fields">
                  <input
                    className="grow"
                    aria-label="Topic title"
                    value={t.title}
                    onChange={(e) => updateIn('topics', t.id, { title: e.target.value })}
                  />
                  <input
                    className="ref"
                    aria-label="Chapter reference"
                    placeholder="Ch. / section"
                    value={t.reference ?? ''}
                    onChange={(e) =>
                      updateIn('topics', t.id, { reference: e.target.value || null })
                    }
                  />
                </div>
                {(t.subtopics?.length > 0 || t.taughtOn) && (
                  <p className="meta">
                    {t.taughtOn && <span className="pill">Taught {formatDate(t.taughtOn)}</span>}
                    {t.subtopics?.join(' · ')}
                  </p>
                )}
              </div>
              <div className="row-actions">
                <button
                  className="icon"
                  aria-label="Move up"
                  disabled={i === 0}
                  onClick={() => set({ topics: move(topics, i, i - 1) })}
                >
                  ↑
                </button>
                <button
                  className="icon"
                  aria-label="Move down"
                  disabled={i === topics.length - 1}
                  onClick={() => set({ topics: move(topics, i, i + 1) })}
                >
                  ↓
                </button>
                <button
                  className="icon"
                  aria-label="Remove topic"
                  onClick={() => removeIn('topics', t.id)}
                >
                  ✕
                </button>
              </div>
            </li>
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
        <button className="btn primary" disabled title="Study plan arrives in milestone 2">
          Looks right — build my study plan
        </button>
      </div>
    </div>
  );
}

function AssessmentRow({ a, onChange, onRemove }) {
  return (
    <li className={`row assessment${a.date ? '' : ' undated'}`}>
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
            onChange={(e) => onChange({ date: e.target.value || null, dateCheck: 'user' })}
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

        <p className="meta">
          {a.date ? (
            <span className={`pill ${a.dateCheck === 'verified' ? 'ok' : ''}`}>
              {formatDate(a.date)}
              {a.dateCheck === 'verified' && ' · found in syllabus'}
              {a.dateCheck === 'user' && ' · set by you'}
            </span>
          ) : (
            <span className="pill warn">
              No date{a.dateText ? ` — syllabus says “${a.dateText}”` : ' in syllabus'}
            </span>
          )}
          {a.gradingCategory && <span className="pill">Counts toward {a.gradingCategory}</span>}
          {a.coverage && <span>{a.coverage}</span>}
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
        The syllabus disagrees with itself here, or leaves something open. Each point quotes the
        syllabus word for word — ask your instructor if it matters.
      </p>
      <ul className="issues">
        {issues.map((i) => (
          <li key={i.summary} className={i.kind}>
            <span className={`pill ${i.kind === 'contradiction' ? 'warn' : ''}`}>
              {i.kind === 'contradiction' ? 'Contradiction' : 'Heads-up'}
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

function SessionsSummary({ sessions }) {
  if (!sessions?.length) return null;
  const dates = sessions.map((s) => s.date).filter(Boolean);
  return (
    <details className="sessions">
      <summary>
        {sessions.length} class sessions
        {dates.length > 0 && ` · ${formatDate(dates[0])} – ${formatDate(dates.at(-1))}`}
      </summary>
      <ul className="session-list">
        {sessions.map((s, i) => (
          <li key={i}>
            <span>{s.label}</span> {s.date ? formatDate(s.date) : <em>no date</em>}
          </li>
        ))}
      </ul>
    </details>
  );
}

function move(arr, from, to) {
  const next = arr.slice();
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}
