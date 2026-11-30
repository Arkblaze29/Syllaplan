import express from 'express';
import multer from 'multer';
import { PdfError } from './lib/pdf.js';
import { analyse } from './lib/analyse.js';
import { LlmError, MODEL } from './lib/gemini.js';

const MAX_BYTES = 10 * 1024 * 1024;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES } });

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

  // Express identifies error handlers by their 4-argument signature.
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'That PDF is larger than 10 MB.' });
    }
    if (err instanceof PdfError || err instanceof LlmError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('[server] unexpected error:', err?.name, err?.message);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
