// The date each topic and assessment is planned around, and where that date came from.
// Sources: 'syllabus' (verified in the PDF), 'user' (the student set it),
// 'calculated' (from the student's start date). Nothing else can produce a date.
import { sessionKey } from './sessions.js';

const SOURCES = new Set(['syllabus', 'user', 'calculated']);

/**
 * @returns {{ topics: Map<string, Eff>, assessments: Map<string, Eff> }} where Eff is
 *   { date, source, via: 'own' | 'session' } or { date: null, reason: 'no-date' | 'year-unconfirmed' }
 */
export function effectiveDates(outline) {
  // Only sessions whose date has a known source count (old saved outlines had unverified
  // session dates with no dateSource).
  const sessions = new Map(
    (outline.sessions ?? [])
      .filter((s) => s.date && SOURCES.has(s.dateSource))
      .map((s) => [
        sessionKey(s.label),
        s.yearAssumed
          ? { date: null, reason: 'year-unconfirmed' }
          : { date: s.date, source: s.yearConfirmed ? 'user' : s.dateSource },
      ]),
  );

  const resolve = (ownDate, check, item) => {
    if (ownDate) {
      if (item.yearAssumed) return { date: null, reason: 'year-unconfirmed' };
      // A year the student confirmed is their input, not the syllabus's.
      const source = check === 'user' || item.yearConfirmed ? 'user' : 'syllabus';
      return { date: ownDate, source, via: 'own' };
    }
    const s = item.session && sessions.get(sessionKey(item.session));
    if (!s) return { date: null, reason: 'no-date' };
    return s.date ? { ...s, via: 'session' } : s;
  };

  return {
    topics: new Map(
      (outline.topics ?? []).map((t) => [t.id, resolve(t.taughtOn, t.taughtOnCheck, t)]),
    ),
    assessments: new Map(
      (outline.assessments ?? []).map((a) => [a.id, resolve(a.date, a.dateCheck, a)]),
    ),
  };
}
