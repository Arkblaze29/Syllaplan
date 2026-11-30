# Polish and Deploy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Syllaplan submission-ready: restyled (style A) with a new landing page, a message for every wait, a free-tier guard, deployed as Netlify (web) + Render (API), and a README with the live link and screenshots.

**Architecture:** The server gains a small in-memory guard (per-IP daily limits, shared-quota "exhausted" state), CORS for the Netlify origin, and a richer `/api/health`. The browser calls the API at `VITE_API_URL`, pings health on load to show a "waking up" banner, and shows staged upload messages. The restyle is CSS-first with small markup changes. Deployment is config files plus steps the owner performs.

**Tech Stack:** React 19 + Vite, plain CSS, Node/Express 5, `node:test`, Playwright (Edge) checks in the session scratchpad.

**Spec:** `docs/superpowers/specs/2026-12-01-polish-deploy-design.md`

## Global Constraints

- Free tier only. Per-visitor limits: **3 syllabus uploads and 10 quizzes per day** (owner-approved). Days are US Pacific dates; the shared quota resets at **midnight US Pacific**.
- The Gemini key lives only in the server's environment (`.env` locally, Render's dashboard deployed). Never in the repo, the static site, the browser or a log. Claude never handles the key or the hosting accounts.
- Logs carry reason codes and counts only, never syllabus, notes or question text.
- The demo never calls the API; it must work with the server asleep, down, or out of quota.
- Uploads up to 10 MB keep working (demo notes PDF is 5.7 MB).
- Exact copy (spec §2–§4):
  - Upload limit: "You've used today's free live uploads on this demo site. The demo syllabus still works, and you can run Syllaplan yourself with your own key (see the README)."
  - Quiz limit: "You've used today's free quizzes on this demo site. The demo's saved quizzes still work, and you can run Syllaplan yourself with your own key (see the README)."
  - Quota used up: "Today's free AI limit for this demo site is used up. It resets at <local time>. The demo syllabus still works."
  - Waking: "Waking up the server — free hosting sleeps when idle, so this can take up to a minute. The demo works right away."
  - Upload stages: "Reading your PDF…", "Finding topics, quizzes and exam dates…", "Checking every date against the PDF…"
  - Landing cards and tagline: verbatim from spec §2.
- Running locally with no deployment settings: no limits, no CORS needed (Vite proxies `/api`), behaviour unchanged.
- All existing unit tests and Edge checks keep passing (selectors updated where markup changes). Mobile 390 px: no horizontal scroll. Dark mode keeps working.
- The owner commits and writes commit messages; each task ends with a checkpoint and a suggested Conventional Commit message, not a commit.

## Review Focus

1. Requests reaching Render through its proxy: without `trust proxy`, every visitor shares one IP and the first judge's 3 uploads lock out everyone. Distinct `X-Forwarded-For` clients must be counted separately (Task 1 test).
2. The quiz POST is JSON, so browsers send a CORS preflight: `OPTIONS /api/quiz` from the Netlify origin must succeed, and multipart responses must carry `Access-Control-Allow-Origin` or the browser can't read them; other origins get no CORS headers (Task 1 test).
3. Gemini's daily quota running out mid-day: every later AI request is refused immediately with the reset time, until the next Pacific midnight, then allowed again (Task 1 test with a fake clock).
4. A visitor who clicks upload or "Make quiz" while the server is still waking: the request waits with the waking message instead of failing "Could not reach the server" (Task 3 test of `pingServer` retries + Edge check).
5. The demo with the API unreachable or out of quota: loads, plans and opens saved quizzes with zero API calls; only Regenerate/Make quiz explain the limit (Task 3 Edge check).

---

### Task 1: Server guard, CORS and health

**Files:**
- Create: `server/lib/guard.js`, `tests/guard.test.js`, `tests/app.test.js`
- Modify: `server/app.js` (createApp options, routes, error handler), `server/index.js`, `server/lib/gemini.js:17-22,144-146` (error code)

