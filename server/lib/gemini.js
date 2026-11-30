import { GoogleGenAI, ApiError } from '@google/genai';

export const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// Used only when the primary model is overloaded or out of quota (separate quota).
export const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.1-flash-lite';

/** Default overall budget for one operation, across all attempts and models. */
const DEFAULT_DEADLINE_MS = 60_000;
/** Don't start a new attempt with less time than this left. */
const MIN_ATTEMPT_MS = 8_000;
/** No single attempt may use more than this, so a stalled model can't eat the budget. */
const ATTEMPT_CAP_MS = 25_000;
/** Time kept back for the fallback model while the primary is being tried. */
const FALLBACK_RESERVE_MS = 20_000;
const ATTEMPTS_PER_MODEL = 2;

export class LlmError extends Error {
  /** `code`: 'daily-quota' when Gemini's daily quota is used up on every model. */
  constructor(message, status = 502, code = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let client;
function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new LlmError(
      'The server has no GEMINI_API_KEY configured. See README → "API key setup".',
      500,
    );
  }
  client ??= new GoogleGenAI({ apiKey });
  return client;
}

/** Sleep that ends early (rejecting) if `signal` aborts. */
const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), reject(signal.reason)), {
      once: true,
    });
  });
const cancelled = () => new LlmError('The request was cancelled.', 499);
const statusOf = (err) => (err instanceof ApiError ? err.status : 0);
const isTimeout = (err) =>
  ['AbortError', 'TimeoutError'].includes(err?.name) || /abort|timed? ?out/i.test(err?.message);
const isDailyQuota = (err) => statusOf(err) === 429 && /per ?day/i.test(err.message);

/** Log only non-sensitive fields: never request objects or headers. */
function logFailure(model, attempt, err) {
  const what = statusOf(err) || (isTimeout(err) ? 'timeout' : err?.name || 'error');
  console.warn(`[gemini] ${model} attempt ${attempt} failed (${what})`);
}

/** Errors that retrying will not fix: surface them immediately. */
function fatal(err, model) {
  const status = statusOf(err);
  if (![400, 401, 403, 404].includes(status)) return null;
  console.error(`[gemini] ${model} rejected the request (${status})`);
  if (status === 404) {
    return new LlmError(`The Gemini model "${model}" is not available to this API key.`, 502);
  }
  return new LlmError(
    /api key/i.test(err.message)
      ? 'The Gemini API key was rejected. Check GEMINI_API_KEY.'
      : 'Gemini rejected the request.',
    502,
  );
}

/**
 * Call Gemini with a response schema and return { data, model }.
 * Everything — every attempt on every model, plus backoff — fits in `deadlineMs`.
 * Each attempt is capped (ATTEMPT_CAP_MS) and the primary model leaves
 * FALLBACK_RESERVE_MS for the fallback. Transient failures (429 / 5xx / malformed
 * JSON) are retried briefly; a timeout or daily-quota 429 moves to the fallback.
 * Aborting `signal` (the client went away) stops further attempts and backoff;
 * a request already running at Google cannot be recalled.
 */
export async function generateJson({
  system,
  prompt,
  schema,
  temperature = 0,
  deadlineMs = DEFAULT_DEADLINE_MS,
  signal,
}) {
  const ai = getClient();
  const models = [...new Set([MODEL, FALLBACK_MODEL].filter(Boolean))];
  const deadline = Date.now() + deadlineMs;
  const remaining = () => deadline - Date.now();
  let lastErr;
  const outOfQuota = new Set(); // models that said their daily quota is used up

  for (const [m, model] of models.entries()) {
    const reserve = m < models.length - 1 ? FALLBACK_RESERVE_MS : 0;
    for (let i = 0; i < ATTEMPTS_PER_MODEL; i++) {
      if (signal?.aborted) throw cancelled();
      const attemptMs = Math.min(ATTEMPT_CAP_MS, remaining() - reserve);
      if (attemptMs < MIN_ATTEMPT_MS) break; // next model (or give up)
      const attemptSignal = signal
        ? AbortSignal.any([signal, AbortSignal.timeout(attemptMs)])
        : AbortSignal.timeout(attemptMs);
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction: system,
            temperature,
            responseMimeType: 'application/json',
            responseSchema: schema,
            abortSignal: attemptSignal,
          },
        });
        return { data: JSON.parse(response.text), model };
      } catch (err) {
        if (signal?.aborted) throw cancelled();
        lastErr = err;
        const stop = fatal(err, model);
        if (stop) throw stop;
        logFailure(model, i + 1, err);
        const status = statusOf(err);
        if (isDailyQuota(err)) outOfQuota.add(model);
        if (isDailyQuota(err) || isTimeout(err)) break; // a stalled model: try the next one
        const retryable = status === 429 || status >= 500 || err instanceof SyntaxError;
        if (!retryable) break;
        if (i < ATTEMPTS_PER_MODEL - 1) {
          await sleep(Math.min(1500 * 2 ** i, remaining()), signal).catch(() => {
            throw cancelled();
          });
        }
      }
    }
  }

  throw finalError(lastErr, { models, outOfQuota });
}

/**
 * The error to report once every attempt failed. "Daily quota used up" (which locks the demo
 * site's AI until midnight Pacific) only when every model said so; one busy model means the
 * problem may pass in a minute.
 */
export function finalError(lastErr, { models, outOfQuota }) {
  const status = statusOf(lastErr);
  if (models.length > 0 && models.every((m) => outOfQuota.has(m))) {
    return new LlmError(
      'This app has used up its daily AI quota. Please try again tomorrow.',
      503,
      'daily-quota',
    );
  }
  if (!lastErr || isTimeout(lastErr) || status === 504) {
    return new LlmError(
      'The AI took too long to respond. It may be busy — please try again in a minute.',
      504,
    );
  }
  if (status === 429 || status === 503 || outOfQuota.size > 0) {
    return new LlmError(
      'The AI service is overloaded right now. Please try again in a minute.',
      503,
    );
  }
  return new LlmError('The AI service failed to respond. Please try again.', 502);
}
