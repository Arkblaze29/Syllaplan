import { useMemo, useState } from 'react';
import { requestQuiz } from '../api.js';
import { pickPages } from '../lib/retrieve.js';
import { pagesLabel, quizScore } from '../lib/quizState.js';
import { useQuiz } from '../quizContext.js';

const LETTERS = ['a', 'b', 'c', 'd'];

/** "Quiz me" toggle for a topic; `where` tells apart the plan item and the outline row. */
export function QuizButton({ topicId, where }) {
  const ctx = useQuiz();
  if (!ctx) return null;
  const isOpen = ctx.open?.topicId === topicId && ctx.open?.where === where;
  return (
    <button
      className="btn small quiz-btn"
      aria-expanded={isOpen}
      onClick={() => ctx.setOpen(isOpen ? null : { topicId, where })}
    >
      {isOpen ? 'Close quiz' : 'Quiz me'}
    </button>
  );
}

/** The topic's quiz panel, shown under the row whose "Quiz me" was pressed. */
export function QuizSlot({ topic, where }) {
  const ctx = useQuiz();
  if (!ctx || !topic || ctx.open?.topicId !== topic.id || ctx.open?.where !== where) return null;
  return <Quiz topic={topic} onClose={() => ctx.setOpen(null)} />;
}

function Quiz({ topic, onClose }) {
  const {
    course,
    notesPages,
    quizzes,
    saveQuiz,
    making,
    startQuiz,
    endQuiz,
    cancelQuiz,
    server,
    aiMessage,
    untilReady,
    errorText,
  } = useQuiz();
  const entry = quizzes[topic.id] ?? {};
  const busy = Boolean(making[topic.id]);
  const [error, setError] = useState(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState(entry.pasted ?? '');
  const covered = useMemo(
    () => pickPages(topic, notesPages, { pasted: entry.pasted || null }).covered,
    [topic, notesPages, entry.pasted],
  );

  async function make() {
    const ctrl = startQuiz(topic.id); // null while this topic already has a request out
    if (!ctrl) return;
    setError(null);
    try {
      await untilReady(ctrl.signal); // the free host may be waking up
      const { pages } = pickPages(topic, notesPages, { pasted: entry.pasted || null });
      const quiz = await requestQuiz(
        {
          course: { title: course?.title ?? null },
          topic: {
            title: topic.title,
            reference: topic.reference ?? null,
            subtopics: (topic.subtopics ?? []).filter(Boolean),
            track: topic.track ?? null,
          },
          excerpts: pages,
        },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      saveQuiz(topic.id, (prev) => ({
        ...quiz,
        ...(prev.pasted && { pasted: prev.pasted }),
        createdAt: new Date().toISOString(),
        answers: {},
      }));
    } catch (err) {
      if (!ctrl.signal.aborted) setError(errorText(err));
    } finally {
      endQuiz(topic.id, ctrl);
    }
  }

  const answer = (i, value) =>
    saveQuiz(topic.id, (prev) => ({ ...prev, answers: { ...prev.answers, [i]: value } }));
  const savePasted = () => {
    saveQuiz(topic.id, (prev) => ({ ...prev, pasted: pasted || undefined }));
    setPasteOpen(false);
  };

  // A quiz was made (even one that came back empty), as opposed to "not asked for yet".
  const has = Boolean(entry.createdAt) || entry.questions?.length > 0 || entry.dropped > 0;
  const count = entry.questions?.length ?? 0;
  const score = quizScore(entry);
  const checked = entry.questions?.filter((q) => q.source).length ?? 0;
  const tooFew = count === 0 || (entry.grounded && checked < 2);
  const title = [topic.title, topic.reference].filter(Boolean).join(' · ');

  return (
    <section className="quiz card" aria-label={`Quiz: ${topic.title}`}>
      <header className="quiz-head">
        <strong>Quiz · {title}</strong>
        <span className="quiz-actions">
          {has && !busy && (
            <button
              className="btn small"
              onClick={make}
              disabled={Boolean(aiMessage)}
              title="Writes a new quiz with the AI"
            >
              Regenerate (1 AI request)
            </button>
          )}
          <button className="icon" aria-label="Close quiz" onClick={onClose}>
            ✕
          </button>
        </span>
      </header>

      {has &&
        (entry.grounded ? (
          <p className="quiz-banner ok">
            Written by AI from your notes
            {entry.pages?.length ? ` (${pagesLabel(entry.pages)})` : ''}. The quoted lines are
            checked; the answers aren&rsquo;t &mdash; check anything that looks off.
          </p>
        ) : (
          <p className="quiz-banner warn">
            Written by AI from the topic name, not from your course materials &mdash; check it
            against your notes.
          </p>
        ))}

      {busy ? (
        <p className="working inline" role="status">
          <span className="spinner" aria-hidden />{' '}
          {server && server.state !== 'ready'
            ? 'Waking up the server — this can take up to a minute…'
            : 'Writing your quiz… This usually takes 5–15 seconds.'}{' '}
          <button className="btn small" onClick={() => cancelQuiz(topic.id)}>
            Cancel
          </button>
        </p>
      ) : (
        !has && (
          <div className="quiz-empty">
            <p className="hint">
              {covered
                ? 'Your notes cover this topic: the quiz will quote them.'
                : notesPages.length
                  ? 'Your notes don’t seem to cover this topic, so the quiz will be written from the topic name.'
                  : 'No notes added, so the quiz will be written from the topic name.'}{' '}
              Making a quiz uses one AI request.
            </p>
            <button className="btn primary small" onClick={make} disabled={Boolean(aiMessage)}>
              Make quiz
            </button>
          </div>
        )
      )}

      {aiMessage && !busy && <p className="alert info">{aiMessage}</p>}
      {error && error !== aiMessage && (
        <p className="alert error" role="alert">
          {error}
        </p>
      )}

      {has && entry.dropped > 0 && (
        <p className="hint">
          {entry.dropped} {entry.dropped === 1 ? 'question' : 'questions'}{' '}
          {entry.grounded ? 'couldn’t be checked against your notes' : `came back incomplete`} and{' '}
          {entry.dropped === 1 ? 'was' : 'were'} left out.
        </p>
      )}
      {has && !busy && tooFew && (
        <p className="hint warn-text">
          {count === 0
            ? 'No usable questions came back this time.'
            : `Only ${count} ${count === 1 ? 'question' : 'questions'} could be checked against your notes.`}{' '}
          Try Regenerate for a fuller quiz.
        </p>
      )}

      {has && entry.questions?.length > 0 && (
        <ol className="quiz-questions">
          {entry.questions.map((q, i) => (
            <Question
              key={`${entry.createdAt}-${i}`}
              q={q}
              n={i}
              value={entry.answers?.[i]}
              onAnswer={answer}
            />
          ))}
        </ol>
      )}

      {has && score.total > 0 && (
        <p className="quiz-score">
          Score so far: {score.correct} / {score.total}
          {score.answered < score.total && ` (${score.total - score.answered} to go)`}
        </p>
      )}

      {/* Hidden while a quiz is being made from the notes as they are now. */}
      {!busy && (
        <div className="quiz-paste">
          {pasteOpen ? (
            <>
              <label className="hint" htmlFor={`paste-${topic.id}`}>
                Paste notes for this topic (used instead of your uploaded notes):
              </label>
              <textarea
                id={`paste-${topic.id}`}
                rows={5}
                value={pasted}
                onChange={(e) => setPasted(e.target.value.slice(0, 8000))}
              />
              <button className="btn small" onClick={savePasted}>
                Save
              </button>
            </>
          ) : (
            <button className="link" onClick={() => setPasteOpen(true)}>
              {entry.pasted ? 'Edit the notes you pasted' : 'Paste notes for this topic'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Question({ q, n, value, onAnswer }) {
  const answered = value !== undefined && value !== null;
  const [shown, setShown] = useState(answered);
  const reveal = (
    <div className="quiz-reveal">
      {q.type === 'short' && (
        <p>
          <strong>Answer:</strong> {q.answer}
        </p>
      )}
      <p>{q.explanation}</p>
      {q.quote && (
        <blockquote className="quiz-quote">
          From your notes
          {q.source && q.source.file !== 'Pasted notes' ? `, p. ${q.source.page}` : ''}: &ldquo;
          {q.quote}&rdquo;
        </blockquote>
      )}
    </div>
  );

  return (
    <li className="quiz-q">
      <p className="quiz-text">
        {q.type === 'short' && <span className="hint">Short answer · </span>}
        {q.question}
      </p>
      {q.type === 'mcq' ? (
        <>
          <ul className="quiz-choices">
            {q.choices.map((c, i) => {
              const state = !answered
                ? ''
                : i === q.answerIndex
                  ? ' right'
                  : i === value
                    ? ' wrong'
                    : '';
              return (
                <li key={i}>
                  <button
                    className={`choice${state}`}
                    disabled={answered}
                    onClick={() => onAnswer(n, i)}
                  >
                    ({LETTERS[i]}) {c}
                  </button>
                </li>
              );
            })}
          </ul>
          {answered && (
            <>
              <p className={value === q.answerIndex ? 'ok-text' : 'warn-text'}>
                {value === q.answerIndex
                  ? '✓ Correct'
                  : `✗ The answer is (${LETTERS[q.answerIndex]})`}
              </p>
              {reveal}
            </>
          )}
        </>
      ) : shown ? (
        <>
          {reveal}
          {answered ? (
            <p className={value === 'got' ? 'ok-text' : 'warn-text'}>
              {value === 'got' ? '✓ You got it' : '✗ Missed it'}
            </p>
          ) : (
            <p className="quiz-mark">
              <button className="btn small" onClick={() => onAnswer(n, 'got')}>
                Got it
              </button>
              <button className="btn small" onClick={() => onAnswer(n, 'missed')}>
                Missed it
              </button>
            </p>
          )}
        </>
      ) : (
        <button className="btn small" onClick={() => setShown(true)}>
          Show answer
        </button>
      )}
    </li>
  );
}
