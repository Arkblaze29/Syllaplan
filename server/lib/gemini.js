import { GoogleGenAI, ApiError } from '@google/genai';

export const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
// Used only when the primary model is overloaded (429/503) after its retries.
export const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.7-flash';

const REQUEST_TIMEOUT_MS = 90_000;

export class LlmError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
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
  // Per-request timeout (ms): a hung call must fail and fall through to retry/fallback.
  client ??= new GoogleGenAI({ apiKey, httpOptions: { timeout: REQUEST_TIMEOUT_MS } });
  return client;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const statusOf = (err) => (err instanceof ApiError ? err.status : 0);

/** Errors that retrying will not fix: surface them immediately. */
function fatal(err, model) {
  const status = statusOf(err);
  if (![400, 401, 403, 404].includes(status)) return null;
  console.error('[gemini]', model, err.message);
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
 * Retries transient failures (429 / 5xx / malformed JSON) with backoff, then
 * falls back to FALLBACK_MODEL if the primary model stays overloaded.
 */
export async function generateJson({ system, prompt, schema, temperature = 0, attempts = 3 }) {
  const ai = getClient();
  const models = [...new Set([MODEL, FALLBACK_MODEL].filter(Boolean))];
  let lastErr;

  for (const model of models) {
    for (let i = 0; i < attempts; i++) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction: system,
            temperature,
            responseMimeType: 'application/json',
            responseSchema: schema,
          },
        });
        return { data: JSON.parse(response.text), model };
      } catch (err) {
        lastErr = err;
        const stop = fatal(err, model);
        if (stop) throw stop;
        const status = statusOf(err);
        // A daily quota will not reset within our backoff window: skip to the next model.
        const dailyQuota = status === 429 && /per ?day/i.test(err.message);
        const retryable =
          !dailyQuota && (status === 429 || status >= 500 || err instanceof SyntaxError);
        console.warn(`[gemini] ${model} attempt ${i + 1} failed (${status || err.name})`);
        if (!retryable) break;
        if (i < attempts - 1) await sleep(2000 * 2 ** i);
      }
    }
  }

  console.error('[gemini]', lastErr);
  const status = statusOf(lastErr);
  const quota = status === 429 && /per ?day/i.test(lastErr.message);
  const overloaded = [429, 503].includes(status);
  throw new LlmError(
    quota
      ? 'This demo has used up its daily AI quota. Please try again tomorrow.'
      : overloaded
        ? 'The AI service is overloaded right now. Please try again in a minute.'
        : 'The AI service failed to respond. Please try again.',
    overloaded ? 503 : 502,
  );
}
