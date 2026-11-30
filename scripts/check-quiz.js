// Live check of the quiz call on the demo: one topic the notes cover, one they don't.
// Makes 2 Gemini calls. Prints counts and sources only — never question text.
// Usage: npm run check:quiz
import { readFile } from 'node:fs/promises';
import { pickPages } from '../src/lib/retrieve.js';
import { makeQuiz } from '../server/lib/quiz.js';

const json = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
const notes = await json('../demo/notes.json');
const { outline } = await json('../demo/extraction.json');
const lu = outline.topics.find((t) => (t.subtopics ?? []).some((s) => /LU/.test(s)));
const matlab = outline.topics.find((t) => t.track === 'MATLAB' && /Ch\. ?4/.test(t.reference));

let failed = false;
const fact = (ok, label) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  failed ||= !ok;
};

for (const [topic, expectGrounded] of [
  [lu, true],
  [matlab, false],
]) {
  const { pages, covered } = pickPages(topic, notes.pages);
  const started = Date.now();
  const quiz = await makeQuiz({ course: outline.course, topic, excerpts: pages });
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `\n${topic.reference} ${topic.title}: covered=${covered} pages=${pages.map((p) => p.page).join(',') || '-'} (${secs}s)`,
  );
  for (const q of quiz.questions) {
    console.log(`  ${q.type.padEnd(5)} source=${q.source ? `p.${q.source.page}` : '-'}`);
  }
  console.log(
    `  task: ${quiz.task ? `${quiz.task.length} chars` : 'none'} · dropped: ${quiz.dropped}`,
  );
  fact(quiz.grounded === expectGrounded, `grounded is ${expectGrounded}`);
  fact(quiz.questions.length >= 3, '≥ 3 questions kept');
  fact(
    quiz.questions.some((q) => q.type === 'mcq') && quiz.questions.some((q) => q.type === 'short'),
    'both question types',
  );
  if (expectGrounded)
    fact(
      quiz.questions.every((q) => q.source),
      'every question has a source',
    );
}
process.exit(failed ? 1 : 0);