**Interfaces:**
- Produces:
  - `pacificDay(date: Date) -> string` ("YYYY-MM-DD" in America/Los_Angeles)
  - `nextPacificMidnight(date: Date) -> Date`
  - `createGuard({ uploadsPerDay = 3, quizzesPerDay = 10, now = () => new Date() }) -> { take(ip: string, kind: 'upload'|'quiz') -> { ok: true } | { ok: false, status: 429|503, error: string, resetsAt?: string }, quotaExhausted() -> void, status() -> { available: boolean, resetsAt: string|null } }`
  - `createApp({ guard = null, allowedOrigins = [], trustProxy = false } = {})`
  - `LlmError(message, status = 502, code = null)`; the daily-quota error has `code: 'daily-quota'`.
  - `GET /api/health` → `{ ok, model, keyConfigured, ai: { available, resetsAt }, limits: { uploads, quizzes } | null }`
  - Refusals: JSON `{ error, resetsAt? }` with status 429 (visitor limit) or 503 (quota used up).

- [ ] **Step 1: Write failing guard tests** in `tests/guard.test.js`:

```js
const at = (iso) => () => new Date(iso);
test('pacificDay and nextPacificMidnight', () => {
  assert.equal(pacificDay(new Date('2026-12-07T07:59:00Z')), '2026-12-06'); // 23:59 PST
  assert.equal(pacificDay(new Date('2026-12-07T08:00:00Z')), '2026-12-07');
  assert.equal(nextPacificMidnight(new Date('2026-12-07T20:00:00Z')).toISOString(), '2026-12-08T08:00:00.000Z');
});
test('3 uploads and 10 quizzes per visitor per Pacific day', () => {
  let clock = '2026-12-07T20:00:00Z';
  const g = createGuard({ now: () => new Date(clock) });
  for (let i = 0; i < 3; i++) assert.equal(g.take('1.1.1.1', 'upload').ok, true);
  const no = g.take('1.1.1.1', 'upload');
  assert.equal(no.status, 429);
  assert.match(no.error, /^You've used today's free live uploads/);
  assert.equal(g.take('2.2.2.2', 'upload').ok, true); // another visitor
  for (let i = 0; i < 10; i++) assert.equal(g.take('1.1.1.1', 'quiz').ok, true);
  assert.match(g.take('1.1.1.1', 'quiz').error, /^You've used today's free quizzes/);
  clock = '2026-12-08T08:00:01Z'; // next Pacific day
  assert.equal(g.take('1.1.1.1', 'upload').ok, true);
});
test('quota used up: refused until the next Pacific midnight', () => {
  let clock = '2026-12-07T20:00:00Z';
  const g = createGuard({ now: () => new Date(clock) });
  g.quotaExhausted();
  assert.deepEqual(g.status(), { available: false, resetsAt: '2026-12-08T08:00:00.000Z' });
  const no = g.take('3.3.3.3', 'quiz');
  assert.equal(no.status, 503);
  assert.equal(no.resetsAt, '2026-12-08T08:00:00.000Z');
  clock = '2026-12-08T08:00:01Z';
  assert.deepEqual(g.status(), { available: true, resetsAt: null });
  assert.equal(g.take('3.3.3.3', 'quiz').ok, true);
});
```

The 503 `error` text is the quota sentence without the time: "Today's free AI limit for this demo site is used up. The demo syllabus still works." (the browser inserts "It resets at <local time>." from `resetsAt`).

- [ ] **Step 2: Run** `node --test tests/guard.test.js` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement `server/lib/guard.js`.** Counts in a `Map` keyed `${day}|${ip}|${kind}`, dropping keys from earlier days on each `take`. `take` counts the attempt when it allows it. For `nextPacificMidnight`: read the zone's current offset with `Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'longOffset' })` (e.g. `GMT-08:00`), then parse `${nextDay}T00:00:00${offset}`.

