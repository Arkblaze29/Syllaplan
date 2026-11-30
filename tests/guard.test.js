import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGuard, nextPacificMidnight, pacificDay } from '../server/lib/guard.js';

test('pacificDay and nextPacificMidnight', () => {
  assert.equal(pacificDay(new Date('2026-12-07T07:59:00Z')), '2026-12-06'); // 23:59 PST
  assert.equal(pacificDay(new Date('2026-12-07T08:00:00Z')), '2026-12-07');
  assert.equal(
    nextPacificMidnight(new Date('2026-12-07T20:00:00Z')).toISOString(),
    '2026-12-08T08:00:00.000Z',
  );
  // Summer time (PDT, UTC-7).
  assert.equal(
    nextPacificMidnight(new Date('2026-07-01T20:00:00Z')).toISOString(),
    '2026-07-02T07:00:00.000Z',
  );
});

test('3 uploads and 10 quizzes per visitor per Pacific day', () => {
  let clock = '2026-12-07T20:00:00Z';
  const g = createGuard({ now: () => new Date(clock) });
  for (let i = 0; i < 3; i++) assert.equal(g.take('1.1.1.1', 'upload').ok, true);
  const no = g.take('1.1.1.1', 'upload');
  assert.equal(no.status, 429);
  assert.match(no.error, /^You've used today's free live uploads/);
  assert.equal(g.take('2.2.2.2', 'upload').ok, true); // another visitor
  for (let i = 0; i < 10; i++) assert.equal(g.take('1.1.1.1', 'quiz').ok, true);
  assert.match(g.take('1.1.1.1', 'quiz').error, /^You've used today's free quizzes/);
  clock = '2026-12-08T08:00:01Z'; // next Pacific day
  assert.equal(g.take('1.1.1.1', 'upload').ok, true);
});

test('quota used up: refused until the next Pacific midnight', () => {
  let clock = '2026-12-07T20:00:00Z';
  const g = createGuard({ now: () => new Date(clock) });
  g.quotaExhausted();
  assert.deepEqual(g.status(), { available: false, resetsAt: '2026-12-08T08:00:00.000Z' });
  const no = g.take('3.3.3.3', 'quiz');
  assert.equal(no.status, 503);
  assert.equal(no.resetsAt, '2026-12-08T08:00:00.000Z');
  assert.equal(
    no.error,
    "Today's free AI limit for this demo site is used up. The demo syllabus still works.",
  );
  clock = '2026-12-08T08:00:01Z';
  assert.deepEqual(g.status(), { available: true, resetsAt: null });
  assert.equal(g.take('3.3.3.3', 'quiz').ok, true);
});

test('nextPacificMidnight on the eve of a clock change', () => {
  // 7 Mar 2026 noon PST → midnight 8 Mar is still PST (clocks spring forward at 02:00).
  assert.equal(
    nextPacificMidnight(new Date('2026-03-07T20:00:00Z')).toISOString(),
    '2026-03-08T08:00:00.000Z',
  );
  // 31 Oct 2026 noon PDT → midnight 1 Nov is still PDT (clocks fall back at 02:00).
  assert.equal(
    nextPacificMidnight(new Date('2026-10-31T19:00:00Z')).toISOString(),
    '2026-11-01T07:00:00.000Z',
  );
});
