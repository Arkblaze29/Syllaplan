// The API runs on a free host that sleeps when idle and takes up to a minute to wake. The page
// itself is served elsewhere and always loads, so it can say what's happening instead of hanging.

export const WAKING_MESSAGE =
  'Waking up the server — free hosting sleeps when idle, so this can take up to a minute. The demo works right away.';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Ask the server for its health until it answers. `onWaking` is called once if there is no
 * answer within `noticeMs`. Failed attempts are retried every `retryMs` until `giveUpMs`.
 */
export async function pingServer(
  fetchHealth,
  { noticeMs = 3000, retryMs = 3000, giveUpMs = 90_000, onWaking } = {},
) {
  const started = Date.now();
  const notice = setTimeout(() => onWaking?.(), noticeMs);
  try {
    for (;;) {
      try {
        return await fetchHealth();
      } catch {
        if (Date.now() - started + retryMs >= giveUpMs) break;
        await sleep(retryMs);
      }
    }
    throw new Error(
      'The server isn’t responding right now. The demo still works — try a live upload again in a few minutes.',
    );
  } finally {
    clearTimeout(notice);
  }
}

/** The "AI limit used up" message with the reset time in the visitor's own time zone. */
export function quotaMessage(resetsAt, locale) {
  const time = new Date(resetsAt).toLocaleTimeString(locale, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `Today's free AI limit for this demo site is used up. It resets at ${time}. The demo syllabus still works.`;
}

/**
 * Remembers that the server answered, but only for `staleMs`: free hosting sleeps after ~15 min
 * idle, so after a long pause the next request pings again (and the waking notice can show).
 * A failed ping is forgotten so the next `ready()` tries again.
 */
export function createServerGate(
  fetchHealth,
  { staleMs = 10 * 60_000, now = () => Date.now(), ...pingOptions } = {},
) {
  let ping = null;
  let answeredAt = null;
  return {
    ready(onWaking) {
      const fresh = answeredAt === null || now() - answeredAt < staleMs;
      if (ping && fresh) return ping;
      answeredAt = null;
      ping = pingServer(fetchHealth, { ...pingOptions, onWaking }).then(
        (health) => {
          answeredAt = now();
          return health;
        },
        (err) => {
          ping = null;
          throw err;
        },
      );
      return ping;
    },
  };
}

/** The "used up" message while the demo site's AI quota is out, or null (also once it has reset). */
export function aiUnavailableMessage(health, now = Date.now(), locale) {
  const ai = health?.ai;
  if (!ai || ai.available !== false || !ai.resetsAt) return null;
  return now < Date.parse(ai.resetsAt) ? quotaMessage(ai.resetsAt, locale) : null;
}

/** Health as it stands after a "quota used up" refusal (the page reacts without a new request). */
export function markAiUnavailable(health, resetsAt) {
  return { ...health, ai: { available: false, resetsAt } };
}
