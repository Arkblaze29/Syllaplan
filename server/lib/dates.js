// Deterministic checks that a date the AI reported is really stated in the
// syllabus for that item. The AI's own output is never used as evidence.
import { normalize } from './text.js';

const MONTHS = [
  ['january', 'jan'],
  ['february', 'feb'],
  ['march', 'mar'],
  ['april', 'apr'],
  ['may'],
  ['june', 'jun'],
  ['july', 'jul'],
  ['august', 'aug'],
  ['september', 'sept', 'sep'],
  ['october', 'oct'],
  ['november', 'nov'],
  ['december', 'dec'],
];
const WEEKDAYS = [
  ['sunday', 'sun'],
  ['monday', 'mon'],
  ['tuesday', 'tues', 'tue'],
  ['wednesday', 'wed'],
  ['thursday', 'thurs', 'thur', 'thu'],
  ['friday', 'fri'],
  ['saturday', 'sat'],
];
const MONTH_RE = MONTHS.flat().join('|');
const WEEKDAY_RE = WEEKDAYS.flat().join('|');
const monthIndex = (m) => MONTHS.findIndex((names) => names.includes(m));
const weekdayIndex = (w) => WEEKDAYS.findIndex((names) => names.includes(w));

/** Max characters between the end of an item's name and a date that follows it. */
const NEAR = 80;
/** Dates may fall this many days outside the span of full dates printed in the syllabus. */
const MARGIN_DAYS = 31;
const DAY_MS = 86_400_000;

export function parseIso(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
}

const fmt = (d) =>
  d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

const validDay = (month, day) => month >= 0 && month <= 11 && day >= 1 && day <= 31;
const fullYear = (y) => (y == null ? null : y.length === 2 ? 2000 + +y : +y);

// ---------------------------------------------------------------- date mentions

const WD = `(?:(${WEEKDAY_RE})\\.?,?\\s+)?`;
/** "d/m", "m/d", "d/m/yy(yy)"; dash or dot separators only with a year ("1-2" is a range). */
const SHORT_NUMERIC = new RegExp(
  `\\b${WD}(?<![\\d./-])(\\d{1,2})(?:/(\\d{1,2})(?:/(\\d{2}|\\d{4}))?|([.-])(\\d{1,2})\\5(\\d{2}|\\d{4}))(?![\\d]|[./-]\\d)`,
  'g',
);

/**
 * Day/month order used by the syllabus's numeric dates: 'dmy' if any has a first
 * number over 12 ("15/9"), 'mdy' if any has a second number over 12 ("9/15"),
 * null if none or both (then an ambiguous "1/4" is not read either way).
 */
export function numericOrder(norm) {
  let dmy = false;
  let mdy = false;
  for (const m of norm.matchAll(SHORT_NUMERIC)) {
    const a = +m[2];
    const b = +(m[3] ?? m[6]);
    if (a > 12 && b <= 12) dmy = true;
    if (b > 12 && a <= 12) mdy = true;
  }
  return dmy === mdy ? null : dmy ? 'dmy' : 'mdy';
}

/**
 * Every date mention in normalized text:
 * { index, end, month (0-11), day, year?, weekday?, ambiguous?, text }.
 * Formats: "Mon, Dec 28", "December 28, 2026", "28 Dec 2026", "28th of December",
 * "2026-12-28", "2026.12.28", "2026년 12월 28일", "12월 28일", "28/12/2026", "12/28/26", "1/4".
 */
