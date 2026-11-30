import { useRef, useState } from 'react';

const MAX_MB = 10;
const MAX_FILES = 5;

/**
 * Course notes for the whole course (optional). Quizzes are written from these; without
 * them a quiz is labelled as written from the topic name.
 */
export default function NotesUpload({ files, busy, error, rejected, onAdd, onRemove, onCancel }) {
  const input = useRef(null);
  const [localError, setLocalError] = useState(null);

  function accept(list) {
    setLocalError(null);
    const chosen = [...list];
    if (!chosen.length) return;
    if (chosen.length > MAX_FILES) return setLocalError(`Up to ${MAX_FILES} files at a time.`);
    // Good files go up; the others are named with their reason, like the server's rejections.
    const ok = [];
    const rejected = [];
    for (const f of chosen) {
      if (!(f.type === 'application/pdf' || /\.pdf$/i.test(f.name))) {
        rejected.push({ name: f.name, error: 'That file is not a PDF.' });
      } else if (f.size > MAX_MB * 1024 * 1024) {
        rejected.push({ name: f.name, error: `It is over ${MAX_MB} MB.` });
      } else ok.push(f);
    }
    onAdd(ok, rejected);
  }

  const shownError = localError ?? error;

  return (
    <div className="notes-upload card">
      <div className="notes-head">
        <div>
          <strong>Course notes</strong> <span className="hint">(optional)</span>
          <p className="hint small">
            Quizzes are written from these, and each question shows the line it came from.
          </p>
        </div>
        {busy ? (
          <span className="working inline" role="status">
            <span className="spinner" aria-hidden /> Reading notes…{' '}
            <button className="btn small" onClick={onCancel}>
              Cancel
            </button>
          </span>
        ) : (
          <button className="btn small" onClick={() => input.current?.click()}>
            + Add notes PDFs
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          aria-label="Add notes PDFs"
          onChange={(e) => {
            accept(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {files.length > 0 && (
        <ul className="notes-files">
          {files.map((f) => (
            <li key={f.name}>
              <span aria-hidden>📄</span> <strong>{f.name}</strong> · {f.pageCount}{' '}
              {f.pageCount === 1 ? 'page' : 'pages'} <span className="ok-text">✓</span>
              <button
                className="link"
                aria-label={`Remove ${f.name}`}
                onClick={() => onRemove(f.name)}
                disabled={busy}
              >
                ✕
              </button>
              {f.credit && <span className="hint small credit">{f.credit}</span>}
            </li>
          ))}
        </ul>
      )}

      {rejected?.length > 0 && (
        <ul className="notes-rejected warn-text">
          {rejected.map((r) => (
            <li key={r.name}>
              <strong>{r.name}</strong> wasn’t added: {r.error}
            </li>
          ))}
        </ul>
      )}

      {shownError && (
        <p className="alert error" role="alert">
          {shownError}
        </p>
      )}

      <p className="hint small">
        Only upload notes you&rsquo;re allowed to use. They&rsquo;re read to write quizzes and not
        stored on our server.
      </p>
    </div>
  );
}
