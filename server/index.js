import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3001;
createApp().listen(port, () => {
  console.log(`Syllaplan API on http://localhost:${port}`);
  if (!process.env.GEMINI_API_KEY) {
    console.warn('⚠ GEMINI_API_KEY is not set — extraction will fail. Copy .env.example to .env.');
  }
});
