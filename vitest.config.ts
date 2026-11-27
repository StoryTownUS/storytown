import { defineConfig } from 'vitest/config';
import path from 'path';
import os from 'os';
import { execSync } from 'child_process';

/** Cores for this builder's test run = all cores / builders running now (counted at test start). */
function builderShare(): number {
  let n = 1;
  try { n = Math.max(1, Number(execSync('pgrep -fc "^[^ ]*claude -p"', { encoding: 'utf8' }).trim()) || 1); } catch { /* none found: this run alone */ }
  return Math.max(1, Math.ceil(os.cpus().length / n)); // round UP: never leave a core idle (3 builders = 3 each)
}

export default defineConfig({
  test: {
    globals: true,
    // Default env stays node; a test opts into jsdom with a `// @vitest-environment jsdom`
    // header (the Muybridge mount tests do, since the LTX editor needs a DOM).
    environment: 'node',
    include: ['src/__tests__/**/*.test.ts', 'src/__tests__/**/*.test.tsx'],
    // The Muybridge mount tests need a couple of browser globals jsdom doesn't give Node 22
    // (a working localStorage, ResizeObserver, rAF) before the modules under test import.
    setupFiles: ['src/__tests__/muybridge-autosave.setup.ts'],
    // The admin list is config (src/lib/admin-accounts.ts); tests use a placeholder owner, never a real address.
    // Personal mode (src/lib/personal-mode.ts) turns on when the Supabase URL/key are missing. The test world is the
    // live SaaS by default (placeholder values, no network); personal-mode tests stub these off themselves.
    env: {
      NEXT_PUBLIC_ADMIN_EMAILS: 'owner@example.com',
      NEXT_PUBLIC_SUPABASE_URL: 'https://test-project-ref.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
    },
    // Shared laptop (owner 2026-11-15): a builder job (ST_TEST_SHARE=1, boards/cc-job.sh) splits ALL cores evenly
    // between the builders running RIGHT NOW: 1 builder = every core, 2 = half each, 3 = a third each.
    // Unset (you, CI) = vitest's default.
    ...(process.env.ST_TEST_SHARE ? { maxWorkers: builderShare() } : {}),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // Same mapping as tsconfig paths: the vendored LTX editor is imported as @ltx-editor/*.
      '@ltx-editor': path.resolve(__dirname, './src/vendor/ltx-editor/frontend'),
    },
  },
});
