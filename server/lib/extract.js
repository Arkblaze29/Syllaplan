import { randomUUID } from 'node:crypto';
import { Type as T } from '@google/genai';
import { generateJson } from './gemini.js';
import { findIssues } from './consistency.js';
import { normalize, quoteInSource } from './text.js';

export { normalize, quoteInSource };

const MAX_CHARS = 60_000;

const str = (description, nullable = false) => ({ type: T.STRING, description, nullable });
const isoDate = (description) => str(`${description} Format YYYY-MM-DD, or null.`, true);

export const OUTLINE_SCHEMA = {
  type: T.OBJECT,
  properties: {
    course: {
      type: T.OBJECT,
      properties: {
        title: str('Course title, as written.'),
        code: str('Course code and section, e.g. "CS101-02".', true),
        institution: str('School or program.', true),
        term: str('Term or semester, e.g. "Fall 2026".', true),
        instructor: str('Instructor name(s).', true),
        meetingTime: str('Class meeting days/times as stated, e.g. "Mon–Fri 09:30–12:25".', true),
        timezone: str(
          'Time zone if stated or clearly implied by the institution (e.g. "KST").',
          true,
        ),
        startDate: isoDate('First class date.'),
        endDate: isoDate('Last class or exam date.'),
      },
      required: ['title'],
    },
    sessions: {
      type: T.ARRAY,
      description: 'Every scheduled class meeting, in order. Exclude days stated as "no class".',
      items: {
        type: T.OBJECT,
        properties: {
          date: isoDate('Meeting date.'),
          label: str('Short label, e.g. "Day 4" or "Week 3 Lecture".'),
        },
        required: ['label'],
      },
    },
    topics: {
      type: T.ARRAY,
      description: 'Study topics in syllabus order. One entry per distinct chapter/module part.',
      items: {
        type: T.OBJECT,
        properties: {
          title: str('Concise topic title, e.g. "Vectors".'),
          reference: str('Chapter/section reference, e.g. "Ch. 1 (1.1–1.3)".', true),
          subtopics: { type: T.ARRAY, items: { type: T.STRING }, description: 'Key subtopics.' },
          taughtOn: isoDate('Date this topic is taught, only if the syllabus ties it to a date.'),
          evidence: str(
            'Short verbatim quote that names this topic. If taughtOn is set, start the quote at the day/date label it falls under, e.g. "Day 2 (Wed, Dec 23): Chapter 2. Systems of Linear Equations".',
          ),
        },
        required: ['title', 'evidence'],
      },
    },
    assessments: {
      type: T.ARRAY,
      description: 'Every graded item: quizzes, exams, assignments, projects, submissions.',
      items: {
        type: T.OBJECT,
        properties: {
          name: str('Name as written, e.g. "Quiz #1".'),
          kind: {
            type: T.STRING,
            format: 'enum',
            enum: ['quiz', 'midterm', 'final', 'assignment', 'homework', 'project', 'other'],
          },
          date: isoDate(
            'Due/held date ONLY if the syllabus explicitly ties this item to a specific day. Otherwise null.',
          ),
          dateText: str(
            'How the syllabus states the timing, verbatim, e.g. "Mon, Dec 28" or "Week 1". Null if none.',
            true,
          ),
          weight: {
            type: T.NUMBER,
            nullable: true,
            description: 'Percent of final grade for THIS item alone if stated; else null.',
          },
          gradingCategory: str('Which grading-policy component this counts toward.', true),
          coverage: str('What it covers, e.g. "Chapters 1–2".', true),
          evidence: str(
            'Short verbatim quote (≤ 200 chars) from the syllabus text that mentions this item and, if dated, its date.',
          ),
        },
        required: ['name', 'kind', 'evidence'],
      },
    },
    grading: {
      type: T.ARRAY,
      description: 'Grading policy components with nonzero weights.',
      items: {
        type: T.OBJECT,
        properties: {
          component: str('Component name, e.g. "Midterm".'),
          weight: { type: T.NUMBER, description: 'Percent.' },
        },
        required: ['component', 'weight'],
      },
    },
  },
  required: ['course', 'sessions', 'topics', 'assessments', 'grading'],
};

