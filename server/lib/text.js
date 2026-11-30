// Text matching used to check AI output against the PDF's own text.

/**
 * `{ compat: false }` keeps maths apart: NFKC turns "2³" into "23" and "x₁" into "x1", which
 * would let a quote that changes a formula pass. Only PDF ligatures (ﬁ → fi) are folded then.
 */
export function normalize(s, { compat = true } = {}) {
  const base = compat
    ? (s ?? '').normalize('NFKC')
    : (s ?? '').normalize('NFC').replace(/[\uFB00-\uFB06]/g, (c) => c.normalize('NFKC'));
  return base
    .toLowerCase()
    .replace(/[‐-―−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Is `quote` one contiguous passage of the normalized source? Only whitespace,
 * case, dash and quote-mark variants are tolerated, plus stray wrapping
 * quote marks or a trailing period. No ellipsis stitching: "A … B" fails.
 */
export function quoteInSource(quote, normSource) {
  return quoteSpans(quote, normSource).length > 0;
}

/** Every place the quote occurs in the normalized source: [{ start, end }] (same rules). */
export function quoteSpans(quote, normSource, opts) {
  const q = normalize(quote, opts).replace(/^["']+|["']+$/g, '');
  if (q.length < 8 || /\.\.\.|…/.test(q)) return [];
  for (const needle of [q, q.replace(/\.$/, '')]) {
    const spans = [];
    for (let i = normSource.indexOf(needle); i >= 0; i = normSource.indexOf(needle, i + 1)) {
      spans.push({ start: i, end: i + needle.length });
    }
    if (spans.length) return spans;
  }
  return [];
}
