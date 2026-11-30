// Calendar days as ISO "YYYY-MM-DD" strings. Math in UTC so time zones never shift a day.

const toDate = (iso) => new Date(`${iso}T00:00:00Z`);
const toIso = (d) => d.toISOString().slice(0, 10);

export function addDays(iso, n) {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toIso(d);
}

/** 0 = Sunday … 6 = Saturday. */
export const weekday = (iso) => toDate(iso).getUTCDay();

export const compareIso = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Today in the student's own time zone. */
export function todayLocal(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
