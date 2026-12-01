import { randomUUID } from 'node:crypto';
import { Type as T } from '@google/genai';
import { generateJson } from './gemini.js';
import { findIssues } from './consistency.js';
import { normalize, quoteInSource, quoteSpans } from './text.js';
import { dateContext, findItem, parseIso, verifyDate } from './dates.js';

export { normalize, quoteInSource };

const MAX_CHARS = 60_000;
/** How long a finished outline waits for a still-running consistency audit. */
// The consistency audit runs alongside the outline call. We wait for it until 12 s after the
// upload started (the spec's ceiling for an upload), and at least 1 s after the outline is ready.
// Measured on the demo syllabus: outline ~7.8 s, audit ~2.1 s (once it ran past 13 s, retrying).
const AUDIT_DEADLINE_MS = 12_000;
const AUDIT_MIN_GRACE_MS = 1_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const str = (description, nullable = false) => ({ type: T.STRING, description, nullable });
const isoDate = (description) => str(`${description} Format YYYY-MM-DD, or null.`, true);

export const OUTLINE_SCHEMA = {
  type: T.OBJECT,
  properties: {
    course: {
      type: T.OBJECT,
      properties: {
        title: str('Course title, as written.'),
        code: str(
          'Course code (and section if given), e.g. "CS101-02" or "MATH1010" — the letters+digits catalog code, which may appear anywhere on the page, even detached from its label. Not a purely numeric class/registration number (e.g. "Class No. 40711"), unless no other code exists.',
          true,
        ),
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
          date: isoDate('Meeting date, only if the syllabus states it for this session.'),
          label: str('Short label as written, e.g. "Day 4" or "Week 3".'),
          evidence: str(
            'This session row\'s heading copied exactly, e.g. "Day 4 (Mon, Dec 28)" or "Day 4".',
            true,
          ),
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
          title: str(
            'Short topic name only — no chapter numbers or section lists (those go in reference/subtopics). E.g. "Vectors", "Linear Transformations (2)". For a track topic, the track chapter title, e.g. "MATLAB: Matrix Solution to Linear Systems".',
          ),
          track: str(
            'Null for the main course content. For a separately numbered software/lab track, its name, e.g. "MATLAB".',
            true,
          ),
          reference: str(
            'This topic\'s own chapter/section numbers from the daily topics column, e.g. "Ch. 1 (1.1–1.3)"; for a track topic "MATLAB Ch. 3". Not textbook references from other columns.',
            true,
          ),
          subtopics: {
            type: T.ARRAY,
            items: { type: T.STRING },
            description:
              'Key subtopics named in the syllabus, e.g. ["Kernel and range", "Composition and invertibility"]. Empty if none are named.',
          },
          taughtOn: isoDate('Date this topic is taught, only if the syllabus ties it to a date.'),
          session: str(
            'Label of the class-session row this topic is listed under, exactly as in sessions[].label (e.g. "Day 4"). Null if none.',
            true,
          ),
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
          session: str(
            'Label of the class-session row this item is held or due in, exactly as in sessions[].label (e.g. "Day 6"). Null if none.',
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
3. Every "evidence" must be ONE continuous passage copied verbatim from the provided text (you may normalise whitespace; never use "..." or "…" to skip text). It must contain the item's name as written and, when a date is given, the date words right next to it.
4. Keep topics in the order the syllabus teaches them. Merge split parts of the same chapter only if the syllabus treats them as one unit; keep parts taught on different days as separate topics. Topics are subject matter only: do not create topics for course overview, review, recitation, Q&A or exam days.
4a. If the course has a separately numbered software, lab or tool track (e.g. "MATLAB Chapter 3: Matrix Solution to Linear Systems" alongside textbook chapters), list EACH of its chapters as its own topic: track set to the track name, reference like "MATLAB Ch. 3", placed in syllabus order right after the main topic taught the same day, with its own taughtOn and an evidence quote that starts at that day's label and runs through the chapter title.
4b. Assessments must be complete: include every quiz and exam AND every deliverable with a due date or week that appears anywhere, including inside a schedule's assignments column (submissions, uploads, proofs of completion, named exercises). Routine per-chapter homework may be omitted.
5. Report a grading component's weight in "grading". Only fill an assessment's own "weight" when that single item has its own percentage (e.g. a final exam that is 30% alone); for one of several quizzes sharing a 20% component, use null and set gradingCategory.
6. When a topic is taught on a dated class day, set taughtOn to that day and make its evidence quote include the day label with the date.
7. Do not include teaching-method percentages (lecture/practice split) in grading.
8. Set "session" on topics and assessments to the label of the class-session row they appear in (it must equal one of sessions[].label), and make their evidence quote include that label. Each session's evidence is its row heading copied exactly.`;

export async function extractOutline(text, { signal } = {}) {
  const clipped = text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;
  // Structure extraction and the consistency audit are independent: start both now.
  // The audit is a bonus: if it fails or is slow, the outline is returned without it.
  const started = Date.now();
  let auditMs = null; // numbers only in the log: never syllabus content
  const auditCtl = new AbortController();
  const auditSignal = signal ? AbortSignal.any([signal, auditCtl.signal]) : auditCtl.signal;
  const audit = findIssues(clipped, { signal: auditSignal })
    .then((r) => {
      auditMs = Date.now() - started;
      return r;
    })
    .catch((err) => {
      console.warn('[consistency] skipped:', err?.status ?? err?.name);
      return null;
    });
  let data, model;
  try {
    ({ data, model } = await generateJson({
      system: SYSTEM,
      prompt: `Syllabus text:\n"""\n${clipped}\n"""`,
      schema: OUTLINE_SCHEMA,
      deadlineMs: 60_000,
      signal,
    }));
  } catch (err) {
    auditCtl.abort(); // no outline, so no point finishing the audit
    throw err;
  }
  const outlineMs = Date.now() - started;
  const issues = await Promise.race([
    audit,
    sleep(Math.max(AUDIT_MIN_GRACE_MS, AUDIT_DEADLINE_MS - outlineMs)).then(() => null),
  ]);
  console.log(`[extract] outline_ms=${outlineMs} audit_ms=${auditMs ?? 'skipped'}`);
  auditCtl.abort(); // stop any further audit retries once we've stopped waiting
  const outline = verifyOutline(data, text, { truncated: clipped.length < text.length });
  return {
    ...outline,
    issues: issues ?? [],
    checks: { ...outline.checks, issuesChecked: !!issues },
    model,
  };
}

// ---------- verification: check the model's claims against the source text ----------

/**
 * Keep a date only if the quote is a real contiguous passage of the syllabus that
 * names this item and gives this date next to it. Otherwise demote it to a suggestion.
 */
function checkDated({ evidence, date, identifiers }, ctx) {
  const evidenceFound = quoteInSource(evidence, ctx.normSource);
  if (!date) return { evidenceFound, date: null, dateCheck: 'none' };
  const v = evidenceFound
    ? verifyDate({ quote: evidence, iso: date, identifiers, ctx: ctx.dates })
    : { ok: false, reason: 'the quote given for it could not be found in the syllabus text' };
  if (v.ok) {
    return {
      evidenceFound,
      date,
      dateCheck: 'verified',
      ...(v.yearAssumed && { yearAssumed: true }),
    };
  }
  return {
    evidenceFound,
    date: null,
    suggestedDate: date,
    dateCheck: 'unverified',
    dateCheckReason: v.reason,
  };
}

const clean = (v) => (typeof v === 'string' ? v.trim() || null : (v ?? null));
/**
 * A topic reference counts by its numbers only ("Sec. 3.1–3.3" → "3.1 3.3"), and only
 * when they are specific: a lone "3" would match almost anywhere.
 */
const refNumbers = (ref) => {
  const nums = ref?.match(/\d+(?:\.\d+)?/g) ?? [];
  return nums.length >= 2 || nums.some((n) => n.includes('.')) ? nums.join(' ') : null;
};
/** A track topic's numbers identify it only next to the track name ("MATLAB 3.1 3.2"). */
const refIdentifier = (ref, track) => {
  const nums = refNumbers(ref);
  return nums && track ? `${track} ${nums}` : nums;
};

const labelRe = (label) =>
  new RegExp(
    `(?<![\\p{L}\\d])${normalize(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`,
    'gu',
  );

/**
 * The session an item is listed under, spelled as the session list spells it — only if
 * its own verified evidence quote shows that label ("Day 1" never matches "Day 10") AND
 * that label is the row the item sits in: the nearest session label before the item's
 * name in the quote. ("Day 1: Vectors. Day 2: Final exam." — the final is Day 2's.)
 * A quote that doesn't name the item (by `identifiers`: its title or name, or a topic's
 * section reference) vouches for nothing: "Day 1: Vectors. Quiz #1." is not Quiz #2's.
 */
export function matchSessionLabel(label, evidence, evidenceFound, sessionLabels, identifiers = []) {
  if (!label || !evidence || !evidenceFound) return null;
  const session = sessionLabels.find((l) => normalize(l) === normalize(label));
  if (!session) return null;
  const q = normalize(evidence);
  const labels = sessionLabels.flatMap((l) =>
    [...q.matchAll(labelRe(l))].map((m) => ({ label: l, end: m.index + m[0].length })),
  );
  if (!labels.some((x) => x.label === session)) return null;
  const occurrences = findItem(q, identifiers);
  if (!occurrences.length) return null;
  // Every row heading printed in the quote ("Day 2", "Week 3") ends the row before it, even
  // one the model left out of its session list (R005): Day 1 must not own Day 2's items.
  const known = (text) => sessionLabels.find((l) => normalize(l) === text) ?? null;
  const rows = [...q.matchAll(new RegExp(ROW_LABEL.source, 'g'))].map((m) => ({
    label: known(m[0]),
    end: m.index + m[0].length,
  }));
  // The nearest heading before the item; on a tie the model's own label spelling wins.
  const owner = (occ) =>
    [...rows, ...labels]
      .filter((x) => x.end <= occ.start)
      .sort((a, b) => a.end - b.end || (a.label ? 1 : -1))
      .at(-1)?.label;
  return occurrences.some((occ) => owner(occ) === session) ? session : null;
}

/** A new row label: a session's scope ends at the next one. */
const ROW_LABEL = /\b(?:day|week|session|lecture|class)\s+\d+/;
/** How far below its session heading an item may sit (same as a heading date's reach). */
const ROW_SCOPE = 250;

/**
 * The session row an item's quote sits in, found from positions in the PDF text: the
 * nearest session heading before the quote, at most ROW_SCOPE characters before it, with
 * no other row label in between. For quotes that leave out their day label — and only when
 * the quote names the item (`identifiers`), so a real quote can't place another topic.
 */
function sessionByPosition(evidence, sessions, normSource, identifiers) {
  // A quote with its own row label is matched by that label, never by position.
  if (ROW_LABEL.test(normalize(evidence))) return null;
  if (!findItem(normalize(evidence ?? ''), identifiers).length) return null;
  const at = quoteSpans(evidence ?? '', normSource)[0]?.start;
  if (at == null) return null;
  // Every heading occurrence that is a whole label ("Session 1" is not in "Session 10").
  const headings = sessions
    .flatMap((s) =>
      (s.evidence ? quoteSpans(s.evidence, normSource) : []).map((h) => ({ ...h, label: s.label })),
    )
    .filter((h) => !/\d/.test(normSource[h.end] ?? ''))
    .sort((a, b) => a.end - b.end);
  const before = headings.filter((h) => h.end <= at);
  const best = before.at(-1);
  // Only inside a row that a later row label closes: text after the last row (optional
  // reading, notes) is not placed by position.
  if (!ROW_LABEL.test(normSource.slice(at))) return null;
  if (!best || at - best.end > ROW_SCOPE) return null;
  if (ROW_LABEL.test(normSource.slice(best.end, at))) return null;
  // Headings back to back (a column-flattened table): rows and content can't be paired.
  const prev = before.at(-2);
  if (prev && !/[\p{L}\d]/u.test(normSource.slice(prev.end, best.start))) return null;
  return best.label;
}

export function verifyOutline(raw, sourceText, { truncated = false } = {}) {
  const ctx = { normSource: normalize(sourceText), dates: dateContext(sourceText) };
  const notes = (raw.notes ?? []).map(String).filter(Boolean);

  // A session's date counts only if its own heading quote, found in the PDF, gives it.
  const sessions = (raw.sessions ?? []).map((s) => {
    const label = clean(s.label) ?? '';
    const chk = checkDated({ evidence: s.evidence, date: s.date, identifiers: [label] }, ctx);
    return {
      label,
      date: chk.date,
      dateSource: chk.date ? 'syllabus' : null,
      ...(chk.yearAssumed && { yearAssumed: true }),
      evidence: clean(s.evidence),
    };
  });
  const sessionLabels = sessions.map((s) => s.label).filter(Boolean);

  const topics = (raw.topics ?? []).map((t) => {
    // What names this topic in a quote: its title, or its section reference (track-qualified).
    const identifiers = [t.title, refIdentifier(t.reference, clean(t.track))];
    const chk = checkDated({ evidence: t.evidence, date: t.taughtOn, identifiers }, ctx);
    return {
      id: randomUUID(),
      title: clean(t.title) ?? 'Untitled topic',
      track: clean(t.track),
      reference: clean(t.reference),
      subtopics: (t.subtopics ?? []).map(String).filter(Boolean),
      taughtOn: chk.date,
      taughtOnCheck: chk.dateCheck,
      ...(chk.yearAssumed && { yearAssumed: true }),
      ...(chk.suggestedDate && {
        suggestedTaughtOn: chk.suggestedDate,
        taughtOnReason: chk.dateCheckReason,
      }),
      // A rejected date of its own means the item's placement is in doubt: no session link.
      session:
        chk.dateCheck === 'unverified'
          ? null
          : (matchSessionLabel(
              clean(t.session),
              t.evidence,
              chk.evidenceFound,
              sessionLabels,
              identifiers,
            ) ??
            (chk.evidenceFound
              ? sessionByPosition(t.evidence, sessions, ctx.normSource, identifiers)
              : null)),
      evidence: clean(t.evidence),
      evidenceFound: chk.evidenceFound,
    };
  });

  const assessments = (raw.assessments ?? []).map((a) => {
    const chk = checkDated({ evidence: a.evidence, date: a.date, identifiers: [a.name] }, ctx);
    return {
      id: randomUUID(),
      name: clean(a.name) ?? 'Unnamed assessment',
      kind: a.kind ?? 'other',
      date: chk.date,
      dateText: clean(a.dateText),
      session:
        chk.dateCheck === 'unverified'
          ? null
          : matchSessionLabel(clean(a.session), a.evidence, chk.evidenceFound, sessionLabels, [
              a.name,
            ]),
      weight: Number.isFinite(a.weight) ? a.weight : null,
      gradingCategory: clean(a.gradingCategory),
      coverage: clean(a.coverage),
      evidence: clean(a.evidence),
      evidenceFound: chk.evidenceFound,
      dateCheck: chk.dateCheck,
      ...(chk.yearAssumed && { yearAssumed: true }),
      ...(chk.suggestedDate && {
        suggestedDate: chk.suggestedDate,
        dateCheckReason: chk.dateCheckReason,
      }),
    };
  });

  const grading = (raw.grading ?? [])
    .filter((g) => Number.isFinite(g.weight) && g.weight > 0)
    .map((g) => ({ id: randomUUID(), component: clean(g.component) ?? '?', weight: g.weight }));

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
