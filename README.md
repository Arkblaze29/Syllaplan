# Syllaplan

Upload a syllabus PDF → get the course structure, a dated study plan, and practice quizzes.

Built for SLAY HACKS 2026. _Work in progress: milestone 1 (upload + extraction) is done._

## How it works

1. **Read** — `pdf-parse` pulls the text out of the PDF. A quick heuristic scores text quality
   (scanned pages, broken font encodings, garbled tables) and refuses to call the AI on text that
   is unreadable.
2. **Understand** — Gemini (`gemini-3.8-flash`, via the `@google/genai` SDK) extracts the course, sessions, ordered topics,
   assessments and grading into a strict JSON schema. For every item it must quote the syllabus.
3. **Verify** — the server checks each quote really appears in the PDF text and that each date is
   actually stated in it (including the weekday, which catches a wrong year). Any date that cannot
   be verified is removed and shown as a _suggestion_ — the app never invents a date.
4. **Review** — you edit the outline before anything is planned. Undated assessments are listed
   separately and are not scheduled until you give them a date.

## Run locally

Requires Node.js 20.12+.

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

## Scripts

| Command                 | What it does                                                    |
| ----------------------- | --------------------------------------------------------------- |
| `npm run dev`           | API + web app with hot reload                                   |
| `npm test`              | Unit tests for the date/quote verification (no API key needed)  |
| `npm run check:pdf`     | Print the raw text and quality score of `demo/syllabus.pdf`     |
| `npm run check:extract` | Run a real extraction on the demo and check the known facts     |
| `npm run lint`          | ESLint                                                          |
| `npm run format`        | Prettier                                                        |

## Privacy

No accounts, no database. The PDF is held in memory only for the request, its text is sent to the
Google Gemini API for extraction, and the result lives in your browser's `localStorage`.
