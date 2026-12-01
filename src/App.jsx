import { useEffect, useRef, useState } from 'react';
import Upload from './components/Upload.jsx';
import QualityBanner from './components/QualityBanner.jsx';
import OutlineEditor from './components/OutlineEditor.jsx';
import StudyPlan from './components/StudyPlan.jsx';
import NotesUpload from './components/NotesUpload.jsx';
import { extractFromFile, uploadNotes } from './api.js';
import { clearNotes, loadPages, removeFile, savePages } from './notesStore.js';
import { QuizContext } from './quizContext.js';
import { liveQuizzes } from './lib/quizState.js';
import { usePersistentState } from './usePersistentState.js';
import { useServer } from './useServer.js';
import ServerBanner from './components/ServerBanner.jsx';
import HowItWorks from './components/HowItWorks.jsx';
import { aiUnavailableMessage, WAKING_MESSAGE } from './lib/serverWake.js';
import { uploadStage } from './lib/uploadStages.js';

const DEMO_NOTES_CREDIT =
  'Demo notes: Ken Kuttler, A First Course in Linear Algebra (Lyryx), CC BY 4.0.';
const now = () => Date.now();
const PLAN_DEFAULTS = { shown: false, from: null, studyDays: [0, 1, 2, 3, 4, 5, 6], maxPerDay: 2 };

