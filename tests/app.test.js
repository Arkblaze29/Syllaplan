import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, originsFromEnv } from '../server/app.js';
import { createGuard } from '../server/lib/guard.js';

// Real HTTP on a random port. Every request here is answered or refused before any AI call.
const servers = [];
after(() => servers.forEach((s) => s.close()));
function serve(opts) {
  return new Promise((resolve) => {
    const s = createApp(opts).listen(0, () => resolve(`http://127.0.0.1:${s.address().port}`));
    servers.push(s);
  });
}

const ORIGIN = 'https://syllaplan.netlify.app';

test('CORS: preflight from the allowed origin passes; others get no CORS headers', async () => {
  const base = await serve({ allowedOrigins: [ORIGIN] });
  const ok = await fetch(`${base}/api/quiz`, {
    method: 'OPTIONS',
    headers: {
      Origin: ORIGIN,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(ok.headers.get('access-control-allow-headers'), /content-type/i);
  const other = await fetch(`${base}/api/health`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
  const health = await fetch(`${base}/api/health`, { headers: { Origin: ORIGIN } });
  assert.equal(health.headers.get('access-control-allow-origin'), ORIGIN);
});

test('visitors behind the proxy are counted separately', async () => {
  const base = await serve({ guard: createGuard(), trustProxy: 1 });
  const quiz = (ip) =>
    fetch(`${base}/api/quiz`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
      body: '{}',
    });
  for (let i = 0; i < 10; i++) await quiz('5.5.5.5'); // 400s (no topic) still count
  const refused = await quiz('5.5.5.5');
  assert.equal(refused.status, 429);
  assert.match((await refused.json()).error, /^You've used today's free quizzes/);
  assert.notEqual((await quiz('6.6.6.6')).status, 429);
});

test('quota used up: health says so and AI routes refuse at once', async () => {
  const guard = createGuard();
  guard.quotaExhausted();
  const base = await serve({ guard });
  const h = await (await fetch(`${base}/api/health`)).json();
  assert.equal(h.ai.available, false);
  assert.deepEqual(h.limits, { uploads: 3, quizzes: 10 });
  const r = await fetch(`${base}/api/quiz`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(r.status, 503);
  assert.ok((await r.json()).resetsAt);
});

test('no guard (local): health reports no limits', async () => {
  const h = await (await fetch(`${await serve()}/api/health`)).json();
  assert.equal(h.limits, null);
  assert.equal(h.ai.available, true);
});

test('health reports how many proxy hops the request came through (a count, no addresses)', async () => {
  const base = await serve({ guard: createGuard(), trustProxy: 1 });
  const h = await (
    await fetch(`${base}/api/health`, { headers: { 'X-Forwarded-For': '1.2.3.4, 9.9.9.9' } })
  ).json();
  assert.equal(h.forwardedFor, 2);
  assert.ok(!JSON.stringify(h).includes('9.9.9.9'));
});

test('CORS: an allowed origin configured with a trailing slash still matches', async () => {
  const base = await serve({ allowedOrigins: [`${ORIGIN}/`] });
  const r = await fetch(`${base}/api/health`, { headers: { Origin: ORIGIN } });
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
});

test('a request from another site is refused before it can spend a visitor’s allowance', async () => {
  const base = await serve({
    guard: createGuard({ quizzesPerDay: 1 }),
    allowedOrigins: [ORIGIN],
    trustProxy: 1,
  });
  const quiz = (headers) =>
    fetch(`${base}/api/quiz`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', 'X-Forwarded-For': '7.7.7.7', ...headers },
      body: '{}',
    });
  const foreign = await quiz({ Origin: 'https://evil.example' });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get('access-control-allow-origin'), null);
  const mine = await quiz({ Origin: ORIGIN });
  assert.notEqual(mine.status, 429); // the allowance is still there
});

test('requests with no Origin header (curl, health checks) still work', async () => {
  const base = await serve({ guard: createGuard(), allowedOrigins: [ORIGIN] });
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
});

test('ALLOWED_ORIGIN can list several web addresses, comma-separated', () => {
  assert.deepEqual(originsFromEnv(undefined), []);
  assert.deepEqual(originsFromEnv(''), []);
  assert.deepEqual(originsFromEnv(ORIGIN), [ORIGIN]);
  assert.deepEqual(originsFromEnv(` ${ORIGIN}/ , https://syllaplan-web.onrender.com ,`), [
    ORIGIN,
    'https://syllaplan-web.onrender.com',
  ]);
});

test('CORS: both web addresses work while the page moves host', async () => {
  const RENDER = 'https://syllaplan-web.onrender.com';
  const base = await serve({ allowedOrigins: originsFromEnv(`${ORIGIN},${RENDER}`) });
  for (const o of [ORIGIN, RENDER]) {
    const r = await fetch(`${base}/api/health`, { headers: { Origin: o } });
    assert.equal(r.headers.get('access-control-allow-origin'), o);
  }
  const other = await fetch(`${base}/api/health`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});
