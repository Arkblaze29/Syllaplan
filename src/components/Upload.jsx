import { useRef, useState } from 'react';

const MAX_MB = 10;

export default function Upload({
  busy,
  busyLabel,
  timed,
  aiMessage,
  error,
  file,
  compact = false,
  onFile,
  onDemo,
  onCancel,
}) {
  const input = useRef(null);
  const [drag, setDrag] = useState(false);
  const [localError, setLocalError] = useState(null);

  function accept(f) {
    setLocalError(null);
    if (!f || aiMessage) return;
    const looksPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (!looksPdf) return setLocalError(`“${f.name}” is not a PDF. Please choose a .pdf file.`);
    if (f.size > MAX_MB * 1024 * 1024) return setLocalError(`That PDF is over ${MAX_MB} MB.`);
    onFile(f);
  }

  // A quota refusal is already explained by the box itself.
  const shownError = localError ?? (error === aiMessage ? null : error);

  return (
    <div className="upload">
      <div
        className={`dropzone${drag ? ' drag' : ''}${busy ? ' busy' : ''}${compact ? ' compact' : ''}`}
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
              {timed && <p className="hint">This usually takes about 10 seconds.</p>}
            </div>
            <button className="btn small" onClick={onCancel}>
              Cancel
            </button>
          </div>
        ) : compact && !aiMessage ? (
          // A result is showing: one row, so the result isn't pushed below the fold.
          <div className="compact-row">
            <span className="hint">Drop another syllabus PDF here, or</span>
            <div className="actions">
              <button className="btn small primary" onClick={() => input.current?.click()}>
                Choose a PDF
              </button>
              <button className="btn small" onClick={onDemo}>
                Try the demo syllabus
              </button>
            </div>
          </div>
        ) : (
          <>
            {aiMessage ? (
              <p className="alert info">{aiMessage}</p>
            ) : (
              <>
                <p className="drop-title">Drop a syllabus PDF here</p>
                <p className="hint">or</p>
              </>
            )}
            <div className="actions">
              {!aiMessage && (
                <button className="btn primary" onClick={() => input.current?.click()}>
                  Choose a PDF
                </button>
              )}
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
