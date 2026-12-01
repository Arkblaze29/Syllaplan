import express from 'express';
import multer from 'multer';
import { PdfError } from './lib/pdf.js';
import { readNotes } from './lib/notes.js';
import { QuizRequestError, makeQuiz } from './lib/quiz.js';
import { analyse } from './lib/analyse.js';
import { LlmError, MODEL } from './lib/gemini.js';
import { QUOTA_MESSAGE } from './lib/guard.js';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_NOTES_FILES = 5;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES } });

/**
 * The web addresses allowed to call the API, from ALLOWED_ORIGIN: one, or several separated by
 * commas (the page's old and new hosts while it moves). Trailing slashes are dropped.
 */
export const originsFromEnv = (value) =>
  (value ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

/**
 * @param {{ guard?: ReturnType<import('./lib/guard.js').createGuard> | null,
 *   allowedOrigins?: string[], trustProxy?: number | boolean }} [opts]
 * Deployed: a guard (demo-site limits), the web page's origin, and trust in Render's proxy so
 * `req.ip` is the visitor's address. Locally: none of these.
 */
export function createApp({ guard = null, allowedOrigins = [], trustProxy = false } = {}) {
  const app = express();
  if (trustProxy) app.set('trust proxy', trustProxy);
  // Browsers send the origin with no trailing slash; tolerate one in the setting.
  const origins = allowedOrigins.map((o) => o.trim().replace(/\/+$/, ''));

  // The web page is served from another site (Render or Netlify): only those origins may call.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && origins.includes(origin)) {
      res.set({
        'Access-Control-Allow-Origin': origin,
        Vary: 'Origin',
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '600',
      });
      if (req.method === 'OPTIONS') return res.sendStatus(204);
    } else if (origin && origins.length) {
      // A page on another site: refuse before it can spend a visitor's daily allowance.
      // (Requests with no Origin, like curl or health checks, are not browser pages.)
      return res.status(403).json({ error: 'This site is not allowed to use this API.' });
    }
    next();
  });

  // Refused before the body is even read, so a refusal is instant and spends nothing.
  const limit = (kind) => (req, res, next) => {
    if (!guard) return next();
    const r = guard.take(req.ip, kind);
    if (r.ok) return next();
    res.status(r.status).json({ error: r.error, ...(r.resetsAt && { resetsAt: r.resetsAt }) });
  };

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      model: MODEL,
      keyConfigured: Boolean(process.env.GEMINI_API_KEY),
      ai: guard ? guard.status() : { available: true, resetsAt: null },
      limits: guard ? guard.limits : null,
      // Deployed only: how many addresses X-Forwarded-For carried (a count, never the addresses),
      // to check TRUST_PROXY matches the host's proxy chain.
      ...(guard && {
        forwardedFor: String(req.headers['x-forwarded-for'] ?? '')
          .split(',')
          .filter((x) => x.trim()).length,
      }),
    });
  });

  app.post('/api/extract', limit('upload'), upload.single('file'), async (req, res, next) => {
    // If the student cancels or closes the tab, stop retrying on their behalf.
    const ctl = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) ctl.abort();
    });
    try {
      if (!req.file) throw new PdfError('No file received. Choose a PDF to upload.');
      const result = await analyse(req.file.buffer, req.file.originalname, {
        signal: ctl.signal,
      });
      if (!ctl.signal.aborted) res.json(result);
    } catch (err) {
      if (ctl.signal.aborted) return console.warn('[server] request cancelled by client');
      next(err);
    }
  });

  // Course notes: read into pages and sent straight back — nothing is kept here.
  app.post('/api/notes', upload.array('files', MAX_NOTES_FILES), async (req, res, next) => {
    try {
      const files = (req.files ?? []).map((f) => ({
        buffer: f.buffer,
        // multer reads multipart names as latin1; browsers send UTF-8.
        originalname: Buffer.from(f.originalname, 'latin1').toString('utf8'),
      }));
      if (!files.length) throw new PdfError('No file received. Choose one or more PDFs.');
      const out = await readNotes(files);
      if (!out.files.length) {
        throw new PdfError(out.rejected.map((r) => `"${r.name}": ${r.error}`).join(' '));
      }
      console.log(`[notes] files=${out.files.length} rejected=${out.rejected.length}`);
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  // One practice quiz for one topic, from the note pages the browser picked.
  app.post('/api/quiz', limit('quiz'), express.json({ limit: '200kb' }), async (req, res, next) => {
    const ctl = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) ctl.abort();
    });
    try {
      const quiz = await makeQuiz(req.body, { signal: ctl.signal });
      if (!ctl.signal.aborted) res.json(quiz);
    } catch (err) {
      if (ctl.signal.aborted) return console.warn('[server] request cancelled by client');
      next(err);
    }
  });

  // Express identifies error handlers by their 4-argument signature.
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'That PDF is larger than 10 MB.' });
    }
    if (
      err instanceof multer.MulterError &&
      (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE')
    ) {
      return res.status(400).json({ error: `Up to ${MAX_NOTES_FILES} notes files at a time.` });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Too much note text for one quiz.' });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'The quiz request was not valid JSON.' });
    }
    if (err instanceof LlmError && err.code === 'daily-quota' && guard) {
      guard.quotaExhausted();
      return res.status(503).json({ error: QUOTA_MESSAGE, resetsAt: guard.status().resetsAt });
    }
    if (err instanceof PdfError || err instanceof LlmError || err instanceof QuizRequestError) {
      return res.status(err.status).json({ error: err.message });
    }
    // Name only: messages can quote request or syllabus content.
    console.error('[server] unexpected error:', err?.name ?? 'unknown');
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