- [ ] **Step 4: Run** `node --test tests/guard.test.js` — Expected: PASS.

- [ ] **Step 5: Write failing HTTP tests** in `tests/app.test.js`. Start `createApp(opts).listen(0)` per test and use `fetch`; close in `after`. No Gemini calls: every request below is refused or answered before the AI.

```js
const ORIGIN = 'https://syllaplan.netlify.app';
test('CORS: preflight from the allowed origin passes; others get no CORS headers', async () => {
  const base = await serve({ allowedOrigins: [ORIGIN] });
  const ok = await fetch(`${base}/api/quiz`, { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(ok.headers.get('access-control-allow-headers'), /content-type/i);
  const other = await fetch(`${base}/api/health`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
  const health = await fetch(`${base}/api/health`, { headers: { Origin: ORIGIN } });
  assert.equal(health.headers.get('access-control-allow-origin'), ORIGIN);
});
test('visitors behind the proxy are counted separately', async () => {
  const guard = createGuard();
  const base = await serve({ guard, trustProxy: 1 });
  const quiz = (ip) => fetch(`${base}/api/quiz`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: '{}' });
  for (let i = 0; i < 10; i++) await quiz('5.5.5.5'); // 400s (no topic) still count
  assert.equal((await quiz('5.5.5.5')).status, 429);
  assert.notEqual((await quiz('6.6.6.6')).status, 429);
});
test('quota used up: health says so and AI routes refuse at once', async () => {
  const guard = createGuard();
  guard.quotaExhausted();
  const base = await serve({ guard });
  const h = await (await fetch(`${base}/api/health`)).json();
  assert.equal(h.ai.available, false);
  assert.deepEqual(h.limits, { uploads: 3, quizzes: 10 });
  const r = await fetch(`${base}/api/quiz`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 503);
  assert.ok((await r.json()).resetsAt);
});
test('no guard (local): health reports no limits', async () => {
  const h = await (await fetch(`${await serve()}/api/health`)).json();
  assert.equal(h.limits, null);
  assert.equal(h.ai.available, true);
});
```

- [ ] **Step 6: Run** `node --test tests/app.test.js` — Expected: FAIL.

