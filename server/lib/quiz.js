// Practice quiz for one topic: one Gemini call, then every question's quote is checked
// against the note pages that were sent. A question whose quote isn't really there is
// dropped — the student is never shown "from your notes" for words the notes don't contain.
import { Type as T } from '@google/genai';
import { generateJson } from './gemini.js';
import { normalize, quoteSpans } from './text.js';

const MAX_QUESTIONS = 5;
const STRICT = { compat: false };
/** A quote shorter than this proves little ("the matrix" is on every page). */
const MIN_QUOTE_WORDS = 5;
const MAX_EXCERPTS = 30;
const MAX_EXCERPT_CHARS = 8000;
const MAX_TASK_CHARS = 120;

export class QuizRequestError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const str = (description, nullable = false) => ({ type: T.STRING, description, nullable });

export const QUIZ_SCHEMA = {
  type: T.OBJECT,
  properties: {
    task: str(
      'One short study task for this topic, under 120 characters, e.g. "Redo the worked LU examples, then try two by hand." No dates or days.',
    ),
    questions: {
      type: T.ARRAY,
      items: {
        type: T.OBJECT,
        properties: {
          type: { type: T.STRING, enum: ['mcq', 'short'] },
          question: str('The question.'),
          choices: {
            type: T.ARRAY,
            items: { type: T.STRING },
            nullable: true,
            description: 'mcq only: exactly 4 distinct options. Null for short.',
          },
          answerIndex: {
            type: T.INTEGER,
            nullable: true,
            description: 'mcq only: index (0–3) of the correct choice. Null for short.',
          },
          answer: str('The correct answer, stated in full.'),
          explanation: str('One or two sentences on why it is correct.'),
          quote: str(
            'Words copied exactly from ONE excerpt that the question is based on (one sentence or phrase, no "…"). Null when no excerpts were given.',
            true,
          ),
        },
        required: ['type', 'question', 'answer', 'explanation'],
        propertyOrdering: [
          'type',
          'question',
          'choices',
          'answerIndex',
          'answer',
          'explanation',
          'quote',
        ],
      },
    },
  },
  required: ['task', 'questions'],
  propertyOrdering: ['task', 'questions'],
};

const SYSTEM = `You write short practice quizzes for a university student, one topic at a time.
Rules:
1. Write 5 questions, at least two "mcq" (exactly 4 distinct choices, one correct) and at least two "short" (a short written answer).
2. Test understanding of THIS topic — definitions, why a method works, a small worked computation — not trivia about the text.
3. If excerpts from the student's notes are given, every question must be answerable from them. Its "quote" is the evidence: 8 to 30 consecutive words copied character for character from ONE excerpt. Pick a sentence of plain prose (no formulas, matrices or symbols), never skip or change a word, never use "..." or "…", never join two sentences that aren't next to each other. A question whose quote isn't exact will be thrown away. Use the notes' own terms and notation.
4. If no excerpts are given, set every "quote" to null and keep questions at the level a first course with this title would expect.
5. "task": one concrete study action for this topic, under 120 characters. Never mention dates, days or deadlines.
6. Never mention dates, deadlines or exams in questions.`;

/** Throws QuizRequestError (400) for a malformed request body. */
export function checkQuizRequest(body) {
  const topic = body?.topic;
  if (!topic || typeof topic.title !== 'string' || !topic.title.trim()) {
    throw new QuizRequestError('A topic title is required.');
  }
  const optString = (v) => v === undefined || v === null || typeof v === 'string';
  if (!optString(topic.reference) || !optString(topic.track)) {
    throw new QuizRequestError('Topic reference and track must be text.');
  }
  const subs = topic.subtopics ?? [];
  if (!Array.isArray(subs) || subs.some((x) => typeof x !== 'string')) {
    throw new QuizRequestError('Subtopics must be a list of text.');
  }
  const ex = body.excerpts ?? [];
  if (!Array.isArray(ex)) throw new QuizRequestError('Excerpts must be a list.');
  if (ex.length > MAX_EXCERPTS) throw new QuizRequestError('Too many note pages for one quiz.');
  for (const e of ex) {
    if (typeof e?.text !== 'string' || typeof e.file !== 'string' || !Number.isInteger(e.page)) {
      throw new QuizRequestError('Each excerpt needs a file, a page number and text.');
    }
    if (e.text.length > MAX_EXCERPT_CHARS) throw new QuizRequestError('A note page is too long.');
  }
}

