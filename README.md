# Syllaplan

Upload a syllabus PDF → get the course structure, a dated study plan, and practice quizzes.

Built for SLAY HACKS 2026. _Work in progress: milestones 1 (upload + extraction) and 2 (study plan) are done; quizzes are next._

## How it works

1. **Read** — `pdf-parse` pulls the text out of the PDF. A quick heuristic scores text legibility
   (scanned pages, broken font encodings) and refuses to call the AI on unreadable text. It does
   not measure layout: tables still arrive flattened, which the AI step is instructed to handle.
2. **Understand** — Gemini (default `gemini-3.5-flash-lite`, via the `@google/genai` SDK) extracts the
   course, sessions, ordered topics (including separate software tracks such as MATLAB chapters),
   assessments and grading into a strict JSON schema. Every topic and assessment must quote the
   syllabus.
3. **Verify** — the server, not the AI, decides whether a date is kept. A date survives only if
   its quote is one contiguous passage of the PDF text, the quote names that item (including its
   number: `Quiz #2` ≠ `Quiz #1`), the date belongs to that item (the date right after it in the
   same sentence, or the day heading it is listed under), any weekday or year next to it matches,
   and it falls within the course's own printed date range. Anything else is removed and shown as
   an _"AI guessed X, but…"_ suggestion — the app never invents a date.
4. **Audit** — a second Gemini call looks for places where the syllabus disagrees with itself
   (e.g. one midterm in the requirements, two in the schedule). Each finding must cite two
   different passages that both mention the item; the server drops any it cannot find verbatim.
   The quotes are checked, the AI's reading of them is not, so the UI labels these as _possible_
   inconsistencies.
5. **Review** — you edit the outline before anything is planned: dates, topics, subtopics,
   coverage, grading and class-session dates. Undated assessments are listed separately and are
   not scheduled until you give them a date. Session dates are verified from each row's heading,
   and each topic/assessment is linked to the session row ("Day 4") it is listed under.
6. **Plan** — a fixed set of rules in the browser (no AI, so it re-plans instantly as you edit)
   turns the outline into a day-by-day plan that follows the class:
   - study each topic on the day it is taught (at most 2 a day, or 1), from today or a chosen date;
   - review 1 day before each quiz and 2 days before each midterm/final (finals are cumulative);
   - preview the first topics in the week before class 1;
   - anything without a usable date goes to a _Needs your input_ list instead of being guessed.

   Every date in the plan says where it came from: **found in syllabus**, **set by you**, or
   **calculated from your start date** — for syllabi that number their sessions ("Day 1 … Day 10")
   without calendar dates, you enter the first class date and the class days (read from the
   class time, e.g. "Mon-Fri"), and can move any session for a holiday. A date whose year the
   syllabus never states is held back until you confirm it.

The built-in **"Try the demo syllabus"** button shows a saved, reviewed extraction of
`demo/syllabus.pdf` (a real course syllabus with the instructor's details redacted), so it is
instant and uses no AI quota. Uploading your own PDF runs the AI live.

## Run locally

Requires Node.js 22.13+ or 24+ (tested on 24); ESLint 10 needs at least this.

```sh
npm install
cp .env.example .env      # Windows PowerShell: Copy-Item .env.example .env
# paste your key into .env (see below)
npm run dev               # API on :3001, web app on http://localhost:5173
```

### API key setup

1. Create a free key at <https://aistudio.google.com/apikey>.
2. Put it in `.env` as `GEMINI_API_KEY=...`. The `.env` file is git-ignored and never committed;
   the key is only used server-side and is never sent to the browser.

The free tier allows only a small number of requests per day per model. Each upload uses two.
If the default model is overloaded or out of quota, the server falls back to
`GEMINI_FALLBACK_MODEL` (default `gemini-3.1-flash-lite`); you can also set `GEMINI_MODEL`.

## Scripts

| Command                                       | What it does                                                         |
| --------------------------------------------- | -------------------------------------------------------------------- |
| `npm run dev`                                 | API + web app with hot reload                                        |
| `npm test`                                    | Unit tests for date, quote and audit verification (no API key)       |
| `npm run check:pdf`                           | Print the raw text and quality score of `demo/syllabus.pdf`          |
| `npm run check:extract`                       | Live extraction of the demo (2 AI calls); fails if a known fact is wrong |
| `npm run check:extract -- --from <file.json>` | Same checks on a saved result, no AI calls                           |
| `npm run demo:save`                           | Regenerate `demo/extraction.json` (2 AI calls) — review before committing |
| `npm run lint` / `npm run format`             | ESLint / Prettier                                                    |

## Privacy

No accounts, no database. The PDF is held in memory only for the request, its text is sent to the
Google Gemini API for extraction, and the result lives in your browser's `localStorage`. Server
logs record only error codes, never syllabus content or keys.
