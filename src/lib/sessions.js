// Class-session dates for syllabi that number their sessions ("Day 1 … Day 10") but give
// no calendar dates. Dates are calculated from the student's start date and class days,
// and are always marked dateSource: 'calculated' — never as found in the syllabus.
import { addDays, weekday } from './isoDate.js';

/** Lookup key for a session label: "  Day   4 " → "day 4". */
export const sessionKey = (label) => (label ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Sessions exist, but the syllabus itself dates none of them (dates the student typed or
 * calculated, or old unverified ones, don't count).
 */
export const isDateless = (sessions) =>
  Array.isArray(sessions) &&
  sessions.length > 0 &&
  !sessions.some((s) => s.date && s.dateSource === 'syllabus');

/** A dateless syllabus whose dates haven't been calculated from a start date yet. */
export const needsStartDate = (sessions) =>
  isDateless(sessions) && !sessions.some((s) => s.dateSource === 'calculated');

/**
 * Sessions whose date is not after every earlier session's date (moved before, or onto,
 * an earlier class). Returns their indices; the calendar must be fixed before it's trusted.
 */
export function sessionOrderProblems(sessions) {
  const out = [];
  let latest = null;
  sessions.forEach((s, i) => {
    if (!s.date) return;
    if (latest && s.date <= latest) out.push(i);
    else latest = s.date;
  });
  return out;
}

/** The first class day on or after `iso` (null if there are no class days). */
function classDayFrom(iso, classDays) {
  for (let i = 0; i < 7; i++) {
    const d = addDays(iso, i);
    if (classDays.includes(weekday(d))) return d;
  }
  return null;
}

/** Fixed dates (from the syllabus or set by the student) are never recalculated. */
const isFixed = (s) => s.date && (s.dateSource === 'user' || s.dateSource === 'syllabus');

/**
 * Give every non-fixed session the next class day, in order, starting from `start`.
 * Fixed sessions keep their date and the ones after them continue from it.
 */
export function calcSessionDates(sessions, { start, classDays }) {
  if (!start || !classDays?.length) return sessions;
  let cursor = null;
  return sessions.map((s) => {
    if (isFixed(s)) {
      cursor = s.date;
      return s;
    }
    const date = classDayFrom(cursor ? addDays(cursor, 1) : start, classDays);
    cursor = date;
    return { ...s, date, dateSource: 'calculated', yearAssumed: false };
  });
}

/**
 * Calculate again from a new start date: replaces every date the student set or calculated
 * before (only syllabus dates stay), so the calendar can't end up out of order.
 */
export function recalcSessionDates(sessions, calc) {
  const cleared = sessions.map((s) =>
    s.dateSource === 'syllabus' && s.date ? s : { ...s, date: null, dateSource: null },
  );
  return calcSessionDates(cleared, calc);
}

/**
 * The student sets (or clears) one session's date. Calculated sessions after it move to
 * follow it — this is how a holiday or make-up day is handled. Fixed ones stay put.
 */
export function editSessionDate(sessions, index, iso, classDays) {
  const out = sessions.map((s, i) =>
    i === index
      ? { ...s, date: iso || null, dateSource: iso ? 'user' : null, yearAssumed: false }
      : s,
  );
  if (!classDays?.length) return out;
  let cursor = iso || out.slice(0, index).findLast((s) => s.date)?.date || null;
  for (let j = index + 1; j < out.length; j++) {
    if (isFixed(out[j])) cursor = out[j].date;
    else if (out[j].dateSource === 'calculated' && cursor) {
      cursor = classDayFrom(addDays(cursor, 1), classDays);
      out[j] = { ...out[j], date: cursor };
    }
  }
  return out;
}
