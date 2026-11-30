// Shared test data (not a test file: the test glob only runs *.test.js).
import { readFile } from 'node:fs/promises';

export const demoOutline = async () =>
  JSON.parse(await readFile('demo/extraction.json', 'utf8')).outline;

export const byName = (list, name) => list.find((x) => (x.name ?? x.title) === name);

/** A Calculus-shaped outline: "Day 1 … Day 10", no dates anywhere. */
export function calculusOutline() {
  const sessions = Array.from({ length: 10 }, (_, i) => ({
    label: `Day ${i + 1}`,
    date: null,
    dateSource: null,
  }));
  const topic = (id, title, session) => ({
    id,
    title,
    session,
    taughtOn: null,
    taughtOnCheck: 'none',
  });
  const assessment = (id, name, kind, session) => ({
    id,
    name,
    kind,
    session,
    date: null,
    dateCheck: 'none',
    dateText: session,
  });
  return {
    course: { meetingTime: 'Mon-Fri / 13:00-17:30' },
    sessions,
    topics: [
      topic('t1', 'Functions', 'Day 1'),
      topic('t2', 'The limit of a function', 'Day 2'),
      topic('t3', 'Applications of differentiation I', 'Day 6'),
      topic('t4', 'Indefinite integrals', 'Day 9'),
    ],
    assessments: [
      assessment('mid', 'Mid-term Exam', 'midterm', 'Day 6'),
      assessment('fin', 'Final exam', 'final', 'Day 10'),
    ],
  };
}
