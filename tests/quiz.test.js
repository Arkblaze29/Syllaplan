import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkQuizRequest, verifyQuiz } from '../server/lib/quiz.js';

const excerpts = [
  {
    file: 'notes.pdf',
    page: 12,
    text: 'A set of vectors is linearly independent if the only linear combination equal to zero is the trivial one.',
  },
  {
    file: 'notes.pdf',
    page: 13,
    text: 'An LU factorization of a matrix A writes A as the product of a lower triangular matrix L and an upper triangular matrix U.',
  },
];

const mcq = (over = {}) => ({
  type: 'mcq',
  question: 'What does an LU factorization write A as?',
  choices: ['L times U', 'U times L', 'A transpose', 'The identity'],
  answerIndex: 0,
  answer: 'L times U',
  explanation: 'L is lower triangular and U is upper triangular.',
  quote: 'writes A as the product of a lower triangular matrix L',
  ...over,
});
const short = (over = {}) => ({
  type: 'short',
  question: 'When is a set of vectors linearly independent?',
  answer: 'When only the trivial combination gives zero.',
  explanation: 'That is the definition.',
  quote: 'the only linear combination equal to zero is the trivial one',
  ...over,
});

test('a real quote is kept and records its page', () => {
  const out = verifyQuiz(
    {
      task: 'Redo the LU examples',
      questions: [mcq({ quote: '  An LU FACTORIZATION of a   matrix A  ' }), short()],
    },
    excerpts,
  );
  assert.equal(out.grounded, true);
  assert.equal(out.questions.length, 2);
  assert.deepEqual(out.questions[0].source, { file: 'notes.pdf', page: 13 });
  assert.deepEqual(out.questions[1].source, { file: 'notes.pdf', page: 12 });
  assert.deepEqual(out.pages, [
    { file: 'notes.pdf', page: 12 },
    { file: 'notes.pdf', page: 13 },
  ]);
  assert.equal(out.dropped, 0);
});

test('made-up, stitched or ellipsis quotes are dropped and counted', () => {
  const out = verifyQuiz(
    {
      task: null,
      questions: [
        mcq({ quote: 'LU factorization is always unique for every matrix' }),
        mcq({ quote: 'the trivial one. An LU factorization of a matrix' }),
        short({ quote: 'linearly independent if … the trivial one' }),
      ],
    },
    excerpts,
  );
  assert.equal(out.questions.length, 0);
  assert.equal(out.dropped, 3);
  assert.equal(out.grounded, true);
});

test('malformed multiple choice is dropped', () => {
  const out = verifyQuiz(
    {
      questions: [
        mcq({ choices: ['a', 'b', 'c'] }),
        mcq({ choices: ['a', 'a', 'b', 'c'] }),
        mcq({ answerIndex: 4 }),
        mcq({ choices: ['a', '', 'b', 'c'] }),
        short({ answer: '  ' }),
      ],
    },
    excerpts,
  );
  assert.equal(out.questions.length, 0);
  assert.equal(out.dropped, 5);
});

test('at most 5 questions', () => {
  const out = verifyQuiz({ questions: Array.from({ length: 7 }, () => short()) }, excerpts);
  assert.equal(out.questions.length, 5);
  // Extra questions past the cap are not failures, so they are not "dropped".
  assert.equal(out.dropped, 0);
});

test('topic-name mode needs no quote', () => {
  const out = verifyQuiz({ questions: [mcq({ quote: '' }), short({ quote: null })] }, []);
  assert.equal(out.grounded, false);
  assert.equal(out.questions.length, 2);
  assert.ok(out.questions.every((q) => q.quote === null && q.source === null));
  assert.deepEqual(out.pages, []);
});

test('task line: trimmed, ≤ 120 chars, never dated', () => {
  const task = (t) => verifyQuiz({ task: t, questions: [short()] }, excerpts).task;
  assert.equal(task('  Redo the 3.4 examples  '), 'Redo the 3.4 examples');
  assert.equal(task('Review by 28 Dec'), null);
  assert.equal(task('Finish the problems by 12/28'), null);
  assert.equal(task('Before Monday, redo 2.1'), null);
  const long = task(`Work through ${'every worked example carefully '.repeat(8)}`);
  assert.ok(long.length <= 120);
  assert.ok(!long.endsWith(' '));
  assert.match(long, /…$/);
  assert.equal(task(''), null);
});

