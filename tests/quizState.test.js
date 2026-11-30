import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveQuizzes, pagesLabel, quizScore } from '../src/lib/quizState.js';

const quiz = (answers = {}) => ({
  grounded: true,
  questions: [
    { type: 'mcq', choices: ['a', 'b', 'c', 'd'], answerIndex: 1 },
    { type: 'mcq', choices: ['a', 'b', 'c', 'd'], answerIndex: 2 },
    { type: 'short', answer: 'x' },
  ],
  answers,
});

test('quizScore counts answered and correct', () => {
  assert.deepEqual(quizScore(quiz({ 0: 1, 1: 0, 2: 'got' })), {
    answered: 3,
    correct: 2,
    total: 3,
  });
  assert.deepEqual(quizScore(quiz()), { answered: 0, correct: 0, total: 3 });
  assert.deepEqual(quizScore(quiz({ 2: 'missed' })), { answered: 1, correct: 0, total: 3 });
  assert.deepEqual(quizScore(null), { answered: 0, correct: 0, total: 0 });
});

test('liveQuizzes drops quizzes for topics that no longer exist', () => {
  const q = { a: quiz(), gone: quiz() };
  assert.deepEqual(Object.keys(liveQuizzes(q, [{ id: 'a' }, { id: 'b' }])), ['a']);
  assert.deepEqual(liveQuizzes(undefined, [{ id: 'a' }]), {});
});

test('pagesLabel lists runs of pages without overstating gaps', () => {
  const p = (page, file = 'book.pdf') => ({ file, page });
  assert.equal(
    pagesLabel([p(112), p(113), p(114), p(119), p(418), p(420)]),
    'book.pdf pp. 112–114, 119, 418, 420',
  );
  assert.equal(pagesLabel([p(5)]), 'book.pdf p. 5');
  assert.equal(pagesLabel([p(1), p(2), p(3, 'b.pdf')]), 'book.pdf pp. 1–2; b.pdf p. 3');
  assert.equal(pagesLabel([p(1, 'Pasted notes')]), 'the notes you pasted');
  assert.equal(pagesLabel([]), '');
});