const MONTHS =
  /\b(?:january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b\.?|\bmay\s+\d/i;
const WEEKDAYS = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:tomorrow|tonight|today)\b/i;
const SHORT_WEEKDAYS = /\b(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)\b\.?/i;
const NUMERIC_DATE = /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/;
// 2026-12-28, 2026.12.28, 28.12.2026, 28-12-26 (a section number like "3.4" has no third part).
const FULL_NUMERIC_DATE = /\b\d{4}[-./]\d{1,2}[-./]\d{1,2}\b|\b\d{1,2}[-.]\d{1,2}[-.]\d{2,4}\b/;
const isDated = (s) =>
  MONTHS.test(s) ||
  WEEKDAYS.test(s) ||
  SHORT_WEEKDAYS.test(s) ||
  NUMERIC_DATE.test(s) ||
  FULL_NUMERIC_DATE.test(s);

function cleanTask(task) {
  const t = typeof task === 'string' ? task.replace(/\s+/g, ' ').trim() : '';
  if (!t || isDated(t)) return null;
  if (t.length <= MAX_TASK_CHARS) return t;
  const cut = t.slice(0, MAX_TASK_CHARS - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 40 ? cut.lastIndexOf(' ') : cut.length).trim()}…`;
}

const text = (s) => (typeof s === 'string' ? s.trim() : '');

function wellFormed(q) {
  if (!text(q?.question) || !text(q.answer)) return false;
  if (q.type === 'short') return true;
  if (q.type !== 'mcq' || !Array.isArray(q.choices) || q.choices.length !== 4) return false;
  const choices = q.choices.map(text);
  if (choices.some((c) => !c)) return false;
  if (new Set(choices.map((c) => c.toLowerCase())).size !== 4) return false;
  return Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex <= 3;
}

/**
 * Check the model's quiz against the excerpts it was given.
 * @returns {{ grounded, pages: {file,page}[], task: string|null, questions: object[], dropped: number }}
 */
export function verifyQuiz(raw, excerpts) {
  const grounded = excerpts.length > 0;
  // Strict matching: a quote may differ in case, spaces, dashes and quote marks, never in
  // maths symbols (superscripts, subscripts).
  const norm = excerpts.map((e) => ({
    file: e.file,
    page: e.page,
    text: normalize(e.text, STRICT),
  }));
  const all = Array.isArray(raw?.questions) ? raw.questions : [];
  const kept = [];
  let dropped = 0; // questions that failed a check; extras past the cap are just not used
  for (const q of all) {
    if (kept.length === MAX_QUESTIONS) break;
    if (!wellFormed(q)) {
      dropped++;
      continue;
    }
    let quote = null;
    let source = null;
    if (grounded) {
      const words = text(q.quote).split(/\s+/).filter(Boolean).length;
      const hit =
        words >= MIN_QUOTE_WORDS &&
        norm.find((e) => quoteSpans(q.quote, e.text, STRICT).length > 0);
      if (!hit) {
        dropped++;
        continue;
      }
      quote = text(q.quote);
      source = { file: hit.file, page: hit.page };
    }
    kept.push({
      type: q.type,
      question: text(q.question),
      ...(q.type === 'mcq' && { choices: q.choices.map(text), answerIndex: q.answerIndex }),
      answer: text(q.answer),
      explanation: text(q.explanation),
      quote,
      source,
    });
  }
  const pages = [...new Map(excerpts.map((e) => [`${e.file}\u0000${e.page}`, e])).values()]
    .map((e) => ({ file: e.file, page: e.page }))
    .sort((a, b) => (a.file === b.file ? a.page - b.page : a.file < b.file ? -1 : 1));
  return {
    grounded,
    pages,
    task: cleanTask(raw?.task),
    questions: kept,
    dropped,
  };
}

function buildPrompt({ course, topic, excerpts }) {
  const about = [
    `Course: ${course?.title ?? 'unknown'}`,
    `Topic: ${topic.title}`,
    topic.reference && `Syllabus reference: ${topic.reference}`,
    topic.subtopics?.length && `Subtopics: ${topic.subtopics.join('; ')}`,
    topic.track && `Track: ${topic.track}`,
  ]
    .filter(Boolean)
    .join('\n');
  if (!excerpts.length) return `${about}\n\nNo notes were given for this topic.`;
  const notes = excerpts.map((e) => `[${e.file} p.${e.page}]\n${e.text}`).join('\n\n');
  return `${about}\n\nExcerpts from the student's notes:\n"""\n${notes}\n"""`;
}

/** One quiz: check the request, one model call, verify. */
export async function makeQuiz(body, { signal } = {}) {
  checkQuizRequest(body);
  const excerpts = body.excerpts ?? [];
  const { data } = await generateJson({
    system: SYSTEM,
    prompt: buildPrompt({ ...body, excerpts }),
    schema: QUIZ_SCHEMA,
    temperature: 0.4,
    deadlineMs: 60_000,
    signal,
  });
  const quiz = verifyQuiz(data, excerpts);
  console.log(
    `[quiz] grounded=${quiz.grounded} kept=${quiz.questions.length} dropped=${quiz.dropped}`,
  );
  return quiz;
}