export function findDateMentions(norm, order = numericOrder(norm)) {
  const out = [];
  const push = (m, month, day, year, weekday, extra = {}) => {
    if (!validDay(month, day)) return;
    out.push({
      index: m.index,
      end: m.index + m[0].length,
      month,
      day,
      year: fullYear(year),
      weekday: weekday ? weekdayIndex(weekday) : null,
      text: m[0],
      ...extra,
    });
  };

  const day = `(\\d{1,2})(?:st|nd|rd|th)?`;
  const year = `(?:,?\\s+(\\d{4}))?`;
  for (const m of norm.matchAll(new RegExp(`\\b${WD}(${MONTH_RE})\\.?\\s+${day}\\b${year}`, 'g'))) {
    push(m, monthIndex(m[2]), +m[3], m[4], m[1]);
  }
  for (const m of norm.matchAll(
    new RegExp(`\\b${WD}${day}\\s+(?:of\\s+)?(${MONTH_RE})\\b\\.?${year}`, 'g'),
  )) {
    push(m, monthIndex(m[3]), +m[2], m[4], m[1]);
  }
  // Year first: ISO and Korean-style dotted/slashed dates.
  for (const m of norm.matchAll(
    new RegExp(`\\b${WD}(?<![\\d./-])(\\d{4})([./-])(\\d{1,2})\\3(\\d{1,2})\\.?(?![\\d])`, 'g'),
  )) {
    push(m, +m[4] - 1, +m[5], m[2], m[1]);
  }
  for (const m of norm.matchAll(/(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일/g)) {
    push(m, +m[2] - 1, +m[3], m[1], null);
  }
  // Short numeric dates: order from the number itself, else from the whole syllabus.
  for (const m of norm.matchAll(SHORT_NUMERIC)) {
    const a = +m[2];
    const b = +(m[3] ?? m[6]);
    const y = m[4] ?? m[7];
    const dayFirst = a > 12 ? true : b > 12 ? false : order ? order === 'dmy' : null;
    if (dayFirst === null) {
      if (a === b)
        push(m, a - 1, a, y, m[1]); // "3/3" is the same either way
      else push(m, a - 1, b, y, m[1], { ambiguous: { month: b - 1, day: a } });
    } else if (dayFirst) push(m, b - 1, a, y, m[1]);
    else push(m, a - 1, b, y, m[1]);
  }
  return out.sort((a, b) => a.index - b.index);
}

/** What may sit between the two ends of a printed date range. */
const RANGE_GAP = /^\s*(?:[-–—~]|to|through|thru|until|till)\s*$/;
/**
 * A range is the course's schedule only when its WHOLE heading is a schedule label:
 * "Course: …", "Course dates: …", "Classes run from …", "Semester: …", "Lectures (…)",
 * "Week 3 …". Anything else in the heading — "Previous semester:", "Archived course:",
 * "Dataset collection schedule, Week 1:" — means it is not this course's schedule.
 */
const SCHEDULE_HEADING =
  /^\s*(?:[•·*-]\s*)?(?:course|class(?:es)?|semester|term|quarter|trimester|lectures?|teaching|instruction|(?:week|session|module|unit|lecture|day)\s+\d+)(?:\s+(?:dates?|period|schedule|runs?|meets?|held))?\s*(?:[:(–—-]\s*)?(?:from\s+)?$/;
/**
 * The heading in front of the date at `at` in line-preserving text, or null when it may be
 * the tail of a longer one. The heading is the text since the last sentence end on the date's
 * line, or, when the date starts its line, the line above. It is whole only if it starts the
 * document or follows a sentence end; after a line that just stops ("Previous", "Dataset
 * collection schedule,", "REFERENCE") it may finish a wrapped heading or sit in someone else's
 * table, and the text alone can't tell — repeated "Week 1 / Week 2" rows included.
 */
function headingBefore(text, at) {
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  let lineAt = lineStart;
  let line = text.slice(lineStart, at);
  if (!line.trim() && lineStart > 0) {
    lineAt = text.lastIndexOf('\n', lineStart - 2) + 1;
    line = text.slice(lineAt, lineStart - 1);
  }
  const end = [...line.matchAll(/[.;!?](?=\s)/g)].at(-1);
  if (end) return line.slice(end.index + 1);
  if (lineAt === 0) return line;
  const above = text.slice(text.lastIndexOf('\n', lineAt - 2) + 1, lineAt - 1).trimEnd();
  return /[.;!?]$/.test(above) ? line : null;
}

const SEASON = 'fall|autumn|spring|summer|winter';
/** A printed term: "Fall 2026", "Winter 2026-2027", "2026-2027 Winter", "2026 Spring". */
const TERM = new RegExp(
  `\\b(?:(?:${SEASON})\\s+(\\d{4})(?:\\s*[-/]\\s*(\\d{2}|\\d{4}))?|(\\d{4})(?:\\s*[-/]\\s*(\\d{2}|\\d{4}))?\\s+(?:${SEASON}))\\b`,
  'g',
);

/** Allowed right before a term in its clause: nothing, or a term label ("Term:", "Semester:"). */
const TERM_BEFORE = /^\s*(?:(?:(?:course|academic)\s+)?(?:term|semester|session|quarter)\s*:\s*)?$/;
/** Allowed right after it: nothing, or the kind of term ("Fall 2026 semester"). */
const TERM_AFTER = /^\s*(?:semester|term|session|quarter)?\s*$/;
/** The syllabus's own title, which names the course's term after it. */
const SYLLABUS_TITLE = /^\s*(?:course\s+)?syllabus\s*[:,–—-]?\s*$/;
/** After a title's term, the study programme it names: "Winter Abroad at Yonsei". */
const PROGRAMME =
  /^\s*(?:(?:study\s+)?abroad|exchange|intensive)(?:\s+(?:program(?:me)?|session))?(?:\s+(?:at|in)\s+\p{L}+)?\s*$/u;
/**
 * A line that plainly starts new course content, so it can't be the rest of the line above.
 * Only whole structures count, never a recognised first word or date alone:
 * - an item or schedule label ending in a colon, or alone on its line ("Quiz #1:",
 *   "Instructor:", "Week 2", "Day 4 (Mon, Dec 28):");
 * - a dated row: a date, then a colon or dash, then an item ("Mon, Sep 15: Quiz #1").
 * "September 15 enrolment snapshot." or "September 15: enrolment snapshot." may still be the
 * clause going on.
 */
const LABEL =
  'quiz|exam|midterm|final|test|assignment|homework|hw|project|lab|lecture|class|week|day|session|module|unit|chapter|topic|instructor|professor|lecturer|ta|tutor|office hours|email|room|location|time|schedule|course year';
const ITEM =
  'quiz|exam|midterm|final|test|assignment|homework|hw|project|lab|presentation|lecture|class|no class|holiday';
const DATE_START = `(?:(?:${WEEKDAY_RE})\\.?,?\\s+(?:(?:${MONTH_RE})\\.?\\s+\\d{1,2}|\\d{1,2}(?:/\\d{1,2})?)|(?:${MONTH_RE})\\.?\\s+\\d{1,2})\\b`;
const NEW_CONTENT = new RegExp(
  `^(?:[•·*-]\\s*)?(?:(?:${LABEL})(?:\\s*#?\\d+[a-z]?)?(?:\\s*\\([^)]*\\))?\\s*(?::|$)|${DATE_START}\\s*[:-]\\s*(?:${ITEM})\\b)`,
);

/** The text's lines, with the index of the line each character offset is on. */
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length - 1;

/**
 * A running header: `header` (one or more whole lines) printed at least twice, above different
 * lines each time — so the header's last line is complete, not wrapped onto the line below.
 */
function isRunningHeader(lines, header) {
  const below = new Set();
  let seen = 0;
  for (let i = 0; i + header.length < lines.length; i++) {
    if (header.every((h, k) => lines[i + k] === h)) {
      seen++;
      below.add(lines[i + header.length]);
    }
  }
  return seen >= 2 && below.size >= 2;
}

/**
 * Is the term at match `m` (in line-preserving text) the course's own? Its clause must be just
 * the term, and must start cleanly:
 * - after the syllabus's title ("Course Syllabus\n2026-2027 Winter Abroad at Yonsei",
 *   "Course Syllabus 2026-2027 Winter"), where the study programme may follow it; or
 * - perhaps labelled ("Term: Fall 2026", "Fall 2026 semester"), at the start of the text,
 *   after a sentence end, or below a line that ends one (not "Previously offered\nFall 2020").
 * Any other words in the clause — "Previously offered", "Case study:", "survey", "cohort",
 * "archived syllabus" — mean it is some other term. A clause left open at the end of its line
 * counts only when the next line plainly starts new content (NEW_CONTENT), or, under the
 * title, when the title block is a running header above different lines on each page.
 * Otherwise the student confirms the year.
 */
function isCourseTerm(text, m) {
  const lineStart = text.lastIndexOf('\n', m.index - 1) + 1;
  const lineEnd = text.indexOf('\n', m.index) < 0 ? text.length : text.indexOf('\n', m.index);
  const line = text.slice(lineStart, lineEnd);
  const at = m.index - lineStart;
  const after = at + m[0].length;
  const lines = text.split('\n');
  const n = lineAt(text, lineStart);

  const titleOnLine = SYLLABUS_TITLE.test(line.slice(0, at));
  const titleAbove = !line.slice(0, at).trim() && n > 0 && SYLLABUS_TITLE.test(lines[n - 1]);

  const ends = [...line.slice(0, at).matchAll(/[.;!?](?=\s)/g)];
  const start = ends.length ? ends.at(-1).index + 1 : 0;
  const next = line.slice(after).search(/[.;!?](?=\s|$)/);
  const end = next < 0 ? line.length : after + next;
  const tail = line.slice(after, end);
  if (titleOnLine || titleAbove) {
    if (!TERM_AFTER.test(tail) && !PROGRAMME.test(tail)) return false;
  } else {
    if (!TERM_BEFORE.test(line.slice(start, at)) || !TERM_AFTER.test(tail)) return false;
    if (!(ends.length > 0 || n === 0 || /[.;!?]$/.test(lines[n - 1].trimEnd()))) return false;
  }

  // No sentence end after the term on its line: a PDF wrap may carry the clause on
  // ("Fall 2025\ncohort results."), so the line below must plainly start something new.
  if (next < 0 && n + 1 < lines.length && !NEW_CONTENT.test(lines[n + 1].trim())) {
    const header = titleAbove ? [lines[n - 1], line] : [line];
    if (!(titleOnLine || titleAbove) || !isRunningHeader(lines, header)) return false;
  }
  return true;
}

/**
 * The years of the course's own term: [first, last] — a single-year term allows the year
 * either side (a winter term across New Year, January finals). null unless exactly one term
 * is the course's (see isCourseTerm) and no other term printed anywhere disagrees with it
 * ("Fall 2026 … previously offered Fall 2020" settles nothing).
 */
function termYears(text) {
  const owned = new Set();
  const all = new Set();
  for (const m of text.matchAll(TERM)) {
    const a = +(m[1] ?? m[3]);
    const bRaw = m[2] ?? m[4];
    const b = bRaw ? (bRaw.length === 2 ? Math.floor(a / 100) * 100 + +bRaw : +bRaw) : null;
    const years = b && b > a && b - a <= 1 ? `${a}-${b}` : `${a - 1}-${a + 1}`;
    all.add(years);
    if (isCourseTerm(text, m)) owned.add(years);
  }
  if (owned.size !== 1 || all.size !== 1) return null;
  return [...owned][0].split('-').map(Number);
}

/**
 * What the syllabus itself says about dates, computed once per document:
 * - span: earliest/latest end of a fully dated range whose whole heading is a schedule label
 *   and starts cleanly ("Course: Sep 1, 2026 – Dec 20, 2026", "Fall 2026.\nWeek 3 …"); lone
 *   full dates, ranges under any other heading, and rows of a table whose owner the text
 *   doesn't show (however many rows) don't count,
 * - termYears: [first, last] year of the one term printed ("Fall 2026", "2026-2027 Winter"),
 *   or null; with a weekday printed next to an item it settles that item's year,
 * - courseYears: [y-1, y+1] around the latest plausible year printed anywhere ("Fall 2026"
 *   → its January finals; "Spring 2027" → a December start). It only rules years out: a date
 *   accepted through it still carries yearAssumed,
 * - order: numeric date order ('dmy' | 'mdy' | null).
 */
export function dateContext(sourceText) {
  const norm = normalize(sourceText);
  const order = numericOrder(norm);
  // Only full dates printed as a range under a schedule label ("Course: September 1, 2026 to
  // December 20, 2026", "Week 1 December 22, 2026 ~ December 24, 2026") are the course's own
  // dates. A lone full date (a textbook's publication, a "last updated") or a range under
  // another heading (a dataset's collection period) says nothing about when the course runs.
  // Line breaks are kept here so a heading is read whole, not as the tail of a longer one.
  const lines = (sourceText ?? '')
    .split(/\r?\n/)
    .map((l) => normalize(l))
    .filter(Boolean)
    .join('\n');
  const mentions = findDateMentions(lines, order);
  const full = [];
  for (let i = 0; i + 1 < mentions.length; i++) {
    const [a, b] = [mentions[i], mentions[i + 1]];
    if (!a.year || !b.year || a.ambiguous || b.ambiguous) continue;
    const from = Date.UTC(a.year, a.month, a.day);
    const to = Date.UTC(b.year, b.month, b.day);
    if (to < from || !RANGE_GAP.test(lines.slice(a.end, b.index))) continue;
    const heading = headingBefore(lines, a.index);
    if (heading !== null && SCHEDULE_HEADING.test(heading)) full.push(from, to);
  }
  const span = full.length
    ? { min: new Date(Math.min(...full)), max: new Date(Math.max(...full)) }
    : null;
  const thisYear = new Date().getUTCFullYear();
  const years = (norm.match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g) ?? [])
    .map(Number)
    .filter((y) => y <= thisYear + 5);
  const latest = years.length ? Math.max(...years) : null;
  return {
    span,
    courseYears: latest ? [latest - 1, latest + 1] : null,
    termYears: termYears(lines),
    order,
  };
}

// ---------------------------------------------------------------- item identity

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'its', 'part', 'of', 'to']);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A regex matching the item's name as one compact phrase: its distinctive words in
 * order, at most a few connector characters apart (no sentence break), and each
 * number directly attached to what precedes it ("quiz #2", "structure (2)",
 * "3.1–3.3"). "Quiz … (2)" therefore does not identify "Quiz #2".
 */
