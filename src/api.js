/** Longer than the server's own AI deadline (60 s + audit grace), so its message wins. */
const CLIENT_TIMEOUT_MS = 100_000;

async function call(path, { signal, ...init } = {}) {
  const timeout = AbortSignal.timeout(CLIENT_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(path, {
      method: 'POST',
      ...init,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (err) {
    if (signal?.aborted) throw new Error('Cancelled.', { cause: err });
    if (timeout.aborted) {
      throw new Error('This is taking too long. Please try again in a minute.', { cause: err });
    }
    throw new Error('Could not reach the server. Is it running?', { cause: err });
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status}).`);
  return body;
}

export function extractFromFile(file, signal) {
  const form = new FormData();
  form.append('file', file);
  return call('/api/extract', { body: form, signal });
}

export function extractDemo(signal) {
  return call('/api/extract/demo', { signal });
}
