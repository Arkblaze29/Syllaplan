import { PDFParse } from 'pdf-parse';

const PDF_MAGIC = '%PDF-';

export class PdfError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Reject anything that is not actually a PDF, regardless of its file name. */
export function assertPdf(buffer) {
  if (!buffer || buffer.length === 0) throw new PdfError('The file is empty.');
  const head = buffer.subarray(0, 1024).toString('latin1');
  if (!head.includes(PDF_MAGIC)) {
    throw new PdfError('That file is not a PDF. Please upload a syllabus in PDF format.');
  }
}

/** Extract plain text, page by page. */
export async function readPdf(buffer) {
  assertPdf(buffer);
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    const pages = result.pages.map((p) => p.text);
    return { pageCount: result.total, pages, text: pages.join('\n\n') };
  } catch (err) {
    if (/password/i.test(err?.message ?? '')) {
      throw new PdfError('This PDF is password-protected. Please upload an unlocked copy.');
    }
    throw new PdfError('Could not read this PDF. It may be damaged.');
  } finally {
    await parser.destroy();
  }
}

/**
 * Heuristic check of how usable the extracted text is, before any LLM call.
 * Scanned PDFs yield almost no text; broken font encodings yield replacement
 * characters, control codes, or long runs of symbols instead of words.
 * Returns { level: 'good' | 'fair' | 'poor', score, issues[], stats }.
 */
export function assessTextQuality(text, pageCount) {
  const chars = [...text];
  const nonSpace = chars.filter((c) => !/\s/.test(c));
  const total = nonSpace.length;
  const issues = [];

  if (total < 200 * Math.max(1, pageCount) * 0.25) {
    issues.push(
      'Very little text was found. The PDF may be a scanned image, which this app cannot read.',
    );
  }

  const count = (re) => nonSpace.filter((c) => re.test(c)).length;
  const replacement = count(/[�]/);
  // eslint-disable-next-line no-control-regex
  const control = count(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/);
  const privateUse = count(/[-]/);
  const letters = count(/\p{L}/u);
  const digits = count(/\p{N}/u);

  const junkRatio = total ? (replacement + control + privateUse) / total : 1;
  const wordyRatio = total ? (letters + digits) / total : 0;

  // Share of whitespace-separated tokens that look like real words.
  const tokens = text.split(/\s+/).filter(Boolean);
  const wordLike = tokens.filter((t) => /^[\p{L}\p{N}][\p{L}\p{N}'’.,:;()\-/&%#]*$/u.test(t));
  const wordTokenRatio = tokens.length ? wordLike.length / tokens.length : 0;

  // Words glued together (missing spaces) — e.g. "LinearAlgebraandits".
  const longTokens = tokens.filter((t) => t.length > 25 && /^\p{L}+$/u.test(t)).length;
  const gluedRatio = tokens.length ? longTokens / tokens.length : 0;

  if (junkRatio > 0.01) {
    issues.push(
      `${Math.round(junkRatio * 100)}% of characters are unreadable symbols (broken font encoding).`,
    );
  }
  if (wordTokenRatio < 0.75) {
    issues.push(
      `Only ${Math.round(wordTokenRatio * 100)}% of the text looks like normal words; parts are garbled.`,
    );
  }
  if (gluedRatio > 0.02) {
    issues.push('Many words are run together without spaces (common in table layouts).');
  }

  let score = 100;
  score -= Math.min(50, junkRatio * 1000);
  score -= Math.max(0, (0.9 - wordTokenRatio) * 150);
  score -= Math.min(20, gluedRatio * 500);
  if (wordyRatio < 0.6) score -= 20;
  if (issues[0]?.startsWith('Very little')) score -= 60;
  score = Math.max(0, Math.round(score));

  const level = score >= 80 ? 'good' : score >= 50 ? 'fair' : 'poor';
  return {
    level,
    score,
    issues,
    stats: {
      characters: total,
      tokens: tokens.length,
      wordTokenRatio: +wordTokenRatio.toFixed(3),
      junkRatio: +junkRatio.toFixed(4),
      gluedRatio: +gluedRatio.toFixed(4),
    },
  };
}