- [ ] **Step 7: Implement in `server/app.js`.**
  - `createApp({ guard, allowedOrigins, trustProxy })`; `app.set('trust proxy', trustProxy)` when truthy.
  - CORS middleware first (no new dependency): when `req.headers.origin` is in `allowedOrigins`, set `Access-Control-Allow-Origin` (that origin), `Vary: Origin`, `Access-Control-Allow-Methods: GET, POST`, `Access-Control-Allow-Headers: Content-Type`, `Access-Control-Max-Age: 600`; answer `OPTIONS` with 204.
  - A `limit(kind)` middleware placed **before** multer/JSON parsing on `/api/extract` ('upload') and `/api/quiz` ('quiz'): with a guard, `guard.take(req.ip, kind)`; refused → `res.status(r.status).json({ error: r.error, resetsAt: r.resetsAt })`. `/api/notes` (no AI) is not limited.
  - `/api/health` adds `ai: guard?.status() ?? { available: true, resetsAt: null }` and `limits: guard ? { uploads, quizzes } : null` (expose the guard's numbers).
  - Error handler: an `LlmError` with `code === 'daily-quota'` calls `guard?.quotaExhausted()`; with a guard it answers 503 with the guard's quota sentence and `resetsAt`, without one it keeps today's message.
  - `server/lib/gemini.js`: add the `code` parameter and pass `'daily-quota'` for the daily-quota error.
  - `server/index.js`: when `ALLOWED_ORIGIN` is set (deployed), `createApp({ guard: createGuard({ uploadsPerDay, quizzesPerDay }), allowedOrigins: [ALLOWED_ORIGIN], trustProxy: 1 })` and log `[server] demo limits on`; otherwise `createApp()`. Optional overrides `DEMO_UPLOADS_PER_DAY` / `DEMO_QUIZZES_PER_DAY` (defaults 3 and 10), used only for testing the limits.

- [ ] **Step 8: Run** `npm test` — Expected: all pass (previous 91 + 7 new).

- [ ] **Step 9: Checkpoint.** `npx eslint .`, `npx prettier --check .`. Suggested message: `feat(server): per-visitor demo limits, quota state, CORS and richer health`.

---

### Task 2: Let the inconsistency check finish

**Files:** Modify `server/lib/extract.js:12,165-200`

- [ ] **Step 1: Add a timing log** to `extractOutline`: `[extract] outline_ms=<n> audit_ms=<n|skipped>` (numbers only).
- [ ] **Step 2: Measure** with one live upload of `demo/syllabus.pdf` to the running dev server (2 AI calls): `curl -s -o /dev/null -w "%{time_total}" -F "file=@demo/syllabus.pdf;type=application/pdf" http://localhost:3001/api/extract`, then read the log line. Expected: a number for both, or `audit_ms=skipped` reproducing the problem.
- [ ] **Step 3: Set `AUDIT_GRACE_MS`** so the measured audit would finish with ~50% headroom, capped so the upload stays ≤ 12 s in total (if the measurement can't fit, use the cap and ledger it).
- [ ] **Step 4: Verify** with one more live upload: response `outline.checks.issuesChecked === true`, total ≤ 12 s. `npm test` passes.
- [ ] **Step 5: Checkpoint.** Suggested message: `fix(extract): give the consistency check time to finish`.

---

### Task 3: Browser side — API address, waking banner, upload stages, AI limits

**Files:**
- Create: `src/lib/serverWake.js`, `src/lib/uploadStages.js`, `src/useServer.js`, `src/components/ServerBanner.jsx`, `tests/serverWake.test.js`, `tests/uploadStages.test.js`
- Modify: `src/api.js`, `src/App.jsx`, `src/components/Upload.jsx`, `src/components/Quiz.jsx`, `src/quizContext.js`, `.env.example`

**Interfaces:**
- Consumes: `/api/health` shape and refusal JSON from Task 1.
- Produces:
  - `API_BASE = import.meta.env.VITE_API_URL ?? ''` in `src/api.js`; every call goes to `${API_BASE}${path}`; `getHealth(signal) -> Promise<health>` (GET); errors thrown by `call` carry `err.resetsAt` when the body has it.
  - `pingServer(fetchHealth, { noticeMs = 3000, retryMs = 3000, giveUpMs = 90_000, onWaking }) -> Promise<health>`
  - `uploadStage(elapsedMs: number) -> string`
  - `quotaMessage(resetsAt: string, locale?: string) -> string` (in `serverWake.js`)
  - `useServer() -> { state: 'checking'|'waking'|'ready'|'down', health, ready: () => Promise<health> }`
  - Quiz context gains `server` (the `useServer()` value).

- [ ] **Step 1: Write failing tests.**

```js
// tests/uploadStages.test.js
test('upload stages by elapsed time', () => {
  assert.equal(uploadStage(0), 'Reading your PDF…');
  assert.equal(uploadStage(2999), 'Reading your PDF…');
  assert.equal(uploadStage(3000), 'Finding topics, quizzes and exam dates…');
  assert.equal(uploadStage(7000), 'Checking every date against the PDF…');
  assert.equal(uploadStage(60_000), 'Checking every date against the PDF…');
});
// tests/serverWake.test.js
test('fast server: no waking notice', async () => {
  let woke = 0;
  const h = await pingServer(async () => ({ ok: true }), { noticeMs: 50, onWaking: () => woke++ });
  assert.deepEqual(h, { ok: true });
  assert.equal(woke, 0);
});
test('slow then failing then up: one notice, retries until it answers', async () => {
  let n = 0, woke = 0;
  const fetchHealth = () => new Promise((res, rej) => setTimeout(() => (++n < 3 ? rej(new Error('down')) : res({ ok: true })), 40));
  const h = await pingServer(fetchHealth, { noticeMs: 20, retryMs: 10, giveUpMs: 2000, onWaking: () => woke++ });
  assert.equal(h.ok, true);
  assert.equal(n, 3);
  assert.equal(woke, 1);
});
test('gives up with a message that points to the demo', async () => {
  await assert.rejects(pingServer(() => Promise.reject(new Error('x')), { noticeMs: 5, retryMs: 5, giveUpMs: 40 }), /demo still works/);
});
test('quota message names the local reset time', () => {
  assert.equal(
    quotaMessage('2026-12-08T08:00:00.000Z', 'en-SG'),
    `Today's free AI limit for this demo site is used up. It resets at ${new Date('2026-12-08T08:00:00.000Z').toLocaleTimeString('en-SG', { hour: 'numeric', minute: '2-digit' })}. The demo syllabus still works.`,
  );
});
```

- [ ] **Step 2: Run** `node --test tests/uploadStages.test.js tests/serverWake.test.js` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** `uploadStages.js` (thresholds 3 000 and 7 000 ms), `serverWake.js` (`pingServer`: notice timer fires `onWaking` once; on rejection wait `retryMs` and retry until `giveUpMs` has passed since start, then reject with "The server isn't responding right now. The demo still works — try a live upload again in a few minutes."; `quotaMessage` uses `toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })`). Then `src/api.js` (`API_BASE`, `getHealth`, `err.resetsAt`).
- [ ] **Step 4: Run** the two test files — Expected: PASS.
- [ ] **Step 5: Wire the UI.**
  - `useServer`: pings once on mount via `pingServer(getHealth, { onWaking })`; `ready()` returns the in-flight ping, or starts a new one when `state === 'down'`.
  - `ServerBanner` (in the page header area): shows the exact waking text while `state === 'waking'`; nothing otherwise.
  - Upload: before `extractFromFile`, `await server.ready()` while the label reads the waking text; during the request the label follows `uploadStage(elapsed)` (re-render every 500 ms); the hint line under the label becomes "This usually takes about 10 seconds." When `health.ai.available === false`, the drop box shows `quotaMessage(resetsAt)` in place of "Choose a PDF" and keeps **Try the demo syllabus**.
  - Quiz panel: "Make quiz" and Regenerate `await server.ready()` first; when AI is unavailable they are disabled with `quotaMessage(...)`; the working line adds "This usually takes 5–15 seconds."
  - Refusals (429/503) show the server's `error`; a 503 with `resetsAt` shows `quotaMessage(resetsAt)` and refreshes `health` so the rest of the page switches to the exhausted state.
  - `.env.example`: add commented `# VITE_API_URL=` (web, deployed only) and `# ALLOWED_ORIGIN=` (API, deployed only) with one-line explanations.
