// Extract the demo notes PDF into demo/notes.json (pages), so the demo loads its notes
// without the server and without any API call. Usage: npm run demo:notes
import { readFile, writeFile } from 'node:fs/promises';
import { readNotes } from '../server/lib/notes.js';

const NAME = 'kuttler-first-course-in-linear-algebra-2023.pdf';
const buffer = await readFile(new URL(`../demo/notes/${NAME}`, import.meta.url));
const { files, pages, rejected } = await readNotes([{ buffer, originalname: NAME }]);
if (rejected.length) {
  console.error('Rejected:', rejected);
  process.exit(1);
}
await writeFile(new URL('../demo/notes.json', import.meta.url), JSON.stringify({ files, pages }));
console.log(`Saved demo/notes.json: ${files[0].pageCount} pages.`);