function namePattern(id) {
  const toks = (normalize(id).match(/\p{L}+|\d+(?:\.\d+)?/gu) ?? []).filter(
    (t) => /\d/.test(t) || (t.length >= 3 && !STOP.has(t)),
  );
  if (!toks.length) return null;
  let src = '';
  toks.forEach((t, i) => {
    const isNum = /\d/.test(t);
    if (i > 0) {
      const prevNum = /\d/.test(toks[i - 1]);
      src += isNum
        ? prevNum
          ? '[^\\p{L}.;!?]{1,6}' // "3.1–3.3", "4.1, 4.2"
          : '[^\\p{L}\\d.;!?]{0,3}' // "quiz #2", "exam 2", "(2)"
        : '(?:(?![.;!?]\\s)[\\s\\S]){1,15}?'; // short connector, e.g. " and ", ", 3.5 "; no sentence break
    }
    src += isNum ? `(?<![\\d.])${esc(t)}(?!\\d|\\.\\d)` : `(?<!\\p{L})${esc(t)}(?!\\p{L})`;
  });
  return new RegExp(src, 'gu');
}

/** Every place in `q` where one of the identifiers names the item: [{ start, end }]. */
export function findItem(q, identifiers) {
  for (const id of identifiers) {
    const re = id && namePattern(id);
    if (!re) continue;
    const hits = [...q.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
    if (hits.length) return hits;
  }
  return [];
}

// ---------------------------------------------------------------- date ownership

const SENTENCE_BREAK = /[.;!?]\s/;
/** Another assessment or a row label between an item and a later date: not its date. */
const OTHER_ITEM =
  /\b(?:quiz(?:zes)?|exams?|tests?|mid-?terms?|finals?|assignments?|homework|projects?|essays?|papers?|presentations?|labs?|reports?)\b|#\s*\d|\b(?:day|week|session|lecture|class|module|unit)\s+\d+/;
/** A new row ("Day 5:", "Week 3") ends the scope of an earlier heading date. */
const ROW_LABEL = /\b(?:day|week|session|lecture|class|module|unit)\s+\d+\b/;
/**
 * A date used as a heading: "Day 2 (Wed, Dec 23): …", "Dec 28: …", "Dec 28 – …",
 * "(Sat, Jan 2, make-up): …" (a short comma clause before the colon is allowed).
 */
const HEADING_AFTER = /^(?:,[^.:;()]{1,25})?\)?\s*[:–—-]/;
/** How far a heading date can govern the items listed under it. */
const HEADING_SCOPE = 250;
/** A plain earlier date must be this close and in the same sentence ("Dec 28 Quiz 1"). */
const CLOSE = 30;

