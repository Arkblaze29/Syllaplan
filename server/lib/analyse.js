import { readPdf, assessTextQuality } from './pdf.js';
import { extractOutline } from './extract.js';

/** PDF bytes → { file, quality, outline, model }. Skips the AI when the text is unusable. */
export async function analyse(buffer, fileName, { signal } = {}) {
  const { pageCount, text } = await readPdf(buffer);
  const quality = assessTextQuality(text, pageCount);
  const file = { name: fileName, pageCount, characters: text.length };
  if (quality.level === 'poor') {
    // Don't spend an LLM call on text we already know is unusable.
    return { file, quality, outline: null };
  }
  const { model, ...outline } = await extractOutline(text, { signal });
  return { file, quality, outline, model };
}
