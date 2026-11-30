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

/** Max characters between an item's mention and the date that belongs to it. */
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

/**
 * Every date mention in normalized text: { index, end, month (0-11), day, year?, weekday? }.
 * Formats: "Mon, Dec 28", "December 28, 2026", "28 Dec 2026", "28th of December", "12/28[/2026]".
 */
export function findDateMentions(norm) {
  const out = [];
  const wd = `(?:(${WEEKDAY_RE})\\.?,?\\s+)?`;
  const day = `(\\d{1,2})(?:st|nd|rd|th)?`;
  const year = `(?:,?\\s+(\\d{4}))?`;
  const patterns = [
    [
      new RegExp(`\\b${wd}(${MONTH_RE})\\.?\\s+${day}\\b${year}`, 'g'),
      (m) => [m[1], m[2], m[3], m[4]],
    ],
    [
      new RegExp(`\\b${wd}${day}\\s+(?:of\\s+)?(${MONTH_RE})\\b\\.?${year}`, 'g'),
      (m) => [m[1], m[3], m[2], m[4]],
    ],
  ];
  for (const [re, pick] of patterns) {
    for (const m of norm.matchAll(re)) {
      const [w, mon, d, y] = pick(m);
      const month = monthIndex(mon);
      if (month < 0 || +d < 1 || +d > 31) continue;
      out.push({
        index: m.index,
        end: m.index + m[0].length,
        month,
        day: +d,
        year: y ? +y : null,
        weekday: w ? weekdayIndex(w) : null,
      });
    }
  }
  for (const m of norm.matchAll(/(?<![\d./])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?![\d/])/g)) {
    if (+m[1] < 1 || +m[1] > 12 || +m[2] < 1 || +m[2] > 31) continue;
    out.push({
      index: m.index,
      end: m.index + m[0].length,
      month: +m[1] - 1,
      day: +m[2],
      year: m[3] ? +m[3] : null,
      weekday: null,
    });
  }
  return out.sort((a, b) => a.index - b.index);
}

/** Span of fully dated (day, month, year) mentions in the syllabus itself, or null. */
export function termBounds(sourceText) {
  const full = findDateMentions(normalize(sourceText))
    .filter((m) => m.year)
    .map((m) => Date.UTC(m.year, m.month, m.day));
  if (!full.length) return null;
  return { min: new Date(Math.min(...full)), max: new Date(Math.max(...full)) };
}

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'its', 'part']);

/** Distinctive words (≥3 letters) and standalone numbers of a name. */
function tokens(s) {
  const n = normalize(s);
  return {
    words: [...new Set(n.match(/\p{L}{3,}/gu) ?? [])].filter((w) => !STOP.has(w)),
    numbers: [...new Set(n.match(/\d+(?:\.\d+)?/g) ?? [])],
  };
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const numRe = (n) => new RegExp(`(?<![\\d.])${esc(n)}(?![\\d]|\\.\\d)`);
const wordRe = (w) => new RegExp(`(?<!\\p{L})${esc(w)}(?!\\p{L})`, 'u');

/**
 * Position in `q` where it identifies the item, or -1. Every distinctive word
 * and every number of at least one identifier must be present.
 */
function locateItem(q, identifiers) {
  for (const id of identifiers) {
    if (!id) continue;
    const { words, numbers } = tokens(id);
    if (!words.length && !numbers.length) continue;
    const res = [...words.map(wordRe), ...numbers.map(numRe)];
    const hits = res.map((re) => q.search(re));
    if (!hits.every((h) => h >= 0)) continue;
    // Prefer where the whole name appears; else where its first token does.
    const whole = q.indexOf(normalize(id));
    return whole >= 0 ? whole : Math.min(...hits);
  }
  return -1;
}

/** Sentence break between two positions ("Quiz 1 on Oct 2. Essay due Oct 9"). */
const SENTENCE_BREAK = /[.;!?]\s/;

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
 * The date that belongs to the item at `at`:
 * 1. the first date after it in the same sentence, within NEAR ("Essay due Oct 9"), else
 * 2. the nearest date before it, if that date is a heading within HEADING_SCOPE
 *    ("Day 4 (Mon, Dec 28): Quiz #1") or is CLOSE in the same sentence.
 * "Quiz 1 on Oct 2. Essay …" gives the essay no date.
 */
function dateFor(q, at, mentions) {
  const after = mentions.find(
    (m) => m.index >= at && m.index - at <= NEAR && !SENTENCE_BREAK.test(q.slice(at, m.index)),
  );
  if (after) return after;
  const before = mentions.filter((m) => m.end <= at).at(-1);
  if (!before) return null;
  const gap = at - before.end;
  if (HEADING_AFTER.test(q.slice(before.end)) && gap <= HEADING_SCOPE) return before;
  if (gap <= CLOSE && !SENTENCE_BREAK.test(q.slice(before.end, at))) return before;
  return null;
}

/**
 * Is `iso` the date the quote gives for this item?
 * - the quote must identify the item (name words + numbers, or a reference's numbers),
 * - the date that belongs to that spot (see dateFor) must be `iso`'s month/day,
 * - a weekday next to it must match,
 * - a year next to it must match; otherwise the date must lie within the syllabus's own
 *   fully dated span (± MARGIN_DAYS). With no dated span at all, the year is assumed.
 */
export function verifyDate({ quote, iso, identifiers, bounds }) {
  const d = parseIso(iso);
  if (!d) return { ok: false, reason: 'it is not a valid date' };
  const q = normalize(quote);

  const at = locateItem(q, identifiers);
  if (at < 0) return { ok: false, reason: 'the quoted text does not name this item' };

  const mentions = findDateMentions(q);
  if (!mentions.length) return { ok: false, reason: 'the quoted text does not give a date' };
  const nearest = dateFor(q, at, mentions);
  if (!nearest) return { ok: false, reason: 'the date in the quote is not next to this item' };
  if (nearest.month !== d.getUTCMonth() || nearest.day !== d.getUTCDate()) {
    return { ok: false, reason: 'the date next to this item in the syllabus is a different day' };
  }
  if (nearest.weekday !== null && nearest.weekday !== d.getUTCDay()) {
    return {
      ok: false,
      reason: `the syllabus says it is a ${WEEKDAYS[nearest.weekday][0]}, but ${fmt(d)} is not`,
    };
  }
  if (nearest.year !== null) {
    return nearest.year === d.getUTCFullYear()
      ? { ok: true }
      : { ok: false, reason: `the syllabus gives the year ${nearest.year}` };
  }
  if (!bounds) return { ok: true, yearAssumed: true };
  const lo = bounds.min.getTime() - MARGIN_DAYS * DAY_MS;
  const hi = bounds.max.getTime() + MARGIN_DAYS * DAY_MS;
  if (d.getTime() < lo || d.getTime() > hi) {
    return {
      ok: false,
      reason: `${fmt(d)} is outside the course dates (${fmt(bounds.min)} – ${fmt(bounds.max)})`,
    };
  }
  return { ok: true };
}
