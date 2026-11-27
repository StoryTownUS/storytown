// X-Ray tests that live in the owned app folders (src/lib/xray, src/components/xray, src/app/dev/xray).
// The app's own vitest.config.ts only runs src/__tests__/, which the X-Ray may not touch.
//   npx vitest run --config xray/vitest.config.mts
import { defineConfig } from 'vitest/config';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
export default defineConfig({
  root,
  test: {
    globals: true,
    environment: 'node',
    include: ['src/lib/xray/**/*.test.ts', 'src/components/xray/**/*.test.{ts,tsx}', 'src/app/dev/xray/**/*.test.{ts,tsx}'],
  },
  resolve: { alias: { '@': path.join(root, 'src') } },
});
