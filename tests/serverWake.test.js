import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aiUnavailableMessage,
  createServerGate,
  markAiUnavailable,
  pingServer,
  quotaMessage,
} from '../src/lib/serverWake.js';

test('fast server: no waking notice', async () => {
  let woke = 0;
  const h = await pingServer(async () => ({ ok: true }), { noticeMs: 50, onWaking: () => woke++ });
  assert.deepEqual(h, { ok: true });
  assert.equal(woke, 0);
});

test('slow then failing then up: one notice, retries until it answers', async () => {
  let n = 0;
  let woke = 0;
  const fetchHealth = () =>
    new Promise((res, rej) =>
      setTimeout(() => (++n < 3 ? rej(new Error('down')) : res({ ok: true })), 40),
    );
  const h = await pingServer(fetchHealth, {
    noticeMs: 20,
    retryMs: 10,
    giveUpMs: 2000,
    onWaking: () => woke++,
  });
  assert.equal(h.ok, true);
  assert.equal(n, 3);
  assert.equal(woke, 1);
});

test('gives up with a message that points to the demo', async () => {
  await assert.rejects(
    pingServer(() => Promise.reject(new Error('x')), { noticeMs: 5, retryMs: 5, giveUpMs: 40 }),
    /demo still works/,
  );
});

test('quota message names the local reset time', () => {
  const at = '2026-12-08T08:00:00.000Z';
  const time = new Date(at).toLocaleTimeString('en-SG', { hour: 'numeric', minute: '2-digit' });
  assert.equal(
    quotaMessage(at, 'en-SG'),
    `Today's free AI limit for this demo site is used up. It resets at ${time}. The demo syllabus still works.`,
  );
});

test('server gate: reuses a fresh answer, re-pings once it may have gone back to sleep', async () => {
  let clock = 0;
  let calls = 0;
  let slow = false;
  const fetchHealth = () =>
    new Promise((res) => setTimeout(() => res({ ok: true, n: ++calls }), slow ? 40 : 0));
  const gate = createServerGate(fetchHealth, { staleMs: 600_000, now: () => clock, noticeMs: 10 });
  assert.equal((await gate.ready()).n, 1);
  clock = 599_000;
  assert.equal((await gate.ready()).n, 1); // still fresh: no new request
  clock = 601_000; // idle long enough for free hosting to sleep
  slow = true;
  let woke = 0;
  assert.equal((await gate.ready(() => woke++)).n, 2);
  assert.equal(woke, 1); // the waking notice shows again
});

test('server gate: after giving up, the next ready() tries again', async () => {
  let fail = true;
  const gate = createServerGate(
    () => (fail ? Promise.reject(new Error('x')) : Promise.resolve({ ok: true })),
    { noticeMs: 5, retryMs: 5, giveUpMs: 20 },
  );
  await assert.rejects(gate.ready());
  fail = false;
  assert.deepEqual(await gate.ready(), { ok: true });
});

test('aiUnavailableMessage: only while the reset time is still ahead', () => {
  const resetsAt = '2026-12-08T08:00:00.000Z';
  const health = { ai: { available: false, resetsAt } };
  assert.equal(
    aiUnavailableMessage(health, Date.parse(resetsAt) - 1000, 'en-SG'),
    quotaMessage(resetsAt, 'en-SG'),
  );
  assert.equal(aiUnavailableMessage(health, Date.parse(resetsAt) + 1000), null);
  assert.equal(aiUnavailableMessage({ ai: { available: true, resetsAt: null } }, 0), null);
  assert.equal(aiUnavailableMessage(null, 0), null);
});

test('markAiUnavailable: a quota refusal switches the page state at once, and it expires', () => {
  const resetsAt = '2026-12-08T08:00:00.000Z';
  const h = markAiUnavailable({ ok: true, ai: { available: true, resetsAt: null } }, resetsAt);
  assert.deepEqual(h.ai, { available: false, resetsAt });
  assert.equal(h.ok, true);
  assert.ok(aiUnavailableMessage(h, Date.parse(resetsAt) - 1));
  assert.equal(aiUnavailableMessage(h, Date.parse(resetsAt) + 1), null);
  assert.deepEqual(markAiUnavailable(null, resetsAt).ai, { available: false, resetsAt });
});
