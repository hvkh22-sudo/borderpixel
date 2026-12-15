import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // The Workers runtime module does not exist in Node; tests get a minimal DurableObject base class.
    alias: { 'cloudflare:workers': fileURLToPath(new URL('./test/stubs/cloudflare-workers.ts', import.meta.url)) },
  },
  // B76: `npm run test:coverage` (what CI runs). Floors sit a little under the coverage measured on
  // 2026-12-15 (statements 88.9, branches 81.9, functions 89.4, lines 94.4), so a drop fails CI.
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text', 'text-summary'],
      thresholds: { statements: 85, branches: 78, functions: 85, lines: 90 },
    },
  },
});
