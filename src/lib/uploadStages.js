// A syllabus upload is one request (~8 s), so its progress message is timed, not reported.

/** What the upload is doing, roughly, `elapsedMs` after it started. */
export function uploadStage(elapsedMs) {
  if (elapsedMs < 3000) return 'Reading your PDF…';
  if (elapsedMs < 7000) return 'Finding topics, quizzes and exam dates…';
  return 'Checking every date against the PDF…';
}
