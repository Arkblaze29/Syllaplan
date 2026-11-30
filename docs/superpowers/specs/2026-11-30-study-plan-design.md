# Milestone 2 — Study plan (design)

Status: draft for approval · 2026-11-30

## Intent

A student has just checked the AI's outline of their syllabus. They now get a day-by-day
study plan from today to the final exam that keeps pace with the actual classes:
study each topic right after it is taught, review before each quiz and exam, and a light
preview before the course starts.

The plan must keep Syllaplan's core promise: **no date in it is invented.** Every date
traces back to (a) a date verified in the syllabus, (b) a date the student set, or
(c) a date calculated from a start date the student entered — and the plan says which.

It must also work for syllabi without calendar dates (the Hanyang Calculus form: "Day 1 …
Day 10", midterm "Day 6"), not only the fully dated Yonsei format.

## Goals

- A dated plan, from today (or a chosen "plan from" date) to the last dated exam.
- Topics in syllabus order, at most 2 study topics per day, starting on the day each is taught.
- Extra review days before each quiz, midterm and final.
- Dateless syllabi: the student enters the first class date; session dates are calculated
  from it and the class days, shown in a list they can correct (holidays, make-up days).
- Everything recalculates instantly when the student edits the outline; no AI call.
- Clear "needs your input" list for anything that could not be placed.

## Non-goals (this milestone)

- AI-written per-day task text ("redo 3.4 examples…") — comes with milestone 3's quiz call.
- Calendar export (.ics), reminders, accounts, syncing.
- Spaced repetition beyond the pre-assessment reviews.
- Calculating dates for a syllabus where only *some* sessions are dated.

## Anti-goals (failure even if it "works")

- Any plan date not traceable to verified syllabus text, the student's own input, or their
  start date.
- A calculated date labelled "found in syllabus".
- Scheduling an item whose year the syllabus never stated before the student confirms it.
- An AI call per edit (quota, latency).

## Approaches considered

1. **Deterministic rules in the browser** — a pure function turns the edited outline into the
   plan. Instant, no quota, offline on the saved demo, unit-testable, cannot invent dates.
2. **Gemini writes the plan** — more visibly "AI", but quota and ~10 s per edit, and its dates
   would need re-checking by the same rules as option 1.
3. **Rules for dates + Gemini writes each day's tasks** — extra value, but an extra call and
   overlaps milestone 3.

**Chosen: 1 now; 3's task text later via milestone 3's per-topic quiz call** (agreed with the
project owner). Pedagogy chosen: **"follow the class"** (study on/after the day taught),
not "study ahead".

## Design

### 1. Extraction changes (server)

- `sessions[]` gain `evidence`: a short verbatim quote of the session's heading, e.g.
  `"Day 4 (Mon, Dec 28)"`. A session date is kept only if `verifyDate` confirms it from that
  quote with the session label as the identifier (same rules as topics/assessments). Today
  session dates are not verified at all — this closes that gap.
- `topics[]` and `assessments[]` gain `session`: the label of the session row they are listed
  under, exactly as the syllabus writes it ("Day 4", "Week 3"), or null.
  Kept only if (a) the item's evidence quote was found in the PDF and (b) the label appears in
  that quote and (c) it matches one of the outline's session labels (normalized). Otherwise null.
- Prompt: one added rule describing `session`; schema descriptions updated.
- `demo/extraction.json` regenerated once (2 AI calls); `check:extract` gains facts:
  Linear Algebra topics carry session labels; Calculus Midterm `session` = "Day 6".

### 2. Session calendar (outline section, client)

The current read-only "N class sessions" summary becomes an editable list:
`Day 4 · Mon 28 Dec · found in syllabus`.

- Each session has `dateSource`: `syllabus` (verified) | `calculated` | `user`.
- **No session dated** (Calculus): a prompt "This syllabus doesn't give dates. When is the
  first class?" with a date input and class-day chips (Mon…Sun), pre-selected from
  `course.meetingTime` by a small parser ("Mon-Fri", "Mon/Wed", "MWF", "Tue & Thu";
  if it can't parse, none are pre-selected and the student picks). Sessions get the
  successive class days in order, `dateSource: 'calculated'`.
- Editing one session's date sets it to `user`; the *calculated* sessions after it are
  recalculated to follow it (this is how a holiday or make-up day is handled). `user` and
  `syllabus` dates never move.
- Partly dated syllabi: undated sessions stay undated (non-goal).

### 3. Effective dates

Pure helper used by both the outline and the planner:

- Topic: `taughtOn` if set (verified or user), else its `session`'s date. Source carried
  along: `syllabus` / `user` / `calculated`.
- Assessment: `date` if set, else its `session`'s date, same sources.
- Items with `yearAssumed` (year not stated, not yet confirmed) get **no** effective date;
  they go to "needs your input".
- The outline row shows calculated dates as "Taught 28 Dec · calculated from your start date".

### 4. Planner — `src/lib/plan.js` (pure function)

`buildPlan({ topics, assessments, sessions, from, studyDays, maxPerDay = 2 })`
→ `{ days: [{ date, items: [...] }], needsInput: [...], summary }`

Items are `study`, `preview`, `review`, `assessment` (exam held / deliverable due), each with
the topic/assessment ids and the date source.

Rules, in order:

1. **Assessment days.** Each dated assessment on or after `from` appears on its date.
2. **Reviews.** Quiz: 1 review day before it. Midterm / final: 2 review days before it.
   Review days are the nearest allowed study days before the assessment (on or after `from`).
   A quiz review covers topics taught since the previous dated quiz/midterm/final; a midterm
   review covers everything taught since the previous dated midterm/final; a final review
   is cumulative and covers every topic taught before it (corrected after Codex review 3).
   Reviews list topics; they don't count toward `maxPerDay`. Assignments/deliverables get no review.
3. **Study.** In outline order, each topic with an effective date ≥ `from` is placed on the
   first allowed day ≥ its date with fewer than `maxPerDay` study topics. Topics already
   taught before `from` are not re-studied (they still appear in later reviews). If a topic
   spills past an assessment that covers it, the item carries a warning.
4. **Preview.** In the up-to-7 allowed days before the first class (and on/after `from`),
   preview the first topics, 1 per day, in order, at most 5, ending the day before class 1.
5. **Needs your input:** topics with no effective date; assessments with no date
   (showing what the syllabus says, e.g. "Week 1"); unconfirmed-year items; no start date
   for a dateless syllabus.

`from` defaults to today (browser-local date) and is editable ("Plan from"), so a demo can
be viewed as if it were the first week of class. `studyDays` defaults to all 7 days.

### 5. Plan section (section 3, client)

- "Looks right — build my study plan" is enabled; it reveals section 3 and scrolls to it.
  From then on the plan follows outline edits live.
- Header: summary ("18 topics · 4 assessments · 1–21 Jan"), Plan-from date, study-day chips,
  1 or 2 topics per day.
- Body grouped by week; each day lists its items as rows with a done checkbox:
  `Study · Vectors · Ch. 1.1–1.3` · `Review for Quiz #1 · 5 topics ▸` ·
  `Quiz #1 today` · `Due · MATLAB Onramp proof`. Calculated dates are visibly marked.
- Done state persists in localStorage keyed by item kind + topic/assessment id (not date), so
  it survives replanning.
- "Needs your input" box at the top lists unplaced items, each with what to do.
- Before the preview window: a line "Classes start Tue 22 Dec — previews begin Tue 15 Dec."

### 6. Testing

- Unit: meeting-time parser; session date calculation incl. a user-moved holiday; session /
  `session`-label verification; planner on the saved Linear Algebra outline (reviews before
  each quiz, final review cumulative, ≤ 2 study topics/day, nothing before `from`,
  midterms in needs-input) and on a Calculus-shaped outline with a start date (Midterm lands on
  Day 6's calculated date, labelled calculated).
- Saved-demo check (offline) and one live run per syllabus.
- Browser run (Edge via Playwright script): demo → plan renders; edit a date → plan updates;
  Calculus-shaped upload → start date → plan appears.

## Calls made by the builder (for review)

- Review lengths: 1 day before quizzes, 2 before midterms/finals; final review is cumulative.
- Preview: up to 5 topics in the 7 days before class 1.
- Study days default to all 7; max 2 topics/day, switchable to 1.
- "Plan from" date is editable (defaults to today) — mainly so the demo is meaningful
  before the course starts.
- Moving one calculated session date shifts later calculated dates.
- Spill-over past a covering assessment is allowed and warned, not prevented.