- [ ] **Step 6: Edge check `ui-wake.mjs`** (scratchpad). With `page.route`:
  1. `/api/health` delayed 5 s → banner with the exact waking text appears after ~3 s, gone after the answer.
  2. `/api/health` → `ai.available: false` → drop box shows the quota message with a time; demo loads, plan builds, a saved demo quiz opens; Make quiz on a topic without a quiz is disabled with the message; 0 requests to extract/quiz.
  3. Every `/api/**` aborted → demo still loads, plans and opens quizzes; no console errors other than the aborted requests.
  4. `/api/health` slow (4 s) and an upload chosen at once → the label shows the waking text, then the stages; the stubbed extract answers and the outline appears.
  5. `/api/quiz` → 429 with the quiz-limit text → shown in the quiz panel.
  Expected: every line true; no page errors.
- [ ] **Step 7: Regression.** `npm test`, eslint, prettier, build; rerun the existing Edge scripts (`ui-notes`, `ui-quiz`, `ui-review-fixes`, `ui-m3-minors`, `ui-codex4`, `ui-demo-quiz`, `ui-plan`, `ui-codex3`) — Expected: same results as before.
- [ ] **Step 8: Checkpoint.** Suggested message: `feat(web): waking-up banner, staged upload messages and demo-site limits`.

