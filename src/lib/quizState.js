// Small pure helpers for saved quizzes ({ questions, answers: { [i]: choiceIndex | 'got' | 'missed' } }).

/** How far the student got: multiple choice is right when the chosen index is the answer. */
export function quizScore(quiz) {
  const questions = quiz?.questions ?? [];
  const answers = quiz?.answers ?? {};
  let answered = 0;
  let correct = 0;
  questions.forEach((q, i) => {
    const a = answers[i];
    if (a === undefined || a === null) return;
    answered++;
    if (q.type === 'mcq' ? a === q.answerIndex : a === 'got') correct++;
  });
  return { answered, correct, total: questions.length };
}

/** Saved quizzes whose topic is still in the outline (a deleted topic's quiz is ignored). */
export function liveQuizzes(quizzes, topics) {
  const ids = new Set((topics ?? []).map((t) => t.id));
  return Object.fromEntries(Object.entries(quizzes ?? {}).filter(([id]) => ids.has(id)));
}

/** Which note pages a quiz used: "book.pdf pp. 112–114, 119, 418" (runs, never one big range). */
export function pagesLabel(pages) {
  const byFile = new Map();
  for (const p of pages ?? []) byFile.set(p.file, [...(byFile.get(p.file) ?? []), p.page]);
  return [...byFile]
    .map(([file, nums]) => {
      if (file === 'Pasted notes') return 'the notes you pasted';
      const ns = [...new Set(nums)].sort((a, b) => a - b);
      const runs = [];
      for (const n of ns) {
        const last = runs.at(-1);
        if (last && n === last[1] + 1) last[1] = n;
        else runs.push([n, n]);
      }
      const text = runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');
      return `${file} ${ns.length === 1 ? 'p.' : 'pp.'} ${text}`;
    })
    .join('; ');
}
