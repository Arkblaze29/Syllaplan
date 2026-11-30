// Usage: npm run demo:save
// Runs one live extraction of demo/syllabus.pdf and writes demo/extraction.json,
// which the "Try the demo syllabus" button shows without calling the AI.
// Review the output (dates, topics, "Worth double-checking") before committing:
// remove anything wrong, but never add findings the AI did not make.
import { readFile, writeFile } from 'node:fs/promises';
import { analyse } from '../server/lib/analyse.js';

const result = await analyse(
  await readFile('demo/syllabus.pdf'),
  'Linear Algebra — UIC2303-11 (Yonsei WAY 2026).pdf',
).catch((err) => {
  console.error(`Extraction failed: ${err.message}`);
  process.exit(1);
});

const saved = { ...result, sample: true, savedAt: new Date().toISOString().slice(0, 10) };
await writeFile('demo/extraction.json', JSON.stringify(saved, null, 2) + '\n');
console.log(
  `Saved demo/extraction.json (model ${result.model}): ${result.outline.topics.length} topics, ` +
    `${result.outline.assessments.length} assessments, ${result.outline.issues.length} issues.`,
);
