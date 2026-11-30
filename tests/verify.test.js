import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readPdf } from '../server/lib/pdf.js';
import { verifyOutline, quoteStatesDate, quoteInSource, normalize } from '../server/lib/extract.js';
import { assertPdf, assessTextQuality } from '../server/lib/pdf.js';
import { verifyIssues } from '../server/lib/consistency.js';

const { text } = await readPdf(await readFile('demo/syllabus.pdf'));

const fakeModelOutput = (assessments) => ({
  course: { title: 'Linear Algebra' },
  sessions: [],
  topics: [],
  grading: [
    { component: 'Midterm', weight: 30 },
    { component: 'Final', weight: 30 },
    { component: 'Quiz', weight: 20 },
    { component: 'Attendance', weight: 10 },
    { component: 'Others', weight: 10 },
  ],
  notes: [],
  assessments,
});

test('keeps dates the syllabus actually states', () => {
  const out = verifyOutline(
    fakeModelOutput([
      {
        name: 'Quiz #1',
        kind: 'quiz',
        date: '2026-12-28',
        evidence: 'Day 4 (Mon, Dec 28): Quiz #1.',
      },
      { name: 'Final Exam', kind: 'final', date: '2027-01-08', evidence: 'Final Exam on Jan 8' },
      {
        name: 'MATLAB Onramp proof',
        kind: 'assignment',
        date: '2026-12-28',
        evidence: 'MATLAB Onramp completion proof (PDF upload), due Dec 28.',
      },
    ]),
    text,
  );
  for (const a of out.assessments) assert.equal(a.dateCheck, 'verified', a.name);
  assert.equal(out.checks.gradingTotal, 100);
});

test('strips an invented midterm date and keeps it as a suggestion only', () => {
  const out = verifyOutline(
    fakeModelOutput([
      {
        name: 'Midterm Exam 1',
        kind: 'midterm',
        date: '2026-12-24',
        evidence: 'Midterm Exam 1 (LearnUs quiz) (Sections 1-2, MATLAB Chapters 1–2)',
      },
    ]),
    text,
  );
  const [m] = out.assessments;
  assert.equal(m.evidenceFound, true);
  assert.equal(m.date, null);
  assert.equal(m.suggestedDate, '2026-12-24');
  assert.equal(m.dateCheck, 'unverified');
});

test('rejects a fabricated quote', () => {
  const out = verifyOutline(
    fakeModelOutput([
      { name: 'Midterm', kind: 'midterm', date: '2026-12-30', evidence: 'Midterm Exam on Dec 30' },
    ]),
    text,
  );
  assert.equal(out.assessments[0].evidenceFound, false);
  assert.equal(out.assessments[0].date, null);
});

test('catches a wrong year via the weekday', () => {
  // Jan 4 is a Monday in 2027 but a Sunday in 2026.
  assert.equal(quoteStatesDate('Day 9 (Mon, Jan 4): Quiz #2', '2027-01-04').ok, true);
  assert.equal(quoteStatesDate('Day 9 (Mon, Jan 4): Quiz #2', '2026-01-04').ok, false);
});

test('date formats', () => {
  assert.equal(quoteStatesDate('due December 3rd', '2026-12-03').ok, true);
  assert.equal(quoteStatesDate('due 3 Dec', '2026-12-03').ok, true);
  assert.equal(quoteStatesDate('due 12/3', '2026-12-03').ok, true);
  assert.equal(quoteStatesDate('due Dec 30', '2026-12-03').ok, false);
});

test('quote matching tolerates whitespace and dash variants', () => {
  const src = normalize('MATLAB \tOnramp\ncompletion proof (Chapter 3 Practice 1–2)');
  assert.ok(quoteInSource('MATLAB Onramp completion proof (Chapter 3 Practice 1-2)', src));
  assert.ok(!quoteInSource('MATLAB Onramp final project', src));
});

test('issues survive only when every quote is really in the syllabus', () => {
  const kept = verifyIssues(
    [
      {
        kind: 'contradiction',
        item: 'Final Exam',
        summary: 'MATLAB coverage differs.',
        quoteA: 'in-class open-book final exam using MATLAB (Chapters 6–8, MATLAB Chapters 1–6)',
        quoteB: 'Final Exam on Jan 8: Chapters 6–8 and MATLAB Chapters 5–6',
      },
      {
        // The real misquote Flash-Lite produced: the PDF says "MATLAB Chapters 1–4".
        kind: 'contradiction',
        item: 'Midterm',
        summary: 'One midterm vs two.',
        quoteA: 'an online midterm exam (Chapters 1–4, MATLAB Chapters 1–2)',
        quoteB: 'Midterm Exam 2 (LearnUs quiz)',
      },
      {
        kind: 'caveat',
        item: 'Quizzes',
        summary: 'Unannounced quizzes.',
        quoteA: 'Quizzes may be given without notice.',
      },
    ],
    text,
  );
  assert.deepEqual(
    kept.map((i) => i.item),
    ['Final Exam', 'Quizzes'],
  );
  assert.equal(kept[0].quotes.length, 2);
});

test('non-PDF bytes are rejected', () => {
  assert.throws(() => assertPdf(Buffer.from('hello world')), /not a PDF/);
});

test('demo text quality is acceptable; junk text is poor', () => {
  assert.notEqual(assessTextQuality(text, 4).level, 'poor');
  const junk = Array.from({ length: 400 }, () => '�\u0003').join(' ');
  assert.equal(assessTextQuality(junk, 4).level, 'poor');
  assert.equal(assessTextQuality('', 4).level, 'poor');
});