const SYSTEM = `You extract the structure of a university course from the plain text of its syllabus PDF.

The text was machine-extracted from a PDF and has layout damage:
- Tables are flattened. A table row is often emitted column by column, so a week's "daily topics" column appears first, then that week's "materials & assignments" column, then its "references" column. Items in an assignments column belong to that WEEK, not to the day printed just before them.
- Header cells and their values can be separated (e.g. a row of grading component names followed by a row of numbers in the same order).
- Words can be split across lines and tabs appear between words.

Rules:
1. Never invent or guess a date. Set "date" only when the text explicitly ties that item to a specific calendar day (e.g. "Day 4 (Mon, Dec 28): Quiz #1", "due Dec 28", "Final Exam on Jan 8"). If an item only has a week or no timing, date = null and put the stated timing in dateText.
2. Infer the year of a month/day from the term or week headers (e.g. a winter term from December 2026 to January 2027).
3. Every "evidence" must be copied verbatim from the provided text (you may normalise whitespace), short, and must include the date words when a date is given.
4. Keep topics in the order the syllabus teaches them. Merge split parts of the same chapter only if the syllabus treats them as one unit; keep parts taught on different days as separate topics. Topics are subject matter only: do not create topics for course overview, review, recitation, Q&A or exam days.
4b. Assessments must be complete: include every quiz and exam AND every deliverable with a due date or week that appears anywhere, including inside a schedule's assignments column (submissions, uploads, proofs of completion, named exercises). Routine per-chapter homework may be omitted.
5. Report a grading component's weight in "grading". Only fill an assessment's own "weight" when that single item has its own percentage (e.g. a final exam that is 30% alone); for one of several quizzes sharing a 20% component, use null and set gradingCategory.
6. When a topic is taught on a dated class day, set taughtOn to that day and make its evidence quote include the day label with the date.
7. Do not include teaching-method percentages (lecture/practice split) in grading.`;

export async function extractOutline(text) {
  const clipped = text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;
  // Structure extraction and the consistency audit are independent: run them together.
  const [{ data, model }, issues] = await Promise.all([
    generateJson({
      system: SYSTEM,
      prompt: `Syllabus text:\n"""\n${clipped}\n"""`,
      schema: OUTLINE_SCHEMA,
    }),
    // The audit is a bonus: if it fails, still return the outline.
    findIssues(clipped).catch((err) => {
      console.warn('[consistency] skipped:', err.message);
      return null;
    }),
  ]);
  const outline = verifyOutline(data, text, { truncated: clipped.length < text.length });
  return {
    ...outline,
    issues: issues ?? [],
    checks: { ...outline.checks, issuesChecked: !!issues },
    model,
  };
}

// ---------- verification: check the model's claims against the source text ----------

const MONTHS = [
  ['january', 'jan'],
  ['february', 'feb'],
  ['march', 'mar'],
  ['april', 'apr'],
  ['may', 'may'],
  ['june', 'jun'],
  ['july', 'jul'],
  ['august', 'aug'],
  ['september', 'sep', 'sept'],
  ['october', 'oct'],
  ['november', 'nov'],
  ['december', 'dec'],
];
const WEEKDAYS = [
  ['sunday', 'sun'],
  ['monday', 'mon'],
  ['tuesday', 'tue', 'tues'],
  ['wednesday', 'wed'],
  ['thursday', 'thu', 'thur', 'thurs'],
  ['friday', 'fri'],
  ['saturday', 'sat'],
];

function parseIso(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 ? d : null;
}

/**
 * Does `quote` state the calendar day `iso`? Accepts "Dec 28", "December 28",
 * "28 Dec", "12/28". If the quote also names a weekday, it must match too
 * (this catches a wrongly inferred year).
 */
export function quoteStatesDate(quote, iso) {
  const d = parseIso(iso);
  if (!d) return { ok: false, reason: 'not a valid date' };
  const q = normalize(quote);
  const month = MONTHS[d.getUTCMonth()];
  const day = d.getUTCDate();
  const mon = `(?:${month.join('|')})\\.?`;
  const patterns = [
    new RegExp(`\\b${mon}\\s+0?${day}(?:st|nd|rd|th)?\\b`),
    new RegExp(`\\b0?${day}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${mon}\\b`),
    new RegExp(`\\b0?${d.getUTCMonth() + 1}/0?${day}\\b`),
  ];
  if (!patterns.some((re) => re.test(q))) {
    return { ok: false, reason: 'the quoted text does not mention this date' };
  }
  const named = WEEKDAYS.findIndex((names) => names.some((n) => new RegExp(`\\b${n}\\b`).test(q)));
  if (named >= 0 && named !== d.getUTCDay()) {
    return { ok: false, reason: `the syllabus says ${WEEKDAYS[named][0]}, but ${iso} is not` };
  }
  return { ok: true };
}

