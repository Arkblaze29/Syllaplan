# Syllaplan

Upload a syllabus PDF → get the course structure, a dated study plan, and practice quizzes.

**Try it: <https://syllaplan-web.onrender.com/>** — click **Try the demo syllabus** for an
instant walk-through (no AI quota used), or upload your own syllabus PDF.

Built for SLAY HACKS 2026. Every date in the plan comes from your syllabus, from you, or from your
start date — never guessed — and quizzes made from your notes quote the line each question came
from, checked word for word.

> The live site is on free hosting: the first visit after a quiet spell may show "Waking up the
> server" for up to a minute, and each visitor gets 3 live uploads and 10 quizzes a day. The demo
> always works. See [Deploy your own](#deploy-your-own) to run it with your own key.

| Upload or try the demo | Check what the AI found |
| --- | --- |
| ![Landing page with the syllabus drop box and three cards: Read, Plan, Practise](docs/screenshots/landing.png) | ![Outline with possible inconsistencies quoted word for word from the syllabus](docs/screenshots/outline.png) |
| **A day-by-day study plan** | **Quizzes from your own notes** |
| ![Study plan with calendar dates and colour-coded study, preview and review items](docs/screenshots/plan.png) | ![Quiz question with the quoted line from the course notes](docs/screenshots/quiz.png) |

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
   and it falls within the course's own fully printed dates (give or take a month). Anything else is removed and shown as
   an _"AI guessed X, but…"_ suggestion — the app never invents a date.
4. **Audit** — a second Gemini call looks for places where the syllabus disagrees with itself
   (e.g. one midterm in the requirements, two in the schedule). A contradiction must cite two
   different passages that both mention the item, and a caveat (a heads-up such as "quizzes may be
   given without notice") must cite one; the server drops any finding whose quotes it cannot find
   verbatim.
   The quotes are checked, the AI's reading of them is not, so the UI labels these as _possible_
   inconsistencies.
5. **Review** — you edit the outline before anything is planned: dates, topics, subtopics,
   coverage, grading and class-session dates. Undated assessments are listed separately and are
   not scheduled until you give them a date. Session dates are verified from each row's heading,
   and each topic/assessment is linked to the session row ("Day 4") it is listed under.
6. **Plan** — a fixed set of rules in the browser (no AI, so it re-plans instantly as you edit)
   turns the outline into a day-by-day plan that follows the class:
   - study each topic on the first chosen study day, on or after the day it is taught, that still
     has room (at most 2 new topics a day, or 1), from today or a chosen date. A topic that would
     land on or after the last dated quiz or exam (usually the final) goes to _Needs your input_
     rather than being squeezed in; one pushed onto or past an earlier quiz or exam stays in the
     plan, marked with a warning;
   - review 1 day before each quiz and 2 days before each midterm/final (finals are cumulative);
   - preview the first topics in the week before class 1;
   - anything without a usable date goes to a _Needs your input_ list instead of being guessed.

   Every date in the plan says where it came from: **found in syllabus**, **set by you**, or
   **calculated from your start date** — for syllabi that number their sessions ("Day 1 … Day 10")
   without calendar dates, you enter the first class date and the class days (read from the
   class time, e.g. "Mon-Fri"), and can move any session for a holiday. A date whose year isn't
   pinned down — not printed next to it, and not fixed by the syllabus's own full dates — is held
   back until you confirm it, even if a term like "Fall 2026" appears elsewhere.

7. **Quiz** — add your course notes once (PDFs, for the whole course). On any topic, _Quiz me_
   makes a 3–5 question practice quiz (multiple choice and short answer, answers hidden until
   you answer):
   - the browser picks the note pages for that topic by plain word matching (no AI; contents and
     index pages are skipped), so each quiz is **one** AI call on a few pages;
   - Gemini writes the questions from those pages, and each must quote the line it is based on;
     the server drops any question whose quote is not really in the pages sent, and the quiz
     shows _"From your notes, p. 113: …"_ under each answer;
   - if your notes don't cover a topic (or you added none), the quiz is clearly labelled as
     written from the topic name, not your course materials;
   - the same call writes a one-line study task for the topic, shown in the plan as an
     _AI suggestion_. Quizzes and answers are saved in your browser; nothing is generated until
     you click.

The built-in **"Try the demo syllabus"** button shows a saved, reviewed extraction of
`demo/syllabus.pdf` (a real course syllabus with the instructor's details redacted), with an
openly licensed textbook as its notes and a pre-made quiz for every topic, so it is instant and
uses no AI quota. Uploading your own PDF runs the AI live.

**Demo notes:** `demo/notes/kuttler-first-course-in-linear-algebra-2023.pdf` is Ken Kuttler,
_A First Course in Linear Algebra_ (Lyryx Learning, 2023-B-D), licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) — see `demo/notes/ATTRIBUTION.md`.
It covers the demo course's topics but is not that course's textbook.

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

The free tier allows only a small number of requests per day per model. Each upload normally uses
two (extraction and the audit); each quiz normally uses one. Retries and the fallback model can add
more: each model gets up to two attempts, within the request's time limit.
If the default model is overloaded or out of quota, the server falls back to
`GEMINI_FALLBACK_MODEL` (default `gemini-3.1-flash-lite`); you can also set `GEMINI_MODEL`.

## Scripts

| Command                                       | What it does                                                         |
| --------------------------------------------- | -------------------------------------------------------------------- |
| `npm run dev`                                 | API + web app with hot reload                                        |
| `npm start`                                   | API only, as deployed (`node server/index.js`)                       |
| `npm test`                                    | Unit tests for dates, quotes, the planner, page picking and quiz checks (no API key) |
| `npm run check:pdf`                           | Print the raw text and quality score of `demo/syllabus.pdf`          |
| `npm run check:extract`                       | Live extraction of the demo (2 AI calls); fails if a known fact is wrong |
| `npm run check:extract -- --from <file.json>` | Same checks on a saved result, no AI calls                           |
| `npm run demo:save`                           | Regenerate `demo/extraction.json` (2 AI calls) — review before committing |
| `npm run demo:notes`                          | Re-extract the demo notes PDF into `demo/notes.json` (no AI)         |
| `npm run demo:quizzes`                        | Make the missing demo quizzes in `demo/quizzes.json` (1 AI call each; resumable) |
| `npm run check:quiz`                          | Live quiz check: one notes-based, one topic-name quiz (2 AI calls)   |
| `npm run lint` / `npm run format`             | ESLint / Prettier                                                    |

## Deploy your own

The live site is two free **Render** services from one Blueprint: the web page (a static site)
and the API (a Node web service that holds the Gemini key). Both deploy from this repo.

1. **Render:** New → Blueprint → pick this repo. Render reads `render.yaml` and creates
   `syllaplan-api` and `syllaplan-web`. It asks for `GEMINI_API_KEY` (your key) and
   `ALLOWED_ORIGIN` (put a placeholder for now).
2. If your API's address isn't `https://syllaplan-api.onrender.com`, set `VITE_API_URL` on
   `syllaplan-web` to it and redeploy the web page (the address is built into the page).
3. Set `ALLOWED_ORIGIN` on `syllaplan-api` to the web page's address (no trailing slash), e.g.
   `https://syllaplan-web.onrender.com`. The API then refuses requests from web pages on any other
   site (any request whose `Origin` header isn't listed). This is not authentication: requests
   that send no `Origin`, such as `curl`, are still accepted, and the per-visitor limits below apply
   to them too. To allow more than one site (say, while moving hosts), separate them with commas.

The web page can instead be built on **Netlify** (`netlify.toml`, with `VITE_API_URL` set in its
dashboard); add its address to `ALLOWED_ORIGIN`.

Check it: open `<render address>/api/health`. It should show `"keyConfigured":true`,
`"limits":{"uploads":3,"quizzes":10}` and `"forwardedFor":3`. `forwardedFor` counts the proxies
in front of the API; it must equal `TRUST_PROXY` (3 in `render.yaml`), or visitors are counted
wrongly against the limits. If it differs, set `TRUST_PROXY` in Render to the number shown.

**Demo-site limits.** With `ALLOWED_ORIGIN` set, the API allows each visitor (by IP address)
**3 syllabus uploads and 10 quizzes a day**, so one visitor can't use up the shared free quota.
The counts are kept in memory, so they also reset whenever the free server restarts.
When Gemini's daily quota runs out, the site says so and when it resets (midnight US Pacific); the
built-in demo keeps working because it uses no AI. Running locally, there are no limits.

**Free hosting sleeps.** Render's free service sleeps after about 15 minutes idle and takes up to a
minute to wake. The page shows a "Waking up the server" notice meanwhile; the demo works
straight away.

## How this was built

A solo project, built with AI coding assistants: **Claude Code** helped plan and write the code,
and **OpenAI Codex** reviewed it after each milestone. I decided what to build, reviewed each
change, and tested the app myself, including on the live site. The written specs and plans from
that process are in [`docs/superpowers/`](docs/superpowers/), and some test names refer to the
review rounds that prompted them.

The app itself uses Google Gemini at run time, as described in [How it works](#how-it-works).

## Privacy

No accounts, no database. The PDF is held in memory only for the request, its text is sent to the
Google Gemini API for extraction, and the result lives in your browser's `localStorage`. Course
notes are read on the server and sent straight back; their text is kept in your browser's
IndexedDB, and only the few pages a quiz needs are sent to Gemini. Server logs record only error
codes and counts, never syllabus or notes content or keys.
