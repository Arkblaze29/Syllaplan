// Text matching used to check AI output against the PDF's own text.

export function normalize(s) {
  return (s ?? '')
    .normalize('NFKC')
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
  const q = normalize(quote).replace(/^["']+|["']+$/g, '');
  if (q.length < 8 || /\.\.\.|…/.test(q)) return false;
  return normSource.includes(q) || normSource.includes(q.replace(/\.$/, ''));
}
