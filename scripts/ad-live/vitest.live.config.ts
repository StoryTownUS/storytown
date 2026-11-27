import { defineConfig } from 'vitest/config';
import path from 'path';

// LIVE AD harness only (real model calls) — never part of `pnpm test`.
export default defineConfig({
  test: { globals: true, environment: 'node', include: ['scripts/ad-live/**/*.test.ts'] },
  resolve: { alias: { '@': path.resolve(__dirname, '../../src') } },
});
