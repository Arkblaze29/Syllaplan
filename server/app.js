import express from 'express';
import multer from 'multer';
import { PdfError } from './lib/pdf.js';
import { readNotes } from './lib/notes.js';
import { QuizRequestError, makeQuiz } from './lib/quiz.js';
import { analyse } from './lib/analyse.js';
import { LlmError, MODEL } from './lib/gemini.js';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_NOTES_FILES = 5;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES } });

export function createApp() {
  const app = express();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, model: MODEL, keyConfigured: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/extract', upload.single('file'), async (req, res, next) => {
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
  app.post('/api/quiz', express.json({ limit: '200kb' }), async (req, res, next) => {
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
    if (err instanceof PdfError || err instanceof LlmError || err instanceof QuizRequestError) {
      return res.status(err.status).json({ error: err.message });
    }
    // Name only: messages can quote request or syllabus content.
    console.error('[server] unexpected error:', err?.name ?? 'unknown');
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
