// Usage: npm run check:pdf -- [path/to/file.pdf]
// Prints the raw extracted text and the quality assessment, no LLM call.
import { readFile } from 'node:fs/promises';
import { readPdf, assessTextQuality } from '../server/lib/pdf.js';

const file = process.argv[2] ?? 'demo/syllabus.pdf';
const { pageCount, pages, text } = await readPdf(await readFile(file));

pages.forEach((p, i) => {
  console.log(`\n===== PAGE ${i + 1} / ${pageCount} =====\n${p}`);
});
console.log('\n===== QUALITY =====');
console.log(JSON.stringify(assessTextQuality(text, pageCount), null, 2));
