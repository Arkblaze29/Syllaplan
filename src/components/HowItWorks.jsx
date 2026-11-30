// What Syllaplan does, for a first-time visitor. Shown only on the empty landing page.
const STEPS = [
  {
    title: 'Read',
    text: 'AI pulls out topics, quizzes and exam dates — and every date is checked against the PDF, never guessed.',
  },
  {
    title: 'Plan',
    text: 'A day-by-day plan that follows the class and reviews before each quiz and exam.',
  },
  {
    title: 'Practise',
    text: 'Quizzes from your own notes, quoting the line each question comes from.',
  },
];

export default function HowItWorks() {
  return (
    <ol className="how" aria-label="How it works">
      {STEPS.map((s, i) => (
        <li key={s.title} className="how-card">
          <h3>
            {i + 1} · {s.title}
          </h3>
          <p>{s.text}</p>
        </li>
      ))}
    </ol>
  );
}