test('a quote must be at least 5 words', () => {
  const out = verifyQuiz(
    { questions: [mcq({ quote: 'lower triangular matrix' }), short()] },
    excerpts,
  );
  assert.equal(out.questions.length, 1);
  assert.equal(out.dropped, 1);
});

test('bad request shapes are rejected', () => {
  const ok = { course: { title: 'Linear Algebra' }, topic: { title: 'LU' }, excerpts };
  assert.doesNotThrow(() => checkQuizRequest(ok));
  for (const bad of [
    { ...ok, topic: {} },
    { ...ok, excerpts: Array.from({ length: 31 }, () => excerpts[0]) },
    { ...ok, excerpts: [{ file: 'n', page: 1, text: 'x'.repeat(8001) }] },
    { ...ok, excerpts: 'nope' },
    { ...ok, topic: { title: 'LU', subtopics: 'LU, QR' } },
    { ...ok, topic: { title: 'LU', subtopics: ['LU', 3] } },
    { ...ok, topic: { title: 'LU', reference: 12 } },
    { ...ok, topic: { title: 'LU', track: ['MATLAB'] } },
  ]) {
    assert.throws(
      () => checkQuizRequest(bad),
      (err) => err.status === 400,
    );
  }
});

test('demo quizzes: every demo topic has one; maths topics grounded with sourced quotes; MATLAB topics not grounded', async () => {
  const { readFile } = await import('node:fs/promises');
  const { pickPages } = await import('../src/lib/retrieve.js');
  const json = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
  const notes = await json('../demo/notes.json');
  const { outline } = await json('../demo/extraction.json');
  const quizzes = await json('../demo/quizzes.json');
  assert.deepEqual(Object.keys(quizzes).sort(), outline.topics.map((t) => t.id).sort());
  for (const t of outline.topics) {
    const saved = quizzes[t.id];
    assert.ok(saved.questions.length >= 3, t.title);
    assert.equal(saved.grounded, !t.track, t.title);
    assert.deepEqual(saved.answers, {});
    // Re-check every saved question against the pages the app would pick today.
    const { pages } = pickPages(t, notes.pages);
    const again = verifyQuiz({ task: saved.task, questions: saved.questions }, pages);
    assert.equal(again.questions.length, saved.questions.length, t.title);
    assert.deepEqual(
      again.questions.map((q) => q.source),
      saved.questions.map((q) => q.source),
      t.title,
    );
    if (saved.grounded)
      assert.ok(
        saved.questions.every((q) => q.quote && q.source),
        t.title,
      );
  }
});

test('a quote that changes maths symbols is not accepted', () => {
  const page = [
    {
      file: 'n.pdf',
      page: 1,
      text: 'For this calculation, 2³ equals eight, as shown in the worked example.',
    },
  ];
  const out = verifyQuiz(
    { questions: [short({ quote: 'For this calculation, 23 equals eight' })] },
    page,
  );
  assert.equal(out.questions.length, 0);
  const ok = verifyQuiz(
    { questions: [short({ quote: 'For this calculation, 2³ equals eight' })] },
    page,
  );
  assert.equal(ok.questions.length, 1);
  // PDF ligatures still match plain letters.
  const lig = [{ file: 'n.pdf', page: 2, text: 'The ﬁrst deﬁnition of a basis is given here.' }];
  const l = verifyQuiz({ questions: [short({ quote: 'The first definition of a basis' })] }, lig);
  assert.equal(l.questions.length, 1);
});

test('task line: ISO, dotted dates and short weekdays are dropped', () => {
  const task = (t) => verifyQuiz({ task: t, questions: [] }, []).task;
  assert.equal(task('Review on Tue'), null);
  assert.equal(task('Review on Thurs.'), null);
  assert.equal(task('Finish by 2026-12-28'), null);
  assert.equal(task('Finish by 28.12.2026'), null);
  assert.equal(task('Redo examples 3.4 and 3.5'), 'Redo examples 3.4 and 3.5');
});