/**
 * The date that belongs to one occurrence of the item, or null:
 * 1. the first date after it, within NEAR, same sentence, with no other item in between
 *    ("Essay due Oct 9"; not "Quiz #1, Quiz #2 on Dec 29" for Quiz #1), else
 * 2. the nearest date before it, if it is a heading within HEADING_SCOPE with no new row
 *    label in between ("Day 4 (Mon, Dec 28): Quiz #1"; not "…Dec 28: x. Day 5: Final"),
 *    or CLOSE in the same sentence.
 */
function dateFor(q, occ, mentions) {
  const after = mentions.find((m) => m.index >= occ.end && m.index - occ.end <= NEAR);
  if (after) {
    const gap = q.slice(occ.end, after.index);
    if (!SENTENCE_BREAK.test(gap) && !OTHER_ITEM.test(gap)) return after;
  }
  const before = mentions.filter((m) => m.end <= occ.start).at(-1);
  if (!before) return null;
  const gap = q.slice(before.end, occ.start);
  if (
    HEADING_AFTER.test(q.slice(before.end)) &&
    gap.length <= HEADING_SCOPE &&
    !ROW_LABEL.test(gap)
  ) {
    return before;
  }
  if (gap.length <= CLOSE && !SENTENCE_BREAK.test(gap)) return before;
  return null;
}