---

### Task 4: Landing page and header (style A)

**Files:** Modify `src/App.jsx` (header, landing layout), `src/components/Upload.jsx`, `src/styles.css`; Create `src/components/HowItWorks.jsx`

**Interfaces:** Consumes `ServerBanner` (Task 3). Produces the CSS spacing variables `--s1`…`--s7` = 4, 8, 12, 16, 24, 32, 48 px and `--content: 920px`, used by Task 5.

- [ ] **Step 1: Header bar.** Replace the masthead with a slim full-width bar: wordmark "Syllaplan" in `Georgia, 'Times New Roman', serif` (700, ~20 px), the tagline beside it (wraps under on ≤ 640 px), **Start over** at the right when a result exists, `ServerBanner` directly below the bar. Remove the 📘 logo.
- [ ] **Step 2: Landing.** With no result: the drop box centred in the content column with large padding (~44 px vertical), its title 18 px, buttons as today; below it `HowItWorks` (three cards, a 3-column grid that stacks at ≤ 640 px, copy verbatim from spec §2), then the privacy line. With a result (syllabus or demo): `HowItWorks` is not rendered. Keep the "1 · Upload your syllabus" heading only once a result exists (the empty page leads with the drop box).
- [ ] **Step 3: Spacing scale.** Add the variables; replace hard-coded margins, paddings and gaps in the page, header, sections, cards and the upload area with them; one `--content` width for header contents and `main`.
- [ ] **Step 4: Edge check `ui-landing.mjs`.** At 1280×860: drop box horizontally centred (left and right gaps within 2 px), cards below the drop box, three cards with the exact headings; after the demo loads the cards are gone and the header shows Start over. At 390×800: no horizontal overflow, cards stacked. Dark mode (`colorScheme: 'dark'`): screenshot reviewed for contrast. Save `landing.png`, `landing-390.png`, `landing-dark.png` and look at them.
- [ ] **Step 5: Regression** as Task 3 Step 7 (update selectors that referenced the old masthead).
- [ ] **Step 6: Checkpoint.** Suggested message: `feat(ui): new landing page and header bar`.

---

### Task 5: Style A through the outline, plan and quiz

**Files:** Modify `src/components/StudyPlan.jsx` (date chip), `src/components/OutlineEditor.jsx` (kind class on assessment rows if missing), `src/components/Quiz.jsx` (markup only if needed), `src/styles.css`

**Interfaces:** Consumes Task 4's spacing variables. Keeps every existing class used by the Edge scripts (`.plan-item.study|review|preview|assessment`, `.plan-date`, `.quiz`, `.choice`, `.quiz-quote`, `.task-line`, `.row.topic`, `.notes-files`).

- [ ] **Step 1: Date chip.** `.plan-date` contains `<span class="dow">MON</span><span class="dom">28</span>` (weekday short, upper case; day number) from the same date; the month stays visible in the week heading. On ≤ 640 px the chip sits above the day's items.
- [ ] **Step 2: Kind edges.** A 3 px left border per plan item: study `--kind-study` (blue, the accent), review `--kind-review` (violet), assessment/deadline `--kind-exam` (orange), preview `--kind-preview` (grey); the same colour on outline assessment rows. Light and dark values for each.
- [ ] **Step 3: Quiz panel.** Right/wrong choices use softer `--ok-soft`/`--warn-soft` fills with a 1 px border; quotes as a pull-quote (left rule in `--kind-study`, italic, `--ink-2`); spacing from the scale.
- [ ] **Step 4: Spacing pass** over the outline editor, notes card, plan settings and plan weeks with the scale; remove leftover one-off values.
- [ ] **Step 5: Edge check `ui-style.mjs`.** Demo → plan from 2026-12-15 → open the LU quiz and answer one. Assert: each `.plan-date` has `.dow` and `.dom`; computed `border-left-color` differs between a study item and an assessment item; 390 px no overflow; screenshots `outline.png`, `plan.png`, `quiz.png` and dark versions saved and looked at.
- [ ] **Step 6: Regression** as Task 3 Step 7, plus `ui-landing.mjs`.
- [ ] **Step 7: Checkpoint.** Suggested message: `style: carry style A through the outline, plan and quiz`.

