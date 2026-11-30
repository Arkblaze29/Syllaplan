import { createApp } from './app.js';
import { createGuard } from './lib/guard.js';

const port = Number(process.env.PORT) || 3001;
// ALLOWED_ORIGIN is set only when deployed (the Netlify address): that turns on the demo-site
// limits and trusts Render's proxy for visitor addresses. DEMO_*_PER_DAY exist for testing.
const origin = process.env.ALLOWED_ORIGIN;
const perDay = (name, fallback) => Number(process.env[name]) || fallback;
const app = origin
  ? createApp({
      guard: createGuard({
        uploadsPerDay: perDay('DEMO_UPLOADS_PER_DAY', 3),
        quizzesPerDay: perDay('DEMO_QUIZZES_PER_DAY', 10),
      }),
      allowedOrigins: [origin],
      // Proxy hops in front of the app (Render: 1). Check /api/health's forwardedFor after deploy.
      trustProxy: perDay('TRUST_PROXY', 1),
    })
  : createApp();
if (origin) console.log('[server] demo limits on');
app.listen(port, () => {
  console.log(`Syllaplan API on http://localhost:${port}`);
  if (!process.env.GEMINI_API_KEY) {
    console.warn('⚠ GEMINI_API_KEY is not set — extraction will fail. Copy .env.example to .env.');
  }
});
