# Milestone 3 — Quizzes from your notes (design)

## Intent

A student clicks a topic and gets a short practice quiz. The syllabus only names topics
("3.6 LU-Decomposition"); it doesn't say what the course teaches about them, so questions
written from the topic name alone can drift from the course. The quiz is therefore built
from the student's own course notes, and every question shows the line of the notes it is
based on — checked to really be there, the same way extracted dates are checked against the
syllabus. Without notes for a topic, the quiz still works but is clearly labelled as written
from the topic name.

This milestone also delivers the plan's per-topic task line ("redo the 3.4 examples…"),
deferred from milestone 2: it comes from the same call.

Judging: Innovation 25%, Technical 25%, Real World Impact 20%, AI Integration & Responsible
Use 15%, UX 15%. The demo story ends "PDF in, plan and quizzes out".

## Goals

- Upload course notes once (one or more PDFs) for the whole course.
- "Quiz me" on any topic: 3–5 questions, multiple choice and short answer, each with answer,
  explanation and — when notes cover the topic — a verified quote from the notes.
- One Gemini call per quiz, made only when the student asks; quizzes saved in the browser.
- The topic's task line shown in the plan once its quiz exists.
- The demo works with zero API calls: openly licensed notes and pre-generated quizzes ship
  with it.

## Non-goals

- AI grading of short answers (student self-marks "Got it / Missed it").
- Spaced repetition, flashcards, scores over time, quizzes for assessments (topics only).
- OCR of scanned notes (poor text → the same clear error as for syllabi).
- Generating quizzes in the background or for all topics at once.

## Anti-goals (a failure even if it works)

- A question shown as "from your notes" whose quote isn't in the notes.
- A quiz written from the topic name only, shown without that label.
- Spending quota the student didn't ask for (prefetch, auto-retry, auto-regenerate).
- Notes stored or logged on the server.

## Constraints

- Free tier: ~20 calls/day per model (default `gemini-3.5-flash-lite`, fallback
  `gemini-3.1-flash-lite`, existing `server/lib/gemini.js` handling, cancellation and logging).
- Logs: reason codes and error names only — never notes, questions or syllabus text.
- No database. Notes text can be large (a textbook ≈ 1–2 M characters), too big for
  localStorage (~5 MB shared with the outline) → notes text lives in IndexedDB.
- Upload limit stays 10 MB per file (existing `MAX_BYTES`).
- Only openly licensed notes are committed (demo); `.gitignore` keeps `*.pdf` out except named
  demo files.

## Approaches considered

1. **Send all notes on every call** — simplest, but a textbook is 60–80k tokens per click:
   slow (10–20 s) and risks the free tier's per-minute token limit.
2. **Pick the relevant pages first (plain word matching), then one call** — fast and cheap,
   and the quiz can say which pages it used. Risk: wording in notes differs from the
   syllabus → weak matches fall back to the labelled topic-name quiz instead of guessing.
3. **Two AI calls (pick sections, then write)** — best page-finding, doubles the calls.

**Chosen: 2** (project owner), with: notes ≤ 30 pages in total are sent whole.
Grounding: **B — notes-based, verified quotes, labelled fallback** (project owner).
Notes: **uploaded once for the whole course** (project owner), plus a per-topic "paste
notes" box for topics the upload doesn't cover.
Demo notes: **an openly licensed textbook** (project owner) — Kuttler, *A First Course in
Linear Algebra*, Lyryx edition, CC BY 4.0 (my pick: covers LU, QR, least squares,
quadratic forms and SVD like the course; attribution-only licence).

## Design

### 1. Notes upload (section 1, under the syllabus)

```
Course notes (optional) — quizzes are written from these   [+ Add notes PDFs]
  kuttler-linear-algebra.pdf · 512 pages ✓   ✕
```

- `POST /api/notes` (multipart, field `files`, up to 5 files, 10 MB each). Server: `assertPdf`,
  `readPdf`, `assessTextQuality` per file; returns
  `{ files: [{ name, pageCount }], pages: [{ file, page, text }] }` (page numbers 1-based,
  text as extracted). Poor-quality or non-PDF files are rejected by name with the existing
  messages; the others still load. Nothing is kept on the server.
- Browser stores `pages` in IndexedDB (database `syllaplan`, store `notes`); localStorage key
  `syllaplan:notes:v1` holds only the file list `[{ name, pageCount }]`.
- Notes belong to the loaded syllabus: a new upload, demo load or "Start over" clears notes
  and quizzes (same reset as the plan's). Removing a file removes its pages; saved quizzes stay
  (they show the pages they were made from). Editing a topic's title keeps its quiz; Regenerate
  is there if the student wants a new one.
- Small print under the button: "Only upload notes you're allowed to use. They're read to
  write quizzes and not stored on our server."

### 2. Finding the pages for a topic (browser, pure function)

`src/lib/retrieve.js`: `pickPages(topic, pages, { max = 6 }) → { pages, covered }`.

- If all notes together are ≤ 30 pages: return them all, `covered: true`.
- Otherwise score each page against the topic's words: title and subtopics (not the section
  numbers — notes from another book number differently). A topic with a track ("MATLAB")
  only matches pages that mention the track: a MATLAB chapter called "Vectors and Matrices"
  must not be quizzed from the textbook's maths pages. Lower-case, drop stop words
  and words under 3 letters, light stemming (strip plural/-ing/-tion endings consistently);
  score = sum over query terms of term frequency on the page × inverse page frequency
  (BM25-style); multi-word phrases from the title found verbatim on the page count extra.
