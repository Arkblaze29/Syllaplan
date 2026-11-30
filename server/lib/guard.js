// The public demo site runs on a free Gemini key (about 20 calls a day per model). This guard
// keeps one visitor from using it all, and once Gemini says the day's quota is gone it refuses
// AI requests at once (instead of after a slow failure) until the quota resets.
// In memory only: if the server restarts or sleeps it forgets, and Gemini's own quota error
// trips the "used up" state again.

const ZONE = 'America/Los_Angeles'; // Gemini's free-tier quota resets at midnight Pacific

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const offsetFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  timeZoneName: 'longOffset',
});

/** "YYYY-MM-DD" of this instant in US Pacific time. */
export const pacificDay = (date) => dayFormat.format(date);

/** The next midnight in US Pacific time after `date`, as an instant. */
export function nextPacificMidnight(date) {
  const [y, m, d] = pacificDay(date).split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  // Offset at the next day's start (handles a DST change during the day well enough).
  const probe = new Date(`${next}T12:00:00Z`);
  const name = offsetFormat.formatToParts(probe).find((p) => p.type === 'timeZoneName').value;
  const offset = name.replace('GMT', '') || '+00:00';
  return new Date(`${next}T00:00:00${offset}`);
}

export const LIMIT_MESSAGES = {
  upload:
    "You've used today's free live uploads on this demo site. The demo syllabus still works, and you can run Syllaplan yourself with your own key (see the README).",
  quiz: "You've used today's free quizzes on this demo site. The demo's saved quizzes still work, and you can run Syllaplan yourself with your own key (see the README).",
};
export const QUOTA_MESSAGE =
  "Today's free AI limit for this demo site is used up. The demo syllabus still works.";

export function createGuard({
  uploadsPerDay = 3,
  quizzesPerDay = 10,
  now = () => new Date(),
} = {}) {
  const limits = { upload: uploadsPerDay, quiz: quizzesPerDay };
  const counts = new Map(); // `${day}|${ip}|${kind}` → requests allowed so far
  let exhaustedUntil = null; // Date, while the shared quota is used up

  const status = () => {
    if (exhaustedUntil && now() >= exhaustedUntil) exhaustedUntil = null;
    return exhaustedUntil
      ? { available: false, resetsAt: exhaustedUntil.toISOString() }
      : { available: true, resetsAt: null };
  };

  return {
    limits: { uploads: uploadsPerDay, quizzes: quizzesPerDay },
    status,
    quotaExhausted() {
      exhaustedUntil = nextPacificMidnight(now());
    },
    take(ip, kind) {
      const s = status();
      if (!s.available)
        return { ok: false, status: 503, error: QUOTA_MESSAGE, resetsAt: s.resetsAt };
      const day = pacificDay(now());
      for (const key of counts.keys()) if (!key.startsWith(`${day}|`)) counts.delete(key);
      const key = `${day}|${ip}|${kind}`;
      const used = counts.get(key) ?? 0;
      if (used >= limits[kind]) return { ok: false, status: 429, error: LIMIT_MESSAGES[kind] };
      counts.set(key, used + 1);
      return { ok: true };
    },
  };
}