---

### Task 6: Deployment config and steps

**Files:** Create `render.yaml`, `netlify.toml`; Modify `README.md` (new "Deploy your own" section), `package.json` (`"start": "node server/index.js"`)

- [ ] **Step 1: `render.yaml`** — one free web service: `runtime: node`, `buildCommand: npm ci`, `startCommand: npm start`, `healthCheckPath: /api/health`, env vars `GEMINI_API_KEY` (`sync: false`, entered in the dashboard), `ALLOWED_ORIGIN` (`sync: false`), `NODE_VERSION: 24`.
- [ ] **Step 2: `netlify.toml`** — `build.command = "npm run build"`, `build.publish = "dist"`, `NODE_VERSION = "24"`; `VITE_API_URL` is set in Netlify's dashboard (not committed).
- [ ] **Step 3: Verify the production build talks to a separate API locally:** `npm start` with `ALLOWED_ORIGIN=http://localhost:4173` and `PORT=3002`; `VITE_API_URL=http://localhost:3002 npm run build && npx vite preview --port 4173`; start the API with `DEMO_UPLOADS_PER_DAY=1`. In Edge at http://localhost:4173: the demo works and no waking banner shows; one real upload of `demo/syllabus.pdf` (2 AI calls) succeeds across origins; a second upload is refused with the exact upload-limit text. Expected: both as stated, no CORS errors in the console.
- [ ] **Step 4: README "Deploy your own"** with the owner's steps: make the repo public; Render → New → Blueprint from the repo → paste `GEMINI_API_KEY`, set `ALLOWED_ORIGIN` to the Netlify address; Netlify → Add site from GitHub → set `VITE_API_URL` to the Render address → deploy; then update `ALLOWED_ORIGIN` if the Netlify name changed. Note the demo-site limits.
- [ ] **Step 5: Checkpoint.** Suggested message: `chore(deploy): Render and Netlify config with deploy steps`. **Stop here: the owner creates the accounts and sites and pastes the key.** Resume at Task 7 when they send the two URLs.

---

### Task 7: Live checks, screenshots, README

**Files:** Create `docs/screenshots/*.png`; Modify `README.md`

- [ ] **Step 1: Cold-start check.** After the Render service has been idle ≥ 20 minutes, open the Netlify URL in Edge and time: page visible (expected < 3 s), waking banner shown, banner gone when the server answers (record the seconds).
- [ ] **Step 2: Live end-to-end** on the deployed site: demo (0 API calls), one upload of `demo/syllabus.pdf`, one notes upload, one quiz; 390 px; dark mode. Expected: all work; no console errors.
- [ ] **Step 3: Screenshots** from the deployed site at 1280×800 into `docs/screenshots/`: `landing.png`, `outline.png`, `plan.png`, `quiz.png` (demo data; the LU quiz with a quoted line visible). Look at each.
- [ ] **Step 4: README top:** live link, one-line pitch, the four screenshots; "Work in progress" line replaced with what's done; note the demo-site limits; check every command and path in the README still exists.
- [ ] **Step 5: Final regression** (unit tests, lint, format, build, all Edge scripts against local dev).
- [ ] **Step 6: Checkpoint.** Suggested message: `docs: live link, screenshots and deploy notes`.
