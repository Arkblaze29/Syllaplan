// Which weekdays a class meets, read from the syllabus's meeting time ("Mon-Fri 13:00").
// Returns sorted weekday numbers (0 = Sun … 6 = Sat), or [] if it can't tell.

const NAMES = [
  ['sun', 'sunday'],
  ['mon', 'monday'],
  ['tue', 'tues', 'tuesday'],
  ['wed', 'wednesday'],
  ['thu', 'thur', 'thurs', 'thursday'],
  ['fri', 'friday'],
  ['sat', 'saturday'],
];
const NAME_RE = new RegExp(`\\b(${NAMES.flat().join('|')})s?\\b`, 'gi');
const dayOf = (word) => NAMES.findIndex((n) => n.includes(word.toLowerCase()));
const RANGE_JOIN = /^\.?\s*(?:-|to|through|thru)\s*$/i;

/** Compact codes: "MWF", "TTh", "TR", "MW". */
const CODE_TOKEN = /\b(?:M|Tu?|W|Th|R|F|Sa|Su){2,}\b/g;
const CODES = { M: 1, T: 2, Tu: 2, W: 3, Th: 4, R: 4, F: 5, Sa: 6, Su: 0 };

const sorted = (days) => [...new Set(days)].sort((a, b) => a - b);

/** Single-letter ranges: "M-F", "M - Th". */
const CODE_RANGE = /\b(Th|Tu|Sa|Su|[MTWRF])\s*-\s*(Th|Tu|Sa|Su|[MTWRF])\b/;
const span = (from, to) => {
  const days = [];
  for (let d = from; ; d = (d + 1) % 7) {
    days.push(d);
    if (d === to) return days;
  }
};

export function parseMeetingDays(meetingTime) {
  if (!meetingTime) return [];
  const text = meetingTime.replace(/[‐-―−]/g, '-');

  const hits = [...text.matchAll(NAME_RE)].map((m) => ({
    day: dayOf(m[1]),
    start: m.index,
    end: m.index + m[0].length,
  }));
  if (hits.length) {
    const days = [];
    for (let i = 0; i < hits.length; i++) {
      const next = hits[i + 1];
      if (next && RANGE_JOIN.test(text.slice(hits[i].end, next.start))) {
        for (let d = hits[i].day; ; d = (d + 1) % 7) {
          days.push(d);
          if (d === next.day) break;
        }
        i++;
      } else {
        days.push(hits[i].day);
      }
    }
    return sorted(days);
  }

  const range = text.match(CODE_RANGE);
  if (range) return sorted(span(CODES[range[1]], CODES[range[2]]));

  const days = [];
  for (const [token] of text.matchAll(CODE_TOKEN)) {
    for (const code of token.match(/Th|Tu|Sa|Su|[MTWRF]/g)) days.push(CODES[code]);
  }
  return sorted(days);
}
