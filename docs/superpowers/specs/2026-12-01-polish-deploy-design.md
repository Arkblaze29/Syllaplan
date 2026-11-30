# Milestone 4 — Polish and deploy

Syllaplan, SLAY HACKS 2026. Deadline Tue 8 Dec 2026, 06:00 SGT (Mon 7 Dec, 17:00 EST).
Milestones 1–3 (extraction, study plan, quizzes) are done and committed.

## Intent

Make Syllaplan ready to submit. The submission needs a public demo link, the public GitHub repo
with a README, and screenshots. Judges weigh UX & presentation at 15%, and most of them will meet
the app through that link, often on first visit and in a hurry. So this milestone is about the
first impression (how it looks, how it explains itself, never leaving the visitor wondering whether
it is broken) and about the link working all week on a free API key.

The owner's priorities, in order: visual design and speed; then guidance through the README and
screenshots. Speed was measured: the demo is instant and a live syllabus upload takes about 8 s
(2 Gemini calls in parallel), which the owner accepted. Their one speed rule: **every wait shows a
message saying what is happening**, so nobody mistakes loading for a fault.

## Goals

1. Restyle the whole app in the chosen look ("A · polished calm", §1), with one spacing scale and
   one content width. The owner found today's spacing "weird".
2. A new landing page (§2): a slim header with the title, the drop box centred as the main element,
   three short "how it works" cards below it.
3. A message for every wait (§3), including a free host waking up.
4. A free-tier guard (§4): per-visitor daily limits and a clear "today's AI limit is used up, try the
   demo" state, so judges never sit through a slow failure.
5. A public deployment (§5): the web page on a free static host, the API on Render's free tier.
6. README with the live link and screenshots (§6).
7. The "possible inconsistencies" check should normally finish for a live upload (§7).

## Non-goals

- The demo video. It is optional for the submission and on hold by the owner's decision; nothing
  here prepares it.
- The Devpost write-up text.
- New features, accounts, a database, or changing how extraction, planning or quizzes work.
- An in-app tutorial beyond the three landing cards.

## Anti-goals (a failure even if everything technically works)

- A blank or frozen screen with no explanation, at any point, including the server's cold start.
- The demo depending on the API server or spending AI quota. It must work while the server sleeps
  or the quota is gone.
- Anything that weakens the app's promises: dates never invented; quiz quotes really on the page.
- The Gemini key reaching the browser, the repo, the static host, or a log.
- Spending money: everything stays on free tiers.
- A restyle that breaks mobile (390 px), dark mode, keyboard use, or the existing behaviour checks.

## Constraints

- Free Gemini tier: roughly 20 calls a day per model, two models (default `gemini-3.5-flash-lite`,
  fallback `gemini-3.1-flash-lite`). A syllabus upload costs 2 calls, a quiz 1, the demo 0. The
  free-tier daily quota resets at midnight US Pacific time.
- Render free web service: sleeps after about 15 minutes idle; waking takes roughly 30–60 s; one
  instance, so in-memory state is shared by all visitors but lost when it sleeps or restarts.
- The API must accept uploads up to 10 MB (the demo notes PDF is 5.7 MB), which is why serverless
  hosting was ruled out.
- Existing rules stay: the key lives only in the server's environment; logs carry reason codes and
  counts only, never syllabus, notes or question text; nothing from notes is stored on the server;
  only openly licensed PDFs are committed.
- All 91 unit tests and the Edge behaviour checks keep passing (updated where markup changes).
- Stack unchanged: React + Vite, plain CSS, Node/Express. Node `^22.13 || >=24`.

## Approaches considered

**Look** (shown as mockups):
- A · Polished calm: today's look refined. **Chosen**: lowest risk, and it looked best to the owner.
- B · Bold & friendly: colourful gradient landing, countdown chips. More restyling.
- C · Dashboard: summary strip and week-as-columns calendar. Cramped on phones; plan rebuilt.

**Landing:** "minimal" (title, line, drop box) vs "explain first" (three cards). **Chosen: explain
first**, with the owner's changes: the minimal version's drop box, centred as the main element, the
cards below it, the title moved out of the way into a header bar.

**Hosting:**
- A · Split: static web page on Netlify, API on Render free. **Chosen**: the page always loads
  instantly, so it can say "waking up the server" instead of hanging, and the demo works without
  the server at all.
- B · One Render service for both: simpler, but while asleep the page itself can't load.
- C · Serverless API (Vercel/Netlify functions): rejected; their 4.5–6 MB body limits refuse the
  demo notes PDF and large syllabi.

**Quota:** A · paid key with a spending cap; **B · free tier with per-visitor limits and a clear
exhausted state (chosen by the owner)**; C · visitors paste their own key (rejected: poor UX and a
key-handling risk).

## Design

### 1. Visual system (style A)

Today's palette and warm off-white background stay. Changes:

- **Wordmark:** "Syllaplan" in a serif (Georgia stack), used only for the wordmark.
- **Spacing:** one scale (4, 8, 12, 16, 24, 32, 48 px) as CSS variables, used everywhere; section
  gaps and card padding come from it. One content width for every section (today 920 px max).
- **Plan days:** the date becomes a calendar chip (weekday small caps over the day number).
- **Item kinds:** a coloured left edge on each plan item: blue for study, violet for review, orange
  for quizzes/exams/deadlines, grey for preview. The same colour on the outline's assessment rows.
- **Quiz panel:** same structure, tidier: calmer right/wrong colours, quotes as a pull-quote.
- **Dark mode:** every new colour gets a dark variant; dark mode keeps working.
- **Mobile:** 390 px wide with no horizontal scrolling; the date chips sit above the items there.

