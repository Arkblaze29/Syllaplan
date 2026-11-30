// Course notes: PDFs read into pages so quizzes can quote them. Nothing is stored here —
// the pages go back to the browser, which keeps them.
import { PdfError, assessTextQuality, readPdf } from './pdf.js';

const POOR_TEXT = "The text in this PDF can't be read reliably (scanned or image-only?).";

/** The same quality gate as syllabi: quotes can only be checked against readable text. */
export function acceptNotesText(text, pageCount) {
  return assessTextQuality(text, pageCount).level === 'poor'
    ? { ok: false, error: POOR_TEXT }
    : { ok: true };
}

/** "…upload a syllabus in PDF format" makes no sense for notes. */
const notesMessage = (err) =>
  err instanceof PdfError
    ? err.message.replace(/ Please upload a syllabus in PDF format\./, '')
    : 'Could not read this PDF.';

/**
 * @param {{ buffer: Buffer, originalname: string }[]} files
 * @returns {Promise<{ files: {name, pageCount}[], pages: {file, page, text}[], rejected: {name, error}[] }>}
 */
export async function readNotes(files) {
  const out = { files: [], pages: [], rejected: [] };
  for (const f of files) {
    const name = f.originalname;
    try {
      const { pageCount, pages, text } = await readPdf(f.buffer);
      const ok = acceptNotesText(text, pageCount);
      if (!ok.ok) {
        out.rejected.push({ name, error: ok.error });
        continue;
      }
      out.files.push({ name, pageCount });
      pages.forEach((t, i) => out.pages.push({ file: name, page: i + 1, text: t }));
    } catch (err) {
      out.rejected.push({ name, error: notesMessage(err) });
    }
  }
  return out;
}
