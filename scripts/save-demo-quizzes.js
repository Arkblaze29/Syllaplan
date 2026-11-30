// Pre-make a quiz for every demo topic into demo/quizzes.json, so "Try the demo" makes no
// API calls. One Gemini call per topic; topics already saved are skipped, and progress is
// saved after each one, so a daily-quota stop can be resumed the next day.
// Usage: npm run demo:quizzes
import { readFile, writeFile } from 'node:fs/promises';
import { pickPages } from '../src/lib/retrieve.js';
import { makeQuiz } from '../server/lib/quiz.js';

const url = (p) => new URL(p, import.meta.url);
const json = async (p) => JSON.parse(await readFile(url(p), 'utf8'));
const OUT = '../demo/quizzes.json';

const notes = await json('../demo/notes.json');
const { outline } = await json('../demo/extraction.json');
const saved = await json(OUT).catch(() => ({}));
// Quizzes for topics no longer in the demo extraction are dropped.
const ids = new Set(outline.topics.map((t) => t.id));
for (const id of Object.keys(saved)) if (!ids.has(id)) delete saved[id];

const todo = outline.topics.filter((t) => !saved[t.id]);
console.log(`${outline.topics.length - todo.length} saved, ${todo.length} to make.`);
for (const [n, topic] of todo.entries()) {
  const { pages } = pickPages(topic, notes.pages);
  try {
    const quiz = await makeQuiz({
      course: { title: outline.course.title },
      topic: {
        title: topic.title,
        reference: topic.reference ?? null,
        subtopics: (topic.subtopics ?? []).filter(Boolean),
        track: topic.track ?? null,
      },
      excerpts: pages,
    });
    saved[topic.id] = { ...quiz, createdAt: new Date().toISOString(), answers: {} };
    await writeFile(url(OUT), `${JSON.stringify(saved, null, 1)}\n`);
    console.log(
      `${n + 1}/${todo.length} ${topic.reference ?? ''} ${topic.title}: ${quiz.grounded ? 'notes' : 'topic name'}, ${quiz.questions.length} kept, ${quiz.dropped} dropped`,
    );
  } catch (err) {
    console.error(`Stopped at ${topic.title}: ${err.message}`);
    console.error(`${todo.length - n} topics still to make — run again later.`);
    process.exit(1);
  }
}
console.log('All demo topics have a quiz.');