### 2. Landing page

As in the approved mockup (`landing-a-v2.html`, kept locally with the other mockups in the
git-ignored `.superpowers/brainstorm/` folder):

- A slim header bar across the top: "Syllaplan" wordmark and the tagline "Your syllabus, turned into
  a study plan you'll actually follow." This header stays on every screen.
- The drop box centred as the page's main element, with generous padding: "Drop a syllabus PDF
  here", "or", **Choose a PDF** (primary) and **Try the demo syllabus**, and the small print about
  the demo and the 10 MB limit.
- Below it, three cards:
  1. **Read**: "AI pulls out topics, quizzes and exam dates — and every date is checked against the
     PDF, never guessed."
  2. **Plan**: "A day-by-day plan that follows the class and reviews before each quiz and exam."
  3. **Practise**: "Quizzes from your own notes, quoting the line each question comes from."
- The privacy line below the cards.
- Once a syllabus or the demo is loaded, the three cards are hidden (they explain the empty state).

### 3. A message for every wait

| Wait | Message |
|---|---|
| Server asleep (the page pings `/api/health` on load) | If no answer within 3 s, a banner: "Waking up the server — free hosting sleeps when idle, so this can take up to a minute. The demo works right away." It disappears when the server answers. Uploading or making a quiz while it is waking waits for it with the same message, rather than failing. |
| Syllabus upload (~8 s, one request) | Timed stages: "Reading your PDF…", then "Finding topics, quizzes and exam dates…", then "Checking every date against the PDF…". A Cancel button, as today. |
| Notes upload | "Reading notes…" (as today). |
| Making a quiz | "Writing your quiz…" (as today), plus "This usually takes 5–15 seconds." |
| Demo | Instant; no message needed. |

### 4. Free-tier guard

- **Per-visitor limits**, counted on the server by IP address per day (Render passes the client IP
  through its proxy, so Express must trust the proxy): 3 syllabus uploads and 10 quizzes. Over the
  limit, the request is refused at once (HTTP 429) with: "You've used today's free live uploads on
  this demo site. The demo syllabus still works, and you can run Syllaplan yourself with your own
  key (see the README)." (A quiz-limit variant names quizzes.)
- **Shared quota exhausted:** when Gemini reports the daily quota is used up on both models, the
  server remembers that until the next reset (midnight US Pacific) and refuses new AI requests at
  once with: "Today's free AI limit for this demo site is used up. It resets at <local time>. The
  demo syllabus still works."
- `/api/health` reports whether AI is available (and when it resets). The page shows the exhausted
  state up front: the upload area and "Make quiz" explain it and point to the demo, instead of
  letting the visitor upload and wait.
- Counters live in memory. Losing them when the server sleeps is acceptable: Gemini's own quota
  error still trips the exhausted state.
- Running locally (no deployment settings), the limits are off.
- **Regenerate** on a demo quiz is a live AI call: it gets the same waking-up wait, limits and
  exhausted message as **Make quiz**. Opening the demo's saved quizzes never calls the API.

### 5. Deployment

- **API on Render (free web service):** build `npm ci`, start `node server/index.js`. Settings
  (environment variables in Render's dashboard): `GEMINI_API_KEY` (pasted by the owner), and
  `ALLOWED_ORIGIN` (the Netlify site's address). Health check: `/api/health`.
- **Web page on Netlify:** build `npm run build`, publish `dist/`. Setting `VITE_API_URL` (the
  Render address). The browser calls the API at that address; with no setting it calls `/api` on
  its own origin, so local development is unchanged.
- **Cross-site permission (CORS):** the API answers only requests from `ALLOWED_ORIGIN` (and
  localhost when running locally).
- Config committed as files (`render.yaml`, `netlify.toml`) so the setup is reproducible.
- **Owner's steps** (Claude never handles the key or the accounts): make the GitHub repo public,
  sign up for Render and Netlify with GitHub, create the two sites from the repo, paste the key into
  Render. The README gets these steps.
- After deploying: check the live site end to end (demo, one live upload, one quiz, the waking
  banner after the server has slept, 390 px), and time a cold load.

### 6. README

- The live link and a one-line pitch at the top.
- Screenshots: landing, outline, study plan, a quiz with its quoted line. Taken from the deployed
  site, stored in `docs/screenshots/`.
- A "Deploy your own" section (Render + Netlify steps above) and a note on the demo site's daily
  limits.
- The rest (how it works, privacy, scripts) updated for anything this milestone changes.

### 7. The inconsistency check

The live upload measured in this conversation returned without the "possible inconsistencies"
check: the server waits only 5 s for it after the outline is ready (`AUDIT_GRACE_MS`). Measure how
long the check takes on the demo syllabus and give it enough time to finish normally, without
making the upload noticeably slower than ~8–12 s.

## Left to the builder

- Exact colours and shades within style A, and the dark-mode variants.
- Wording of messages not quoted above, in the app's plain voice.
- How the upload stages are timed, and the IP-counting details.
- How the restyle is split into steps, and which existing Edge checks need updating (they are
  Playwright scripts kept outside the repo, in the session scratchpad).

## Calls made by Claude (owner to confirm)

- Per-visitor limits of 3 uploads and 10 quizzes a day: up to 16 of the roughly 40 daily calls
  for one visitor. Lower limits leave more for other judges; higher ones let one judge explore more.
- Netlify for the web page (Cloudflare Pages would do equally well).
- The three landing cards hide once a syllabus or the demo is loaded.
- The waking-up banner appears after 3 s without an answer from the server.
