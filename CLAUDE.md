# Syllaplan — notes for Claude

Syllabus PDF in → checked outline → dated study plan → quizzes grounded in the student's notes.
Solo SLAY HACKS 2026 entry. See README.md for what the app does and how it checks the AI.

## Stack and layout

- React 19 + Vite 8, plain CSS (`src/styles.css`, spacing vars `--s1`…`--s7`, greys `--ink-2`/`--ink-3`).
- Node 24 / Express 5 API in `server/` (`app.js` = `createApp`, `lib/` = pdf, gemini, extract,
  dates, verify, guard). Gemini via `@google/genai`.
- No database: everything the student edits lives in the browser (localStorage + IndexedDB).
- Pure logic in `src/lib/` (plan, effective dates, sessions, serverWake); tests in `tests/`.
- Live: web as a Render static site (https://syllaplan-web.onrender.com/), API on Render free tier
  (https://syllaplan-api.onrender.com, sleeps when idle, ~20 s cold start).

## Commands

- `npm run dev` (API + web), `npm test`, `npx eslint .`, `npx prettier --check .`, `npm run build`.
- No AI calls: `npm test`, `npm run check:pdf`, `npm run check:extract -- --from demo/extraction.json`.
- These call Gemini and spend the free quota — only when the owner agrees:
  `check:extract` (without `--from`), `check:quiz`, `demo:save`, `demo:quizzes`.

## Rules

- The owner commits, pushes and writes commit messages. Suggest Conventional Commit messages;
  never stage or commit.
- Write a failing test first for behaviour changes; run tests, lint, Prettier and build before
  saying something is done.
- Review findings (Codex, judges, agents) are checked against the code before anything is fixed.
- Never read, print or log `.env` or the Gemini key; the key lives only in `.env` and Render.
- Only `demo/syllabus.pdf` (redacted) and `demo/notes/*.pdf` (CC BY 4.0) may be committed.
- Server logs carry reason codes and counts only — never syllabus, notes or quiz text.
- Free tier only. Don't send `/api/extract`, `/api/quiz` or `/api/notes` requests to the live
  site without saying so first (3 uploads / 10 quizzes per visitor per day).
- The app's core promise: dates are never guessed, quiz quotes are verbatim from the notes.
  In `demo/quizzes.json`, never edit a `quote` field. Demo JSON files use 1-space indentation
  and are Prettier-ignored — keep that so diffs stay small.
- Shell is PowerShell on Windows; explain each command before running it.
