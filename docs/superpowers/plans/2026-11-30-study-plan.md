# Study Plan (Milestone 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the checked outline into a dated, follow-the-class study plan (study on the day taught, reviews before quizzes/exams, preview before class 1), including syllabi with no calendar dates via a student-entered start date.

**Architecture:** The server additionally verifies session dates and records each topic's/assessment's session label ("Day 4"). Everything else is pure client-side JS in `src/lib/` (date math, meeting-day parsing, session date calculation, effective dates, planner), rendered by two new components. No new AI calls per edit.

**Tech Stack:** Node 22.13+/24, Express 5, `@google/genai`, React 19 + Vite 8, plain CSS, `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-30-study-plan-design.md`

## Global Constraints

- No plan date may come from anywhere but: a verified syllabus date, a student-set date, or a date calculated from the student's start date. Sources are `'syllabus' | 'user' | 'calculated'`.
- A calculated date is never labelled "found in syllabus"; it reads "calculated from your start date".
- Items with `yearAssumed: true` get no plan date until the student confirms the year.
- All calendar dates are ISO `YYYY-MM-DD` strings; date math in UTC (`src/dates.js` convention).
- Weekday numbers are `0 = Sun … 6 = Sat` (JS `getUTCDay`).
- Defaults: `maxPerDay = 2` (switchable to 1); `studyDays = [0,1,2,3,4,5,6]`; review days: quiz 1, midterm/final 2; preview: ≤ 5 topics in the ≤ 7 allowed days before class 1; `from` = today (browser local date), editable.
- Client modules in `src/lib/` must be plain ESM with no browser APIs so `node --test` can import them.
- The user commits and types commit messages; every "Checkpoint" step means: stop, report changed files and a suggested Conventional Commits message.
- Formatting/linting: `npx prettier --write .` and `npx eslint .` must be clean at each checkpoint.

## Review Focus

1. **Day 1 vs Day 10 label matching** — "Day 1" must not match inside "Day 10" (session-label verification and lookup). Test in Task 1 and Task 3.
2. **`from` after the course has started / after the final** — past items are hidden, past reviews dropped, no crash and an empty-state message when nothing remains. Test in Task 4.
3. **Saved outlines from before this milestone** (localStorage `syllaplan:extraction:v2`, old demo) lack `session`, `dateSource`, `evidence` on sessions — must load and plan without errors (missing `dateSource` with a date ⇒ `'syllabus'`). Test in Task 3.
4. **Study days excluding the topic's own day / every day excluded** — placement moves to the next allowed day; `studyDays = []` yields no study/review items and a needs-input entry rather than an infinite loop. Test in Task 4.
5. **Unparseable meeting time** ("TBA", null, Korean text) — parser returns `[]`, the UI pre-selects nothing, and calculation refuses to run with no class days. Test in Task 2.

---

### Task 1: Verified session dates and session labels (server)

**Files:**
- Modify: `server/lib/extract.js` (OUTLINE_SCHEMA sessions/topics/assessments; SYSTEM prompt; `verifyOutline`)
- Modify: `scripts/check-extract.js` (new facts)
- Test: `tests/verify.test.js`

**Interfaces:**
- Produces (outline JSON, consumed by Tasks 3–6):
  - `sessions[]`: `{ label: string, date: string|null, dateSource: 'syllabus'|null, evidence: string|null }` — `date` kept only if `verifyDate({ quote: evidence, iso: date, identifiers: [label], ctx })` is ok and the evidence is found in the source.
  - `topics[].session`, `assessments[].session`: `string|null` — the matching session's label (the session's own spelling).
- Produces: `export function matchSessionLabel(label: string|null, evidence: string|null, evidenceFound: boolean, sessionLabels: string[]) -> string|null` in `server/lib/extract.js`.

- [ ] **Step 1: Write failing tests** in `tests/verify.test.js`:

