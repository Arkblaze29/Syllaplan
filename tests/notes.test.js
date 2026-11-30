import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readPdf } from '../server/lib/pdf.js';
import { acceptNotesText, readNotes } from '../server/lib/notes.js';

const syllabus = await readFile(new URL('../demo/syllabus.pdf', import.meta.url));

test('readNotes keeps good PDFs and names the bad ones', async () => {
  const { pageCount } = await readPdf(syllabus);
  const out = await readNotes([
    { buffer: syllabus, originalname: 'syllabus.pdf' },
    { buffer: Buffer.from('not a pdf'), originalname: 'bad.pdf' },
  ]);
  assert.deepEqual(out.files, [{ name: 'syllabus.pdf', pageCount }]);
  assert.equal(out.pages.length, pageCount);
  out.pages.forEach((p, i) => {
    assert.equal(p.file, 'syllabus.pdf');
    assert.equal(p.page, i + 1);
    assert.equal(typeof p.text, 'string');
  });
  assert.equal(out.rejected.length, 1);
  assert.equal(out.rejected[0].name, 'bad.pdf');
  assert.match(out.rejected[0].error, /not a PDF/);
  assert.doesNotMatch(out.rejected[0].error, /syllabus/i);
});

test('notes text too poor to quote is rejected', async () => {
  const junk = Array.from({ length: 400 }, () => '�\u0003').join(' ');
  const bad = acceptNotesText(junk, 4);
  assert.equal(bad.ok, false);
  assert.match(bad.error, /can't be read reliably/);
  const { text, pageCount } = await readPdf(syllabus);
  assert.deepEqual(acceptNotesText(text, pageCount), { ok: true });
});