- `covered` = best score reaches a threshold the builder calibrates on the demo notes (each
  non-MATLAB demo topic covered; MATLAB topics not covered).
- Return the top `max` pages (in page order) and their file/page references.
- A topic's pasted notes (per-topic box) are used instead, always `covered: true`.

### 3. The quiz call

`POST /api/quiz` with JSON
`{ course: { title }, topic: { title, reference, subtopics, track }, excerpts: [{ file, page, text }] }`
(`excerpts` empty = topic-name mode). Body limit ~200 KB.

Gemini (one `generateJson` call, structured output) returns:

```
{ task: string,                     // one line for the plan, ≤ 120 chars, no dates
  questions: [{ type: 'mcq' | 'short', question, choices?: [4 strings], answerIndex?,
                answer, explanation, quote }] }   // quote: exact words from an excerpt
```

Prompt rules: 3–5 questions; at least one of each type; test understanding of this topic,
not trivia; with excerpts, every question must be answerable from them and `quote` must be
copied exactly from one excerpt; without excerpts, `quote` is empty and questions stay at the
level a first course would expect for the topic and course title; no dates or deadlines.

Server verification (`server/lib/quiz.js`, `verifyQuiz(raw, excerpts)`):
- mcq: exactly 4 distinct non-empty choices, `answerIndex` 0–3; short: non-empty `answer`.
- With excerpts: `quote` must be found in one excerpt (existing `quoteSpans`/normalisation,
  same tolerance as syllabus quotes); the question records `{ file, page }` of the match.
  Questions failing this are dropped.
- Keep at most 5. Always report `dropped: n`. If fewer than 2 grounded questions survive
  (including 0), the UI says how many couldn't be checked against the notes and offers
  Regenerate — it never silently switches to topic-name mode.
- `task`: trimmed, ≤ 120 chars, dropped if it contains a date-like string.
- Response: `{ grounded, pages: [{file, page}], task, questions, dropped }`.

Errors reuse the extract route's mapping (429 → "Daily AI limit reached — try again later",
timeouts, cancellation on client disconnect).

### 4. Quiz UI

"Quiz me" button on each study/preview item in the plan and on each topic row in the outline.
It opens the topic's quiz inline below the row (one open at a time).

```
┌ Quiz · LU-Decomposition (3.6–3.8) ─────────────────────── Regenerate ✕ ┐
│ Written by AI from your notes: kuttler-linear-algebra.pdf pp. 112–118  │
│ 1. Which matrix … ?   ( ) a  ( ) b  ( ) c  ( ) d                        │
│    → after choosing: ✓ / ✗ + explanation                                │
│    From your notes, p. 114: "An LU factorization of A is …"            │
│ 2. Short answer: …                       [Show answer]                 │
│    → answer + explanation + quote · [Got it] [Missed it]               │
│ Score so far: 1 / 2                                                     │
└────────────────────────────────────────────────────────────────────────┘
```

- Topic-name mode banner (amber): "Written by AI from the topic name, not from your course
  materials — check it against your notes." No quote lines.
- Grounded banner: "Written by AI from your notes … The quoted lines are checked; the
  answers aren't — check anything that looks off."
- Opening a topic with a saved quiz shows it with no call. First open with no saved quiz
  shows "Make quiz" (one call) rather than calling on open — the student always triggers
  calls explicitly. Loading state with Cancel; errors inline.
- Saved: localStorage `syllaplan:quizzes:v1` = `{ [topicId]: { createdAt, grounded, pages,
  task, questions, answers: { [i]: choiceIndex | 'got' | 'missed' } } }`.
- Plan item: once a topic has a quiz, its `task` shows under the study item, labelled
  "AI suggestion", plus a small "quiz: 3/5" if answered.

### 5. Demo

- `demo/notes/` holds the Kuttler PDF (CC BY 4.0) with `demo/notes/ATTRIBUTION.md` (title,
  author, Lyryx, licence, source URL, "unmodified" or what was trimmed). `.gitignore` adds
  `!demo/notes/*.pdf`.
- `demo/notes.json`: pre-extracted pages (served statically and fetched when "Try the demo"
  loads, not bundled into the JS).
- `demo/quizzes.json`: pre-generated quizzes for every demo topic, keyed by the topic ids in
  `demo/extraction.json` (regenerating the extraction means re-running this), made by
  `npm run demo:quizzes` (skips topics already saved, so it can run over two days of quota).
- "Try the demo" loads extraction + notes + quizzes: zero calls.

### 6. Testing

- Offline (`node --test`): `verifyQuiz` with fake model output (real quote kept, made-up quote
  dropped, quote from a different excerpt records that page, malformed mcq dropped, dated task
  dropped, topic-name mode needs no quote); `pickPages` on `demo/notes.json` (LU topic's top
  pages contain "LU", SVD topic's contain "singular value", MATLAB topics not covered,
  ≤ 30-page notes returned whole); `/api/notes` rejects a non-PDF but keeps the good file.
- `npm run check:quiz` — live: one grounded topic, one topic-name topic; prints counts and
  verification results (2 calls).
- Edge UI script: upload-free demo → open a saved quiz, answer, reload keeps answers, task
  line in plan, new syllabus clears quizzes.

## Left to the builder

- Exact scoring weights, stop-word list and coverage threshold (calibrated on demo notes,
  recorded in tests).
- Whether the demo PDF is the whole book or trimmed to the chapters the demo uses (whole book
  is simpler; trim only if repo size becomes a problem).
- Component structure and styling, following the existing plain-CSS patterns.