```js
test('session dates are verified from their heading quote', () => {
  const out = verifyOutline(
    { ...fakeModelOutput([]), sessions: [
      { label: 'Day 4', date: '2026-12-28', evidence: 'Day 4 (Mon, Dec 28)' },
      { label: 'Day 5', date: '2026-12-30', evidence: 'Day 5 (Tue, Dec 29)' }, // wrong day
      { label: 'Day 6', date: '2026-12-30', evidence: 'Day 6 (Wed, Dec 31)' }, // not in PDF
    ] },
    text,
  );
  assert.deepEqual(out.sessions.map((s) => [s.date, s.dateSource]), [
    ['2026-12-28', 'syllabus'], [null, null], [null, null],
  ]);
});

test('session labels are kept only when the evidence shows them', () => {
  const labels = ['Day 1', 'Day 4', 'Day 10'];
  const ev = 'Day 4 (Mon, Dec 28): Quiz #1.';
  assert.equal(matchSessionLabel('Day 4', ev, true, labels), 'Day 4');
  assert.equal(matchSessionLabel('day 4', ev, true, labels), 'Day 4'); // session's spelling
  assert.equal(matchSessionLabel('Day 5', ev, true, labels), null);    // not in quote
  assert.equal(matchSessionLabel('Day 4', ev, false, labels), null);   // quote not in PDF
  assert.equal(matchSessionLabel('Day 1', 'Day 10 Final Q&A; Final exam', true, labels), null);
  assert.equal(matchSessionLabel('Day 7', 'Day 7 Applications', true, labels), null); // no such session
});
```

- [ ] **Step 2: Run** `npm test` — Expected: both new tests FAIL (`dateSource` undefined / `matchSessionLabel` not exported).

- [ ] **Step 3: Implement.**
  - Schema: sessions gain `evidence: str('Verbatim heading of this session row, e.g. "Day 4 (Mon, Dec 28)" or "Day 4". Copy exactly.', true)`; topics and assessments gain `session: str('Label of the session row this item is listed under, exactly as in sessions[].label, e.g. "Day 4". null if none.', true)`.
  - SYSTEM prompt: add rule `8. Set "session" on topics and assessments to the label of the class-session row they appear in (must equal one of sessions[].label). Each session's evidence is its row heading copied exactly.`
  - `verifyOutline`: sessions verified with `checkDated({ evidence, date, identifiers: [label] }, ctx)`; output `{ label, date, dateSource: date ? 'syllabus' : null, evidence }`. Topics/assessments get `session: matchSessionLabel(t.session, t.evidence, chk.evidenceFound, sessionLabels)` where `sessionLabels` are the cleaned session labels.
  - `matchSessionLabel`: find the session label equal to `label` after `normalize`; require the normalized evidence to contain it followed by a non-digit (regex `(?<![\p{L}\d])label(?!\d)`).

- [ ] **Step 4: Run** `npm test` — Expected: all PASS; existing 19 still pass.

- [ ] **Step 5: Add `check:extract` facts** in `scripts/check-extract.js`: `sessions dated & verified (13)`: every demo session has `dateSource === 'syllabus'`; `topics carry session labels (≥ 15)`: count of topics with non-null `session`. Run `npm run check:extract -- --from demo/extraction.json` — Expected: the two new facts FAIL on the old saved demo (that is fine; Task 7 regenerates it), all old facts PASS.

- [ ] **Step 6: Checkpoint** — suggested `feat(extract): verify session dates and record session labels`.

### Task 2: Date math, meeting-day parser, session date calculation (client lib)

**Files:**
- Create: `src/lib/isoDate.js`, `src/lib/classDays.js`, `src/lib/sessions.js`
- Test: `tests/sessions.test.js`

**Interfaces:**
- Produces:
  - `isoDate.js`: `addDays(iso: string, n: number) -> string`, `weekday(iso: string) -> number`, `todayLocal() -> string` (browser-local date as ISO), `compareIso(a, b) -> number`.
  - `classDays.js`: `parseMeetingDays(meetingTime: string|null) -> number[]` (sorted unique, `[]` if not parseable).
  - `sessions.js`:
    - `isDateless(sessions) -> boolean` — true when sessions exist and none has a date.
    - `calcSessionDates(sessions, { start: string, classDays: number[] }) -> Session[]` — assigns successive class days from `start` (if `start` is not a class day, the first class day after it) to every session whose `dateSource` is not `'user'`, in order, `dateSource: 'calculated'`; `user` dates are kept and following calculated ones continue after them. Returns sessions unchanged if `classDays` is empty.
    - `editSessionDate(sessions, index, iso|null, classDays) -> Session[]` — sets that session to `{ date: iso, dateSource: iso ? 'user' : null }`, then recalculates following `calculated` sessions to follow it on class days.
    - `sessionKey(label) -> string` — normalized lookup key (lowercase, collapsed spaces, trimmed).
  - `Session` = `{ label, date, dateSource, evidence? }`.

- [ ] **Step 1: Write failing tests** `tests/sessions.test.js`:

