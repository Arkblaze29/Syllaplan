async function call(path, init) {
  let res;
  try {
    res = await fetch(path, { method: 'POST', ...init });
  } catch {
    throw new Error('Could not reach the server. Is it running?');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status}).`);
  return body;
}

export function extractFromFile(file) {
  const form = new FormData();
  form.append('file', file);
  return call('/api/extract', { body: form });
}

export function extractDemo() {
  return call('/api/extract/demo');
}
