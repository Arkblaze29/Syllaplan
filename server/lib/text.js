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

/** Is `quote` (modulo whitespace/punctuation variants) present in the normalized source? */
export function quoteInSource(quote, normSource) {
  const q = normalize(quote).replace(/^["'.…]+|["'.…]+$/g, '');
  if (q.length < 4) return false;
  if (normSource.includes(q)) return true;
  // Tolerate an ellipsis the model used to skip text: every fragment must appear, in order.
  const parts = q.split(/\s*(?:\.\.\.|…)\s*/).filter((p) => p.length >= 4);
  if (parts.length < 2) return false;
  let from = 0;
  for (const p of parts) {
    const at = normSource.indexOf(p, from);
    if (at < 0) return false;
    from = at + p.length;
  }
  return true;
}