function checkDated(item, normSource) {
  const evidenceFound = quoteInSource(item.evidence, normSource);
  if (!item.date) return { evidenceFound, date: null, dateCheck: 'none' };
  const stated = evidenceFound ? quoteStatesDate(item.evidence, item.date) : null;
  if (stated?.ok) return { evidenceFound, date: item.date, dateCheck: 'verified' };
  return {
    evidenceFound,
    date: null,
    suggestedDate: item.date,
    dateCheck: 'unverified',
    dateCheckReason: evidenceFound
      ? stated.reason
      : 'the quote given for it could not be found in the syllabus text',
  };
}

const clean = (v) => (typeof v === 'string' ? v.trim() || null : (v ?? null));

export function verifyOutline(raw, sourceText, { truncated = false } = {}) {
  const normSource = normalize(sourceText);
  const notes = (raw.notes ?? []).map(String).filter(Boolean);

  const topics = (raw.topics ?? []).map((t) => {
    const chk = checkDated({ evidence: t.evidence, date: t.taughtOn }, normSource);
    return {
      id: randomUUID(),
      title: clean(t.title) ?? 'Untitled topic',
      reference: clean(t.reference),
      subtopics: (t.subtopics ?? []).map(String).filter(Boolean),
      taughtOn: chk.date,
      taughtOnCheck: chk.dateCheck,
      ...(chk.suggestedDate && { suggestedTaughtOn: chk.suggestedDate }),
      evidence: clean(t.evidence),
      evidenceFound: chk.evidenceFound,
    };
  });

  const assessments = (raw.assessments ?? []).map((a) => {
    const chk = checkDated(a, normSource);
    return {
      id: randomUUID(),
      name: clean(a.name) ?? 'Unnamed assessment',
      kind: a.kind ?? 'other',
      date: chk.date,
      dateText: clean(a.dateText),
      weight: Number.isFinite(a.weight) ? a.weight : null,
      gradingCategory: clean(a.gradingCategory),
      coverage: clean(a.coverage),
      evidence: clean(a.evidence),
      evidenceFound: chk.evidenceFound,
      dateCheck: chk.dateCheck,
      ...(chk.suggestedDate && {
        suggestedDate: chk.suggestedDate,
        dateCheckReason: chk.dateCheckReason,
      }),
    };
  });

  const grading = (raw.grading ?? [])
    .filter((g) => Number.isFinite(g.weight) && g.weight > 0)
    .map((g) => ({ id: randomUUID(), component: clean(g.component) ?? '?', weight: g.weight }));

  const sessions = (raw.sessions ?? []).map((s) => ({
    date: parseIso(s.date) ? s.date : null,
    label: clean(s.label) ?? '',
  }));

  const course = Object.fromEntries(
    Object.entries(raw.course ?? {}).map(([k, v]) => [k, clean(v)]),
  );
  for (const k of ['startDate', 'endDate']) if (course[k] && !parseIso(course[k])) course[k] = null;

  const gradingTotal = grading.reduce((s, g) => s + g.weight, 0);
  const checks = {
    truncated,
    gradingTotal,
    undatedAssessments: assessments.filter((a) => !a.date).length,
    unverifiedDates: assessments.filter((a) => a.dateCheck === 'unverified').length,
    missingEvidence:
      assessments.filter((a) => !a.evidenceFound).length +
      topics.filter((t) => !t.evidenceFound).length,
  };
  if (grading.length && Math.abs(gradingTotal - 100) > 0.5) {
    notes.push(`Grading weights add up to ${gradingTotal}%, not 100%.`);
  }
  if (truncated) notes.push('The syllabus was very long; only the first part was analysed.');

  return { course, sessions, topics, assessments, grading, notes, checks };
}
