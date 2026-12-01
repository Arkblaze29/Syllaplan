// Which pages of the student's notes a topic's quiz is written from. Plain word matching
// (BM25-style), no AI: one quiz stays one API call, and the quiz can name its pages.
// Pure — runs in the browser and in Node scripts.

/** Notes this short are sent whole; matching only matters for big uploads. */
export const WHOLE_NOTES_PAGES = 30;
/** The server takes at most this many characters per page (server/lib/quiz.js). */
export const MAX_EXCERPT_CHARS = 8000;
/**
 * The excerpts, as JSON in UTF-8, stay under this many bytes so the whole request fits the
 * server's 200 KB body limit (CJK text is 3 bytes a character).
 */
export const EXCERPT_BYTES = 150_000;
/**
 * A topic is covered when its picked pages together hold at least this share of the words in
 * its title, weighted by how rare each word is in the notes. (Subtopics help rank pages but
 * don't decide coverage: syllabi list applications — "computer graphics" — that notes may
 * phrase differently.) A raw score can't be the test: on the demo textbook "Vectors" (one
 * common word) scores 1.4 while "Supply and demand" (one application page) scores 5.1.
 * By title share every maths demo topic is covered (lowest: SVD's pages), "Supply and
 * demand" gets 0.46, unrelated subjects 0.
 */
export const COVER_SHARE = 0.5;
/**
 * Contents and index pages ("LU factorization, 112") match every topic. A page where at least
 * this share of lines are such entries is skipped. Demo textbook: those pages 0.77–0.97,
 * every other page ≤ 0.17.
 */
const LISTING_SHARE = 0.5;

const K1 = 1.2;
const B = 0.75;
const PHRASE_BONUS = 3;

const STOP = new Set(
  'and are for from into its not the their this that with without what which when where why how all any can each more most other some such than then them they these those through using use used via its also our your one two three part intro introduction chapter section applications application'.split(
    ' ',
  ),
);

/** Light, consistent stemming: matrices → matrix, factorization → factoriz, spans → span. */
function stem(w) {
  if (w.endsWith('ices') && w.length > 5) return `${w.slice(0, -4)}ix`;
  for (const [suffix, rep] of [
    ['izations', 'iz'],
    ['isations', 'iz'],
    ['ization', 'iz'],
    ['isation', 'iz'],
    ['ations', 'at'],
    ['ation', 'at'],
    ['ings', ''],
    ['ing', ''],
    ['ies', 'y'],
  ]) {
    if (w.endsWith(suffix) && w.length - suffix.length >= 3)
      return w.slice(0, -suffix.length) + rep;
  }
  if (w.endsWith('s') && !/(ss|us|is)$/.test(w) && w.length > 3) return w.slice(0, -1);
  return w;
}

const flat = (s) =>
  (s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‐-―−-]/g, ' ')
    .replace(/\s+/g, ' ');

/** Page words: everything of 2+ letters, stemmed. */
const words = (s) =>
  (flat(s).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 2).map(stem);

/** Query words: 3+ letters and not stop words — or a capitalised acronym like "LU", "QR". */
function queryTerms(texts) {
  const out = new Set();
  for (const t of texts) {
    for (const raw of (t ?? '').normalize('NFKC').match(/[\p{L}\p{N}]+/gu) ?? []) {
      const w = raw.toLowerCase();
      const acronym = raw.length >= 2 && raw === raw.toUpperCase() && /\p{L}/u.test(raw);
      if ((w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w)) || acronym) out.add(stem(w));
    }
  }
  return [...out];
}

/** A contents or index page: most lines are "term …… 112" entries. */
function isListing(text) {
  const lines = text.split('\n').filter((l) => l.trim());
  if (lines.length < 8) return false;
  const entries = lines.filter(
    (l) => /\p{L}{3}.*[\s.,]\d{1,4}\s*$/u.test(l) || /\.\s?\.\s?\./.test(l),
  );
  return entries.length / lines.length >= LISTING_SHARE;
}

/** Rarity-weighted share of the topic's words found anywhere in these pages. */
function coverage(top, weights) {
  const total = [...weights.values()].reduce((a, b) => a + b, 0);
  if (!total) return 0;
  // Only title words count: a subtopic hit ("vectors") says nothing about "SVD".
  const found = new Set(top.flatMap((x) => x.hits).filter((t) => weights.has(t)));
  const share = [...found].reduce((n, t) => n + weights.get(t), 0) / total;
  return Number.isFinite(share) ? share : 0;
}

const bytes = (pages) => new TextEncoder().encode(JSON.stringify(pages)).length;
const clip = (p) =>
  p.text.length > MAX_EXCERPT_CHARS ? { ...p, text: p.text.slice(0, MAX_EXCERPT_CHARS) } : p;

const byPosition = (a, b) => (a.file === b.file ? a.page - b.page : a.file < b.file ? -1 : 1);

