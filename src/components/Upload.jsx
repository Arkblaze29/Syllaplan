import { useRef, useState } from 'react';

const MAX_MB = 10;

export default function Upload({ busy, busyLabel, error, file, onFile, onDemo, onCancel }) {
  const input = useRef(null);
  const [drag, setDrag] = useState(false);
  const [localError, setLocalError] = useState(null);

  function accept(f) {
    setLocalError(null);
    if (!f) return;
    const looksPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (!looksPdf) return setLocalError(`“${f.name}” is not a PDF. Please choose a .pdf file.`);
    if (f.size > MAX_MB * 1024 * 1024) return setLocalError(`That PDF is over ${MAX_MB} MB.`);
    onFile(f);
  }

  const shownError = localError ?? error;

  return (
    <div className="upload">
      <div
        className={`dropzone${drag ? ' drag' : ''}${busy ? ' busy' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (!busy) accept(e.dataTransfer.files[0]);
        }}
      >
        {busy ? (
          <div className="working" role="status">
            <span className="spinner" aria-hidden />
            <div>
              <strong>{busyLabel}</strong>
              <p className="hint">
                Extracting text, then asking AI to find topics, assessments and dates. This usually
                takes 10–30 seconds.
              </p>
            </div>
            <button className="btn small" onClick={onCancel}>
              Cancel
            </button>
          </div>
        ) : (
          <>
            <p className="drop-title">Drop a syllabus PDF here</p>
            <p className="hint">or</p>
            <div className="actions">
              <button className="btn primary" onClick={() => input.current?.click()}>
                Choose a PDF
              </button>
              <button className="btn" onClick={onDemo}>
                Try the demo syllabus
              </button>
            </div>
            <p className="hint small">
              Demo: Linear Algebra (UIC2303-11), Yonsei Winter Abroad 2026. PDFs up to {MAX_MB} MB
              with selectable text.
            </p>
          </>
        )}
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            accept(e.target.files[0]);
            e.target.value = '';
          }}
        />
      </div>

      {shownError && (
        <p className="alert error" role="alert">
          {shownError}
        </p>
      )}

      {file && !busy && (
        <p className="file-chip">
          <span aria-hidden>📄</span> <strong>{file.name}</strong> · {file.pageCount}{' '}
          {file.pageCount === 1 ? 'page' : 'pages'}
        </p>
      )}
    </div>
  );
}
