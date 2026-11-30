import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The demo's notes (demo/notes.json, ~0.9 MB of textbook text) load as their own chunk,
  // only when the demo is opened — large on purpose.
  build: { chunkSizeWarningLimit: 1000 },
  server: {
    proxy: { '/api': 'http://localhost:3001' },
  },
});
