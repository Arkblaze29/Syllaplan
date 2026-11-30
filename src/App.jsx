import { useState } from 'react';
import Upload from './components/Upload.jsx';
import QualityBanner from './components/QualityBanner.jsx';
import OutlineEditor from './components/OutlineEditor.jsx';
import { extractDemo, extractFromFile } from './api.js';
import { usePersistentState } from './usePersistentState.js';

export default function App() {
  // { file, quality, outline, model } as returned by /api/extract
  const [result, setResult] = usePersistentState('syllaplan:extraction:v1', null);
  const [status, setStatus] = useState({ busy: false, error: null, label: '' });

  async function run(label, fn) {
    setStatus({ busy: true, error: null, label });
    try {
      setResult(await fn());
      setStatus({ busy: false, error: null, label: '' });
    } catch (err) {
      setStatus({ busy: false, error: err.message, label: '' });
    }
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
            onFile={(f) => run(`Reading ${f.name}…`, () => extractFromFile(f))}
            onDemo={() => run('Reading the demo syllabus…', extractDemo)}
          />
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
