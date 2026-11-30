import { useRef, useState } from 'react';
import Upload from './components/Upload.jsx';
import QualityBanner from './components/QualityBanner.jsx';
import OutlineEditor from './components/OutlineEditor.jsx';
import StudyPlan from './components/StudyPlan.jsx';
import { extractFromFile } from './api.js';
import { usePersistentState } from './usePersistentState.js';

const PLAN_DEFAULTS = { shown: false, from: null, studyDays: [0, 1, 2, 3, 4, 5, 6], maxPerDay: 2 };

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
      showResult(await extractFromFile(file, ctrl.signal));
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
    showResult(structuredClone(demo));
    setStatus({ busy: false, error: null, label: '' });
  }

  const setOutline = (outline) => setResult((r) => ({ ...r, outline }));

  const [plan, setPlan] = usePersistentState('syllaplan:plan:v1', PLAN_DEFAULTS);
  const [done, setDone] = usePersistentState('syllaplan:done:v1', {});
  const planSection = useRef(null);
  const onSettings = (patch) => setPlan((p) => ({ ...p, ...patch }));
  function buildPlan() {
    onSettings({ shown: true });
    requestAnimationFrame(() => planSection.current?.scrollIntoView({ behavior: 'smooth' }));
  }
  /** A new syllabus: its own outline UI state, and a plan that starts from scratch. */
  function showResult(next) {
    setResult({ ...next, loadedAt: Date.now() });
    setPlan((p) => ({ ...p, shown: false, from: null }));
    setDone({});
  }
  function startOver() {
    setResult(null);
    setPlan(PLAN_DEFAULTS);
    setDone({});
  }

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
          <button className="btn ghost" onClick={startOver} disabled={status.busy}>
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
            <OutlineEditor
              key={result.loadedAt ?? 'saved'}
              outline={result.outline}
              onChange={setOutline}
              onBuildPlan={buildPlan}
            />
          </section>
        )}

        {result?.outline && (
          <section
            className={`section${plan.shown ? '' : ' muted-section'}`}
            aria-labelledby="s3"
            ref={planSection}
          >
            <h2 id="s3">
              <span className="step">3</span> Your study plan
            </h2>
            {plan.shown ? (
              <>
                <p className="lede">
                  Study each topic on the day it&rsquo;s taught, review before every quiz and exam.
                  Edit the outline above and the plan follows.
                </p>
                <StudyPlan
                  outline={result.outline}
                  settings={plan}
                  onSettings={onSettings}
                  done={done}
                  onToggleDone={(key) => setDone((d) => ({ ...d, [key]: !d[key] }))}
                />
              </>
            ) : (
              <p className="lede">Check the outline above, then build your plan.</p>
            )}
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