```js
test('parseMeetingDays', () => {
  assert.deepEqual(parseMeetingDays('Mon-Fri / 13:00-17:30'), [1, 2, 3, 4, 5]);
  assert.deepEqual(parseMeetingDays('Mon–Fri 09:30–12:25'), [1, 2, 3, 4, 5]);
  assert.deepEqual(parseMeetingDays('Mon/Wed 10:00'), [1, 3]);
  assert.deepEqual(parseMeetingDays('Tue & Thu'), [2, 4]);
  assert.deepEqual(parseMeetingDays('MWF 9am'), [1, 3, 5]);
  assert.deepEqual(parseMeetingDays('TTh 2pm'), [2, 4]);
  for (const x of ['TBA', null, '', '월-금 13:00']) assert.deepEqual(parseMeetingDays(x), []);
});

test('calcSessionDates: Calculus Day 1–10 from Mon 28 Dec, Mon–Fri', () => {
  const s = Array.from({ length: 10 }, (_, i) => ({ label: `Day ${i + 1}`, date: null, dateSource: null }));
  const out = calcSessionDates(s, { start: '2026-12-28', classDays: [1, 2, 3, 4, 5] });
  assert.equal(out[4].date, '2027-01-01');            // Day 5 = Fri 1 Jan
  assert.equal(out[5].date, '2027-01-04');            // Day 6 = Mon 4 Jan
  assert.ok(out.every((x) => x.dateSource === 'calculated'));
  // Start on a Sunday: first class day after it.
  assert.equal(calcSessionDates(s, { start: '2026-12-27', classDays: [1,2,3,4,5] })[0].date, '2026-12-28');
  assert.deepEqual(calcSessionDates(s, { start: '2026-12-28', classDays: [] }), s);
});

test('editSessionDate: a holiday shifts later calculated days, not user days', () => {
  const s = calcSessionDates(
    Array.from({ length: 10 }, (_, i) => ({ label: `Day ${i + 1}`, date: null, dateSource: null })),
    { start: '2026-12-28', classDays: [1, 2, 3, 4, 5] },
  );
  const moved = editSessionDate(s, 4, '2027-01-04', [1, 2, 3, 4, 5]); // no class on 1 Jan
  assert.deepEqual([moved[4].date, moved[4].dateSource], ['2027-01-04', 'user']);
  assert.equal(moved[5].date, '2027-01-05');
  assert.equal(moved[3].date, '2026-12-31'); // earlier ones untouched
});

test('isDateless and sessionKey', () => {
  assert.equal(isDateless([{ label: 'Day 1', date: null }]), true);
  assert.equal(isDateless([{ label: 'Day 1', date: '2026-12-22' }]), false);
  assert.equal(isDateless([]), false);
  assert.equal(sessionKey('  Day   4 '), 'day 4');
});
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the three modules per Interfaces. Parser approach: normalize dashes; match day tokens (`sun|mon|tue(s)?|wed|thu(r|rs)?|fri|sat` and full names); a `A-B` / `A–B` / `A to B` pair expands to the range; otherwise collect listed days; if no full/abbreviated names, try compact letter codes `M T W Th R F S Su` only when the token consists solely of those codes (`MWF`, `TTh`, `TR`).
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Checkpoint** — suggested `feat(plan): session date calculation and meeting-day parser`.

### Task 3: Effective dates

**Files:**
- Create: `src/lib/effective.js`
- Test: `tests/effective.test.js`

**Interfaces:**
- Consumes: `sessionKey` (Task 2); outline fields from Task 1.
- Produces: `effectiveDates(outline) -> { topics: Map<id, Eff>, assessments: Map<id, Eff> }` where
  `Eff = { date: string, source: 'syllabus'|'user'|'calculated', via: 'own'|'session' } | { date: null, reason: 'no-date'|'year-unconfirmed' }`.
  Rules: own date first (topic `taughtOn` with `taughtOnCheck` `'verified'` → `'syllabus'`, `'user'` → `'user'`; assessment `date`/`dateCheck` likewise); else the session's date by `sessionKey(item.session)`, source = session `dateSource ?? 'syllabus'`; `yearAssumed: true` → `{ date: null, reason: 'year-unconfirmed' }` (own date only; still falls through to nothing).

- [ ] **Step 1: Write failing tests** `tests/effective.test.js`:
  - Saved demo (`demo/extraction.json`, `outline`): `Quiz #1` → `{ date: '2026-12-28', source: 'syllabus', via: 'own' }`; `Midterm Exam 1` → `{ date: null, reason: 'no-date' }`.
  - Old-shape outline (sessions without `dateSource`, items without `session`) does not throw and gives own dates.
  - Calculus-shaped outline (sessions from Task 2's calc, midterm `session: 'Day 6'`, no own date) → `{ date: '2027-01-04', source: 'calculated', via: 'session' }`; a topic with `session: 'Day 1'` resolves to Day 1, not Day 10.
  - Topic with `taughtOn: '2026-09-15', taughtOnCheck: 'verified', yearAssumed: true` → `{ date: null, reason: 'year-unconfirmed' }`.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `effectiveDates`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Checkpoint** — suggested `feat(plan): effective dates with provenance`.

### Task 4: Planner

**Files:**
- Create: `src/lib/plan.js`
- Test: `tests/plan.test.js`

**Interfaces:**
- Consumes: `effectiveDates` (Task 3), `addDays`, `weekday`, `compareIso` (Task 2).
- Produces: `buildPlan({ outline, from, studyDays = [0..6], maxPerDay = 2 }) -> Plan`:
  - `Plan = { days: Day[], needsInput: Need[], summary: { topics, assessments, firstDay, lastDay, classStart, previewStart } }`
  - `Day = { date, items: Item[] }` (only days with items, ascending; items ordered assessment, review, study, preview)
  - `Item = { key, kind: 'study'|'preview'|'review'|'assessment', topicId?, topicIds?, assessmentId?, source?, warning? }`; keys: `study:<topicId>`, `preview:<topicId>`, `review:<assessmentId>:<1|2>`, `assessment:<assessmentId>`; `warning = { after: assessmentId }` when a study item lands on/after the date of the next quiz/midterm/final following the topic's date.
  - `Need = { kind: 'topic'|'assessment'|'start-date'|'study-days', id?, name, reason, dateText? }`.
- Rules exactly as spec §4 (assessment days; reviews: quiz 1, midterm/final 2 allowed days before, coverage `[prevDate, examDate)` where prev is the previous dated quiz/midterm/final for a quiz and the previous dated midterm/final for a midterm/final; study first-fit ≥ max(date, from) with `maxPerDay`; topics with date < `from` not studied; preview ≤ 5 topics on the last ≤ 5 of the ≤ 7 allowed days before `classStart` and ≥ `from`, `classStart` = earliest dated session, else earliest topic date). Placement searches at most 366 days ahead; with `studyDays = []`, emit `Need { kind: 'study-days' }` and no study/review/preview items. Dateless sessions with no dates ⇒ `Need { kind: 'start-date' }`.

- [ ] **Step 1: Write failing tests** `tests/plan.test.js` on the saved demo outline with `from: '2026-12-15'`:
  - preview items on `2026-12-17 … 2026-12-21` for the first 5 topics in outline order;
  - exactly one `review:<Quiz #1>:1` on `2026-12-27` whose `topicIds` are all topics with effective date `< 2026-12-28` (6);
  - final reviews on `2027-01-06` and `2027-01-07`, each covering every topic dated `< 2027-01-08`;
  - every day has ≤ 2 `study` items; every study date ≥ its topic's date; no item before `from`;
  - `needsInput` contains both midterms with `dateText` `'Week 1'` / `'Week 2'`;
  - `maxPerDay: 1` ⇒ ≤ 1 study per day and later last study date.
  - Review Focus 2: `from: '2027-01-07'` ⇒ no item before 7 Jan, Quiz #1 absent, final present; `from: '2027-02-01'` ⇒ `days` empty, no throw.
  - Review Focus 4: `studyDays: [1,2,3,4,5]` ⇒ no study/review/preview item on a Sat/Sun (assessment items may); `studyDays: []` ⇒ only assessment items and a `study-days` need.
  - Calculus-shaped outline with no session dates ⇒ only `Need { kind: 'start-date' }` plus undated items; after `calcSessionDates(start '2026-12-28')`, the midterm assessment item is on `2027-01-04` with `source: 'calculated'`.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `buildPlan`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Checkpoint** — suggested `feat(plan): deterministic follow-the-class planner`.

### Task 5: Session calendar and calculated dates in the outline (UI)

**Files:**
- Create: `src/components/SessionCalendar.jsx`
- Modify: `src/components/OutlineEditor.jsx` (replace `SessionsSummary`; TopicRow/AssessmentRow show session-derived dates; enable the plan button via new `onBuildPlan` prop)
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `parseMeetingDays`, `isDateless`, `calcSessionDates`, `editSessionDate` (Task 2); `effectiveDates` (Task 3).
- Produces: `<SessionCalendar sessions meetingTime onChange={(sessions) => void} />`; `OutlineEditor` gains prop `onBuildPlan: () => void`.

- [ ] **Step 1: Implement SessionCalendar.** Collapsible list `Day 4 · Mon 28 Dec · found in syllabus | calculated from your start date | set by you`, each date editable (calls `editSessionDate`). If `isDateless`: open by default with the prompt "This syllabus doesn't give dates. When is the first class?", a start date input, Mon–Sun toggle chips pre-selected from `parseMeetingDays(meetingTime)`, and a "Calculate dates" button (disabled with no start or no class days).
- [ ] **Step 2: Rows.** When a topic/assessment has no own date but an effective date via its session, show `Day 6 · Mon 4 Jan · calculated from your start date` (or `· from the class schedule` when the session date is from the syllabus); `pill ok` only for source `'syllabus'`.
- [ ] **Step 3: Plan button.** Enable "Looks right — build my study plan"; it calls `onBuildPlan`.
- [ ] **Step 4: Verify** `npm run build`, `npx eslint .` clean; `npm run dev`, load demo, confirm sessions list shows 13 "found in syllabus" rows (after Task 7's demo) — or for now, rows without `dateSource` display as syllabus.
- [ ] **Step 5: Checkpoint** — suggested `feat(ui): editable class sessions with start-date calculation`.

### Task 6: Study plan section (UI)

**Files:**
- Create: `src/components/StudyPlan.jsx`
- Modify: `src/App.jsx` (section 3; persistent plan settings and done state), `src/styles.css`

**Interfaces:**
- Consumes: `buildPlan` (Task 4), `todayLocal` (Task 2), `formatDate` (`src/dates.js`), `usePersistentState`.
- Produces: `<StudyPlan outline settings onSettings done onToggleDone />`; localStorage keys `syllaplan:plan:v1` = `{ shown: boolean, from: string|null, studyDays: number[], maxPerDay: 1|2 }` and `syllaplan:done:v1` = `{ [itemKey]: true }`. "Start over" clears both.

- [ ] **Step 1: App.** Section 3 renders `StudyPlan` once `settings.shown` (set by `onBuildPlan`, then `scrollIntoView`); before that the section shows "Check the outline above, then build your plan."
- [ ] **Step 2: StudyPlan.** Header: summary line, "Plan from" date (empty ⇒ today), study-day chips, 1/2 topics per day. "Needs your input" box listing `needsInput` with an action hint per reason. Days grouped by ISO week with a heading per week; each item a row with checkbox (`done[key]`), label (`Study · <title> · <reference>`, `Preview · …`, `Review for <assessment> · N topics` expandable, `<assessment> today` / `Due · <name>`), a small source note for calculated/user dates, and the spill-over warning text. Empty state when `days` is empty. Pre-preview note `Classes start <date> — previews begin <date>.` when `from` < `previewStart`.
- [ ] **Step 3: Verify** with a scratchpad Playwright script driving Edge (`channel: 'msedge'`) against `npm run dev`: load demo → click build → plan visible; set Plan-from `2026-12-15` → preview rows on 17–21 Dec; change Quiz #1's date → its review moves; tick a checkbox, reload → still ticked; no console errors; 390 px width layout stacks. Screenshot to scratchpad.
- [ ] **Step 4: Checkpoint** — suggested `feat(ui): study plan section`.

### Task 7: Regenerate demo, live checks, docs

**Files:**
- Modify: `demo/extraction.json` (via `npm run demo:save`), `README.md` (how the plan works; "no invented dates" incl. calculated dates)

- [ ] **Step 1:** `npm run demo:save` (2 AI calls). Then `npm run check:extract -- --from demo/extraction.json` — Expected: all facts PASS including Task 1's two new ones. If a fact fails, inspect, fix the prompt, re-save once.
- [ ] **Step 2:** `npm run check:extract -- "Calculus-1_Shen-Yang-1.pdf"` — Expected: 0 dated items, Mid-term Exam `session` = "Day 6", ≥ 8 topics with a session label.
- [ ] **Step 3:** Browser: upload the Calculus PDF live → enter start date 2026-12-28 with Mon–Fri → plan shows the midterm on Mon 4 Jan marked "calculated from your start date".
- [ ] **Step 4:** README: a "Study plan" subsection (rules in 4 lines; provenance labels). `npm test`, `npm run build`, Prettier, ESLint all clean.
- [ ] **Step 5: Checkpoint** — suggested `feat: milestone 2 study plan with regenerated demo`.