/**
 * Every page that matches the topic, best first (`ranked: [{ p, score, hits }]`), and each topic
 * word's weight (how rare it is in the notes). Contents and index pages are skipped.
 */
export function scorePages(topic, pages) {
  const texts = [topic.title, ...(topic.subtopics ?? [])];
  const terms = queryTerms(texts);
  const phrases = texts.map((t) => flat(t).trim()).filter((t) => t.split(' ').length >= 2);
  const docs = pages.map((p) => {
    const ws = words(p.text);
    const tf = new Map();
    for (const w of ws) tf.set(w, (tf.get(w) ?? 0) + 1);
    return { p, tf, len: ws.length, flat: flat(p.text) };
  });
  const avgLen = docs.reduce((n, d) => n + d.len, 0) / docs.length || 1;
  const idf = new Map(
    terms.map((t) => {
      const df = docs.filter((d) => d.tf.has(t)).length;
      return [t, Math.log(1 + (docs.length - df + 0.5) / (df + 0.5))];
    }),
  );
  const ranked = docs
    .filter((d) => !isListing(d.p.text))
    .map((d) => {
      let score = 0;
      for (const t of terms) {
        const f = d.tf.get(t) ?? 0;
        if (f) score += (idf.get(t) * (f * (K1 + 1))) / (f + K1 * (1 - B + (B * d.len) / avgLen));
      }
      for (const ph of phrases) if (d.flat.includes(ph)) score += PHRASE_BONUS;
      return { p: d.p, score, hits: terms.filter((t) => d.tf.has(t)) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return { ranked, weights: idf };
}

/**
 * @param {{ title: string, subtopics?: string[], track?: string|null }} topic
 * @param {{ file: string, page: number, text: string }[]} pages
 * @param {{ max?: number, pasted?: string|null }} [opts]
 * @returns {{ pages: {file, page, text}[], covered: boolean }}
 */
export function pickPages(topic, pages, { max = 6, pasted = null } = {}) {
  if (pasted?.trim()) {
    return { pages: [clip({ file: 'Pasted notes', page: 1, text: pasted })], covered: true };
  }
  // A track topic ("MATLAB") is only covered by pages about that track: a MATLAB chapter
  // called "Vectors and Matrices" must not be quizzed from a maths textbook.
  const track = topic.track ? flat(topic.track).trim() : null;
  // Pages are clipped to what the server accepts before anything is matched, so coverage is
  // judged on exactly the text that will be sent.
  const pool = (track ? pages.filter((p) => flat(p.text).includes(track)) : pages).map(clip);
  if (!pool.length) return { pages: [], covered: false };

  // Coverage is checked for small notes too: one handout on vectors is not notes for SVD.
  // Whether the notes cover the topic is judged on the pages its TITLE finds; subtopics only
  // choose which pages are sent (a subtopic hit like "vectors" says nothing about "SVD").
  const byTitle = scorePages({ title: topic.title }, pool);
  const titleWeights = new Map(queryTerms([topic.title]).map((t) => [t, byTitle.weights.get(t)]));
  const titleHits = new Map(byTitle.ranked.map((x) => [x.p, x.hits]));
  /** Title coverage of exactly these pages. */
  const share = (ps) =>
    coverage(
      ps.map((p) => ({ hits: titleHits.get(p) ?? [] })),
      titleWeights,
    );
  if (share(byTitle.ranked.slice(0, max).map((x) => x.p)) < COVER_SHARE) {
    return { pages: [], covered: false };
  }
  // Small notes go whole, as long as they fit in one quiz request.
  if (pages.length <= WHOLE_NOTES_PAGES && bytes(pool) <= EXCERPT_BYTES) {
    return { pages: pool, covered: true };
  }

  // Subtopics choose the pages, best first — but the pages sent must still cover the title
  // (R003): if they don't, the best title pages go in ahead of them until they do.
  const { ranked } = topic.subtopics?.some(Boolean) ? scorePages(topic, pool) : byTitle;
  let chosen = ranked.slice(0, max).map((x) => x.p);
  const lead = [];
  for (const { p } of byTitle.ranked) {
    if (share([...lead, ...chosen]) >= COVER_SHARE) break;
    if (!chosen.includes(p)) lead.push(p);
  }
  chosen = [...lead, ...chosen].slice(0, max);
  // Drop pages until the request fits: the weakest one the title can spare, else the weakest.
  while (chosen.length > 1 && bytes(chosen) > EXCERPT_BYTES) {
    let i = chosen.length - 1;
    while (i >= 0 && share(chosen.filter((_, k) => k !== i)) < COVER_SHARE) i--;
    chosen.splice(i >= 0 ? i : chosen.length - 1, 1);
  }
  // What is sent must cover the topic; otherwise the quiz is written from the topic name.
  if (share(chosen) < COVER_SHARE) return { pages: [], covered: false };
  return { pages: chosen.sort(byPosition), covered: true };
}