export default function App() {
  // { file, quality, outline, model, sample? } as returned by /api/extract
  const [result, setResult] = usePersistentState('syllaplan:extraction:v2', null);
  const [status, setStatus] = useState({ busy: false, error: null, label: '', startedAt: null });
  const inflight = useRef(null);
  const server = useServer();
  // The demo site's shared AI quota is used up: say so up front instead of after an upload.
  const aiMessage = aiUnavailableMessage(server.health, now());

  /** A refusal from the demo site's quota: show it with the local reset time, update the page. */
  function errorText(err) {
    if (!err.resetsAt) return err.message;
    // Shown through the page-wide "used up" state (it expires at the reset time), not as a
    // one-off error that would linger after the reset.
    server.markUnavailable(err.resetsAt);
    server.refresh();
    return null;
  }

  async function upload(file) {
    const ctrl = new AbortController();
    inflight.current = ctrl;
    setStatus({ busy: true, error: null, label: uploadStage(0), startedAt: null });
    try {
      await untilReady(ctrl.signal);
      const startedAt = now();
      setStatus((st) => ({ ...st, label: uploadStage(0), startedAt }));
      showResult(await extractFromFile(file, ctrl.signal));
      setStatus({ busy: false, error: null, label: '', startedAt: null });
    } catch (err) {
      setStatus({
        busy: false,
        error: ctrl.signal.aborted ? null : errorText(err),
        label: '',
        startedAt: null,
      });
    } finally {
      inflight.current = null;
    }
  }

  /** Wait for the server to be awake; Cancel (the signal) stops the wait at once. */
  function untilReady(signal) {
    return Promise.race([
      server.ready(),
      new Promise((_, reject) => {
        if (signal.aborted) reject(new Error('Cancelled.'));
        signal.addEventListener('abort', () => reject(new Error('Cancelled.')), { once: true });
      }),
    ]);
  }

  // The upload's message follows its timed stages while it runs.
  useEffect(() => {
    if (!status.busy || !status.startedAt) return;
    const timer = setInterval(
      () =>
        setStatus((st) =>
          st.startedAt ? { ...st, label: uploadStage(now() - st.startedAt) } : st,
        ),
      500,
    );
    return () => clearInterval(timer);
  }, [status.busy, status.startedAt]);

  // The built-in demo is a saved, reviewed extraction with openly licensed notes and
  // pre-made quizzes: instant, and no AI quota used. Each file loads only when asked for.
  async function loadDemo() {
    const [{ default: demo }, { default: notes }, { default: quizzes }] = await Promise.all([
      import('../demo/extraction.json'),
      import('../demo/notes.json'),
      import('../demo/quizzes.json'),
    ]);
    showResult(structuredClone(demo), {
      files: notes.files.map((f) => ({ ...f, credit: DEMO_NOTES_CREDIT })),
      pages: notes.pages,
      quizzes: structuredClone(quizzes),
    });
    setStatus({ busy: false, error: null, label: '', startedAt: null });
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
  // ---- Course notes (pages in IndexedDB, file list in localStorage) and saved quizzes.
  const [notesFiles, setNotesFiles] = usePersistentState('syllaplan:notes:v1', []);
  const [notesPages, setNotesPages] = useState([]);
  const [quizzes, setQuizzes] = usePersistentState('syllaplan:quizzes:v1', {});
  const [notesStatus, setNotesStatus] = useState({ busy: false, error: null, rejected: [] });
  const notesInflight = useRef(null);
  // Bumped whenever the course changes (new syllabus, demo, Start over). Every async notes
  // step re-checks it after each wait, so older work never writes into the new course.
  const notesGen = useRef(0);
  useEffect(() => {
    const gen = notesGen.current;
    loadPages()
      .then((pages) => gen === notesGen.current && setNotesPages(pages))
      .catch(() => setNotesStatus((s) => ({ ...s, error: 'Saved notes could not be loaded.' })));
  }, []);

  /** `localRejected`: files the browser already turned down, shown with the server's. */
  async function addNotes(files, localRejected = []) {
    if (!files.length) {
      setNotesStatus({ busy: false, error: null, rejected: localRejected });
      return;
    }
    const gen = notesGen.current;
    const current = () => gen === notesGen.current;
    const ctrl = new AbortController();
    notesInflight.current = ctrl;
    setNotesStatus({ busy: true, error: null, rejected: localRejected });
    try {
      await untilReady(ctrl.signal); // the free host may be waking up
      const out = await uploadNotes(files, ctrl.signal);
      // Once the server has answered, Cancel no longer applies: the notes are saved. Only a
      // course change stops it. A file uploaded again replaces its earlier copy.
      const names = new Set(out.files.map((f) => f.name));
      for (const name of names) {
        if (!current()) return;
        await removeFile(name);
      }
      if (!current()) return;
      await savePages(out.pages);
      if (!current()) return;
      setNotesPages((prev) => [...prev.filter((p) => !names.has(p.file)), ...out.pages]);
      setNotesFiles((prev) => [...prev.filter((f) => !names.has(f.name)), ...out.files]);
      setNotesStatus({ busy: false, error: null, rejected: [...localRejected, ...out.rejected] });
    } catch (err) {
      if (!current()) return;
      setNotesStatus({
        busy: false,
        error: ctrl.signal.aborted ? null : err.message,
        rejected: localRejected,
      });
    } finally {
      if (notesInflight.current === ctrl) notesInflight.current = null;
    }
  }
  async function removeNotes(name) {
    await removeFile(name);
    setNotesPages((prev) => prev.filter((p) => p.file !== name));
    setNotesFiles((prev) => prev.filter((f) => f.name !== name));
  }
  /** Notes and quizzes belong to one syllabus. */
  // Quiz requests in flight, per topic: closing a panel, or opening the same topic from the
  // plan and the outline, can't start a second request; the reply is saved either way.
  const quizInflight = useRef(new Map());
  const [making, setMaking] = useState({});
  const markMaking = (topicId, on) =>
    setMaking((m) => {
      const next = { ...m };
      if (on) next[topicId] = true;
      else delete next[topicId];
      return next;
    });

  function resetNotes(next = { files: [], pages: [], quizzes: {} }) {
    const gen = ++notesGen.current;
    notesInflight.current?.abort();
    for (const ctrl of quizInflight.current.values()) ctrl.abort();
    quizInflight.current.clear();
    setMaking({});
    // What the student sees changes at once; storage catches up behind it.
    setNotesPages(next.pages);
    setNotesFiles(next.files);
    setQuizzes(next.quizzes);
    setNotesStatus({ busy: false, error: null, rejected: [] });
    (async () => {
      try {
        await clearNotes();
        if (gen !== notesGen.current) return; // a newer course took over
        if (next.pages.length) await savePages(next.pages);
      } catch {
        // Still usable for this visit; only keeping the notes across reloads failed.
        if (gen === notesGen.current && next.pages.length) {
          setNotesStatus((st) => ({
            ...st,
            error: 'This browser wouldn’t store the notes, so they’ll be gone after a reload.',
          }));
        }
      }
    })();
  }

  const [openQuiz, setOpenQuiz] = useState(null);
  const quizCtx = {
    course: result?.outline?.course ?? null,
    notesPages,
    quizzes: liveQuizzes(quizzes, result?.outline?.topics),
    // `entry` may be an updater (prev => next), so a late reply merges with what is saved now.
    saveQuiz: (topicId, entry) =>
      setQuizzes((q) => {
        const next = { ...q };
        const value = typeof entry === 'function' ? entry(q[topicId] ?? {}) : entry;
        if (value) next[topicId] = value;
        else delete next[topicId];
        return next;
      }),
    making,
    startQuiz: (topicId) => {
      if (quizInflight.current.has(topicId)) return null;
      const ctrl = new AbortController();
      quizInflight.current.set(topicId, ctrl);
      markMaking(topicId, true);
      return ctrl;
    },
    endQuiz: (topicId, ctrl) => {
      if (quizInflight.current.get(topicId) !== ctrl) return;
      quizInflight.current.delete(topicId);
      markMaking(topicId, false);
    },
    cancelQuiz: (topicId) => quizInflight.current.get(topicId)?.abort(),
    open: openQuiz,
    setOpen: setOpenQuiz,
    server,
    aiMessage,
    untilReady,
    errorText,
  };

  /** A new syllabus: its own outline UI state, and a plan that starts from scratch. */
  function showResult(next, notes) {
    setResult({ ...next, loadedAt: Date.now() });
    setPlan((p) => ({ ...p, shown: false, from: null }));
    setDone({});
    resetNotes(notes);
    setOpenQuiz(null);
  }
  function startOver() {
    setResult(null);
    setPlan(PLAN_DEFAULTS);
    setDone({});
    resetNotes();
    setOpenQuiz(null);
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <h1 className="wordmark">Syllaplan</h1>
          <p className="tagline">
            Your syllabus, turned into a study plan you&rsquo;ll actually follow.
          </p>
          {result && (
            <button className="btn ghost small" onClick={startOver} disabled={status.busy}>
              Start over
            </button>
          )}
        </div>
      </header>
      <ServerBanner state={server.state} />

      <div className={`page${result ? '' : ' landing'}`}>
        <QuizContext.Provider value={quizCtx}>
          <main>
            <section className="section" aria-labelledby={result ? 's1' : undefined}>
              {result && (
                <h2 id="s1">
                  <span className="step">1</span> Upload your syllabus
                </h2>
              )}
              <Upload
                busy={status.busy}
                busyLabel={
                  !status.startedAt && server.state !== 'ready' && server.state !== 'checking'
                    ? WAKING_MESSAGE
                    : status.label
                }
                timed={Boolean(status.startedAt)}
                aiMessage={aiMessage}
                error={status.error}
                file={result?.file}
                compact={Boolean(result)}
                onFile={upload}
                onDemo={loadDemo}
                onCancel={() => inflight.current?.abort()}
              />
              {result?.sample && (
                <p className="alert info small">
                  <strong>Sample result.</strong> This is a saved AI extraction of the demo
                  syllabus, checked by the same rules as a live upload and reviewed by hand, shown
                  instantly so you don&rsquo;t have to wait. Upload your own PDF to see the AI read
                  it live.
                </p>
              )}
              {result?.quality && <QualityBanner quality={result.quality} />}
              {result?.outline && (
                <NotesUpload
                  files={notesFiles}
                  busy={notesStatus.busy}
                  error={notesStatus.error}
                  rejected={notesStatus.rejected}
                  onAdd={addNotes}
                  onRemove={removeNotes}
                  onCancel={() => notesInflight.current?.abort()}
                />
              )}
              {!result && <HowItWorks />}
            </section>

            {result?.outline && (
              <section className="section" aria-labelledby="s2">
                <h2 id="s2">
                  <span className="step">2</span> Check what we found
                </h2>
                <p className="lede">
                  AI read your syllabus and pulled out the course structure below. Fix anything it
                  got wrong before you build a plan — only dated items will be scheduled.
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
                      Study each topic on the day it&rsquo;s taught, review before every quiz and
                      exam. Edit the outline above and the plan follows.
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
        </QuizContext.Provider>

        <footer className="footer">
          Your syllabus is processed by Google Gemini to extract its structure and is not stored on
          our server. Everything you edit stays in this browser.
        </footer>
      </div>
    </>
  );
}
