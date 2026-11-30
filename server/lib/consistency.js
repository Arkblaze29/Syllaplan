import { Type as T } from '@google/genai';
import { generateJson } from './gemini.js';
import { normalize, quoteSpans } from './text.js';

// A second, narrowly focused pass: find places where the syllabus disagrees
// with itself. Every issue must cite the syllabus verbatim, and the server
// drops any issue whose quotes cannot be found in the PDF text.

const SCHEMA = {
  type: T.OBJECT,
  properties: {
    issues: {
      type: T.ARRAY,
      items: {
        type: T.OBJECT,
        properties: {
          kind: {
            type: T.STRING,
            format: 'enum',
            enum: ['contradiction', 'caveat'],
            description:
              'contradiction = two places disagree; caveat = one statement a student should be warned about.',
          },
          item: { type: T.STRING, description: 'The assessment or deliverable concerned.' },
          summary: {
            type: T.STRING,
            description: 'One plain sentence a student can act on. No quotes inside.',
          },
          quoteA: {
            type: T.STRING,
            description: 'Verbatim quote from the syllabus (≤ 150 chars).',
          },
          quoteB: {
            type: T.STRING,
            nullable: true,
            description: 'For a contradiction, the verbatim conflicting quote; null for a caveat.',
          },
        },
        required: ['kind', 'item', 'summary', 'quoteA'],
      },
    },
  },
  required: ['issues'],
};

const SYSTEM = `You audit a course syllabus for internal inconsistencies that could make a student miss or mis-prepare for an assessment.

The text was machine-extracted from a PDF: tables are flattened column by column and words may be split by line breaks or tabs.

Method:
1. List every assessment and deliverable (quizzes, midterms, finals, assignments, submissions, proofs, projects).
2. For each one, find EVERY place it is mentioned — e.g. a course-requirements or assessment paragraph, the weekly schedule's daily topics, the schedule's assignments column, the grading policy.
3. Compare those mentions field by field and report a contradiction when they differ in:
   - count (e.g. "a midterm" in one place, "Midterm Exam 1" and "Midterm Exam 2" in another),
   - coverage, including separate lab/software chapter ranges (e.g. "MATLAB Chapters 1–6" vs "MATLAB Chapters 5–6"), and wording that changes meaning (e.g. "Sections 1-2" vs "Chapters 1–2"),
   - timing (e.g. "in Week 1" vs a due date that falls in Week 2).
4. Also report caveats: assessments with no date, quizzes that may be unannounced, and similar warnings.

Rules:
- quoteA and quoteB must each be ONE continuous passage copied exactly from the text (whitespace may be normalised; never use "..." or "…"). They must be two different places in the text, each must contain the item's name or a word of it (e.g. "midterm", "final", "onramp"), and each must include the conflicting words.
- Report only real differences. Do not report things that agree. Do not speculate.
- Ignore grading components with no weight or a blank/0% weight (e.g. "Assignment %" in a template table): they are unused template rows, not issues.`;

export async function findIssues(text, { deadlineMs = 45_000, signal } = {}) {
  const { data } = await generateJson({
    system: SYSTEM,
    prompt: `Syllabus text:\n"""\n${text}\n"""`,
    schema: SCHEMA,
    deadlineMs,
    signal,
  });
  return verifyIssues(data.issues ?? [], text);
}

/** A form row with a label and an unfilled percentage, e.g. "Assignment %". Not an issue. */
const EMPTY_TEMPLATE_ROW = /^[^\d%]{1,40}%$/;

const STOP = new Set(['the', 'and', 'for', 'with', 'all', 'any', 'each', 'course']);

/** Singular form of a word: "quizzes" → "quiz", "exams" → "exam", "studies" → "study". */
export function singular(w) {
  if (/(?:zz|ss|x|ch|sh)es$/.test(w)) return w.slice(0, w.endsWith('zzes') ? -3 : -2);
  if (/[^aeiou]ies$/.test(w)) return `${w.slice(0, -3)}y`;
  if (/[^s]s$/.test(w) && w.length > 3) return w.slice(0, -1);
  return w;
}

/** The item's distinctive words, singularised: "Quizzes" → ["quiz"]. */
const itemWords = (s) =>
  (normalize(s).match(/\p{L}{3,}/gu) ?? []).filter((w) => !STOP.has(w)).map(singular);

/** Does the text mention one of the words, in singular or plural, as a whole word? */
const mentions = (text, words) =>
  (normalize(text).match(/\p{L}+/gu) ?? []).some((w) => words.includes(singular(w)));

/** Can the two quotes be read as two separate places (not overlapping) in the source? */
const separatePlaces = (a, b) => a.some((x) => b.some((y) => x.end <= y.start || y.end <= x.start));

/**
 * What the server can check: each quote is a contiguous passage of the syllabus,
 * a contradiction cites two separate (non-overlapping) passages, and each quote
 * mentions the item. What it cannot check is the AI's reading of them, so the UI
 * labels these as possible inconsistencies, not verified ones.
 */
export function verifyIssues(issues, sourceText) {
  const norm = normalize(sourceText);
  const seen = new Set();
  const kept = [];
  for (const i of issues) {
    const quotes = i.kind === 'contradiction' ? [i.quoteA, i.quoteB] : [i.quoteA];
    const spans = quotes.map((q) => (q ? quoteSpans(q, norm) : []));
    const words = itemWords(i.item);
    const problem = !spans.every((s) => s.length)
      ? 'quote-not-found'
      : i.kind === 'caveat' && EMPTY_TEMPLATE_ROW.test(normalize(i.quoteA))
        ? 'empty-template-row'
        : i.kind === 'contradiction' && !separatePlaces(spans[0], spans[1])
          ? 'same-passage'
          : words.length && !quotes.every((q) => mentions(q, words))
            ? 'item-not-mentioned'
            : null;
    if (problem) {
      // Reason code only: the item name is syllabus content and stays out of logs.
      console.warn(`[consistency] dropped issue: ${problem}`);
      continue;
    }
    const key = normalize(i.summary);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({
      kind: i.kind,
      item: i.item,
      summary: i.summary,
      quotes: quotes.filter(Boolean),
    });
  }
  // Contradictions first: they are what the student most needs to check.
  return kept.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'contradiction' ? -1 : 1));
}
