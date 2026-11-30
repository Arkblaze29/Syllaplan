import { useRef, useState } from 'react';
import Upload from './components/Upload.jsx';
import QualityBanner from './components/QualityBanner.jsx';
import OutlineEditor from './components/OutlineEditor.jsx';
import { extractFromFile } from './api.js';
import { usePersistentState } from './usePersistentState.js';

export default function App() {
  // { file, quality, outline, model, sample? } as returned by /api/extract
  const [result, setResult] = usePersistentState('syllaplan:extraction:v2', null);
  const [status, setStatus] = useState({ busy: false, error: null, label: '' });
  const inflight = useRef(null);

  async function upload(file) {
    const ctrl = new AbortController();
    inflight.current = ctrl;
    setStatus({ busy: true, error: null, label: `Reading ${file.name}…` });
    try {
      setResult(await extractFromFile(file, ctrl.signal));
      setStatus({ busy: false, error: null, label: '' });
    } catch (err) {
      setStatus({ busy: false, error: ctrl.signal.aborted ? null : err.message, label: '' });
    } finally {
      inflight.current = null;
    }
  }

  // The built-in demo is a saved, reviewed extraction: instant, and no AI quota used.
  async function loadDemo() {
    const { default: demo } = await import('../demo/extraction.json');
    setResult(structuredClone(demo));
    setStatus({ busy: false, error: null, label: '' });
  }

  const setOutline = (outline) => setResult((r) => ({ ...r, outline }));

  return (
    <div className="page">
      <header className="masthead">
        <div className="brand">
          <span className="logo" aria-hidden>
            📘
          </span>
          <div>
            <h1>Syllaplan</h1>
            <p className="tagline">
              Your syllabus, turned into a study plan you&rsquo;ll actually follow.
            </p>
          </div>
        </div>
        {result && (
          <button className="btn ghost" onClick={() => setResult(null)} disabled={status.busy}>
            Start over
          </button>
        )}
      </header>

      <main>
        <section className="section" aria-labelledby="s1">
          <h2 id="s1">
            <span className="step">1</span> Upload your syllabus
          </h2>
          <Upload
            busy={status.busy}
            busyLabel={status.label}
            error={status.error}
            file={result?.file}
            onFile={upload}
            onDemo={loadDemo}
            onCancel={() => inflight.current?.abort()}
          />
          {result?.sample && (
            <p className="alert info small">
              <strong>Sample result.</strong> This is a saved AI extraction of the demo syllabus,
              shown instantly so you don&rsquo;t have to wait. Upload your own PDF to see the AI
              read it live.
            </p>
          )}
          {result?.quality && <QualityBanner quality={result.quality} />}
        </section>

        {result?.outline && (
          <section className="section" aria-labelledby="s2">
            <h2 id="s2">
              <span className="step">2</span> Check what we found
            </h2>
            <p className="lede">
              AI read your syllabus and pulled out the course structure below. Fix anything it got
              wrong before you build a plan — only dated items will be scheduled.
            </p>
            <OutlineEditor outline={result.outline} onChange={setOutline} />
          </section>
        )}

        {result?.outline && (
          <section className="section muted-section" aria-labelledby="s3">
            <h2 id="s3">
              <span className="step">3</span> Study plan &amp; quizzes
            </h2>
            <p className="lede">Coming in milestone 2.</p>
          </section>
        )}
      </main>

      <footer className="footer">
        Your syllabus is processed by Google Gemini to extract its structure and is not stored on
        our server. Everything you edit stays in this browser.
      </footer>
    </div>
  );
}
