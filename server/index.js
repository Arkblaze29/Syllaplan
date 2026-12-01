import { createApp, originsFromEnv } from './app.js';
import { createGuard } from './lib/guard.js';

const port = Number(process.env.PORT) || 3001;
// ALLOWED_ORIGIN is set only when deployed (the web page's address, or several separated by
// commas): that turns on the demo-site limits and trusts Render's proxy for visitor addresses.
// DEMO_*_PER_DAY exist for testing.
const origins = originsFromEnv(process.env.ALLOWED_ORIGIN);
const origin = origins.length > 0;
const envNumber = (name, fallback) => Number(process.env[name]) || fallback;
const app = origin
  ? createApp({
      guard: createGuard({
        uploadsPerDay: envNumber('DEMO_UPLOADS_PER_DAY', 3),
        quizzesPerDay: envNumber('DEMO_QUIZZES_PER_DAY', 10),
      }),
      allowedOrigins: origins,
      // Proxy hops in front of the app. Render measured 3 (render.yaml sets it): /api/health's
      // forwardedFor should equal this number; if it doesn't, visitors share or dodge limits.
      trustProxy: envNumber('TRUST_PROXY', 1),
    })
  : createApp();
if (origin) console.log('[server] demo limits on');
app.listen(port, () => {
  console.log(`Syllaplan API on http://localhost:${port}`);
  if (!process.env.GEMINI_API_KEY) {
    console.warn('⚠ GEMINI_API_KEY is not set — extraction will fail. Copy .env.example to .env.');
  }
});
