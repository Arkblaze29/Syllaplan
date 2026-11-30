import express from 'express';
import multer from 'multer';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { readPdf, assessTextQuality, PdfError } from './lib/pdf.js';
import { extractOutline } from './lib/extract.js';
import { LlmError, MODEL } from './lib/gemini.js';

const MAX_BYTES = 10 * 1024 * 1024;
const DEMO_PDF = fileURLToPath(new URL('../demo/syllabus.pdf', import.meta.url));
const DEMO_NAME = 'Linear Algebra — UIC2303-11 (Yonsei WAY 2026).pdf';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES } });

async function analyse(buffer, fileName) {
  const { pageCount, text } = await readPdf(buffer);
  const quality = assessTextQuality(text, pageCount);
  const file = { name: fileName, pageCount, characters: text.length };
  if (quality.level === 'poor') {
    // Don't spend an LLM call on text we already know is unusable.
    return { file, quality, outline: null };
  }
  const outline = await extractOutline(text);
  const { model, ...rest } = outline;
  return { file, quality, outline: rest, model };
}

export function createApp() {
  const app = express();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, model: MODEL, keyConfigured: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/extract', upload.single('file'), async (req, res, next) => {
    try {
      if (!req.file) throw new PdfError('No file received. Choose a PDF to upload.');
      res.json(await analyse(req.file.buffer, req.file.originalname));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/extract/demo', async (_req, res, next) => {
    try {
      res.json(await analyse(await readFile(DEMO_PDF), DEMO_NAME));
    } catch (err) {
      next(err);
    }
  });

  // Express identifies error handlers by their 4-argument signature.
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'That PDF is larger than 10 MB.' });
    }
    if (err instanceof PdfError || err instanceof LlmError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