const sameDay = (m, d) => m.month === d.getUTCMonth() && m.day === d.getUTCDate();

/**
 * Is `iso` the date the quote gives for this item?
 * - the quote must name the item as a compact phrase (see namePattern),
 * - every occurrence of the item that has a date (see dateFor) must give `iso`'s day,
 * - a weekday next to it must match; a numeric date whose order the syllabus doesn't
 *   settle ("1/4") is not accepted,
 * - the year: every year written next to it must agree and match; else the date must lie
 *   within the syllabus's fully dated span (± MARGIN_DAYS), and the year counts as found only
 *   if that day and month fall in the span in one year alone; otherwise it is accepted with
 *   yearAssumed so the student confirms it (a year printed elsewhere, like "Fall 2026", only
 *   rules years out).
 */
export function verifyDate({ quote, iso, identifiers, ctx = {} }) {
  const d = parseIso(iso);
  if (!d) return { ok: false, reason: 'it is not a valid date' };
  const q = normalize(quote);

  const occurrences = findItem(q, identifiers);
  if (!occurrences.length) return { ok: false, reason: 'the quoted text does not name this item' };
  const mentions = findDateMentions(q, ctx.order ?? numericOrder(q));
  if (!mentions.length) return { ok: false, reason: 'the quoted text does not give a date' };

  const owned = occurrences.map((o) => dateFor(q, o, mentions)).filter(Boolean);
  if (!owned.length) return { ok: false, reason: 'the date in the quote is not next to this item' };
  const amb = owned.find((m) => m.ambiguous);
  if (amb) {
    return {
      ok: false,
      reason: `the syllabus writes it as "${amb.text.trim()}", which could be read as day/month or month/day`,
    };
  }
  if (!owned.every((m) => sameDay(m, d))) {
    return { ok: false, reason: 'the date next to this item in the syllabus is a different day' };
  }
  const m = owned.find((x) => x.weekday !== null && x.weekday !== d.getUTCDay());
  if (m) {
    return {
      ok: false,
      reason: `the syllabus says it is a ${WEEKDAYS[m.weekday][0]}, but ${fmt(d)} is not`,
    };
  }

  // Every year printed next to this item counts: two different ones settle nothing.
  const stated = [...new Set(owned.map((x) => x.year).filter((y) => y !== null))].sort();
  if (stated.length > 1) {
    return {
      ok: false,
      reason: `the syllabus gives this item two different years (${stated.join(' and ')})`,
    };
  }
  if (stated.length) {
    return stated[0] === d.getUTCFullYear()
      ? { ok: true }
      : { ok: false, reason: `the syllabus gives the year ${stated[0]}` };
  }
  // The item's own printed weekday ("Day 4 (Mon, Dec 28)", already checked to match) settles its
  // year when exactly one year of the syllabus's one printed term has that day on that weekday.
  // This is evidence about the item itself, so no other table's dates can lend it.
  let weekdayPins = false;
  if (ctx.termYears && owned.some((x) => x.weekday !== null)) {
    const [first, last] = ctx.termYears;
    const fits = [];
    for (let y = first; y <= last; y++) {
      if (parseIso(`${y}-${iso.slice(5)}`)?.getUTCDay() === d.getUTCDay()) fits.push(y);
    }
    weekdayPins = fits.length === 1 && fits[0] === d.getUTCFullYear();
  }
  if (ctx.span) {
    const lo = ctx.span.min.getTime() - MARGIN_DAYS * DAY_MS;
    const hi = ctx.span.max.getTime() + MARGIN_DAYS * DAY_MS;
    if (d.getTime() < lo || d.getTime() > hi) {
      return {
        ok: false,
        reason: `${fmt(d)} is outside the course dates (${fmt(ctx.span.min)} – ${fmt(ctx.span.max)})`,
      };
    }
    // The span only settles the year if this day and month fall inside it in one year alone.
    // A span stretched by an unrelated date (a textbook's 2024) or one covering two Septembers
    // leaves more than one year possible, so the student confirms it.
    const inSpan = (y) => {
      const c = parseIso(`${y}-${iso.slice(5)}`);
      return c && c.getTime() >= lo && c.getTime() <= hi;
    };
    const first = new Date(lo).getUTCFullYear();
    const last = new Date(hi).getUTCFullYear();
    let possible = 0;
    for (let y = first; y <= last; y++) if (inSpan(y)) possible++;
    return possible === 1 || weekdayPins ? { ok: true } : { ok: true, yearAssumed: true };
  }
  // Years printed in the syllabus rule a year out before the weekday can settle it: the
  // weekday never overrides contrary evidence.
  if (ctx.courseYears) {
    const [lo, hi] = ctx.courseYears;
    const y = d.getUTCFullYear();
    if (y < lo || y > hi) {
      return { ok: false, reason: `the syllabus is for ${lo + 1}, not ${y}` };
    }
  }
  if (weekdayPins) return { ok: true };
  // A year printed elsewhere (a term, a textbook edition) only narrows the range: the date's own
  // year is still a guess, so the student confirms it.
  return { ok: true, yearAssumed: true };
}
