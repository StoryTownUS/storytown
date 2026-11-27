/* ═══════════════════════════════════════════════════════════════
   Security regression — Gemini API key must travel via the
   `x-goog-api-key` header, never the `?key=` URL query param.

   t_c1b4d0eb (2026-11-02): a `?key=<key>` in the request URL leaks the
   user's key into any logged/echoed URL (error messages, access logs,
   browser history on a proxy, etc). Google's generateContent/models
   endpoints accept the key via the `x-goog-api-key` header instead —
   every call site below was moved onto it. This test grep-asserts the
   fix holds for the files bridgedev owns (studio-bridge + *-router.ts).
   Scope note: src/app/api/*.ts, src/lib/providers/nano-banana.ts,
   src/lib/llm/llmClient.ts and src/lib/embed.ts are OUT of this lane —
   tracked separately, not covered here.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..');

// Only the files this lane (bridgedev: studio-bridge/ + src/lib/ai/*-router.ts) owns.
const FILES_IN_LANE = [
    'src/lib/ai/image-router.ts',
    'src/lib/studio-bridge/manifests/nano-banana.ts',
    'src/lib/studio-bridge/manifests/google-llm.ts',
    'src/lib/studio-bridge/manifests/google-interactions.ts',
    'src/lib/studio-bridge/manifests/google-omni.ts',
];

describe('Gemini key never travels in a URL (bridgedev lane)', () => {
    for (const relPath of FILES_IN_LANE) {
        it(`${relPath} has no "?key=" or "&key=" query-param auth`, () => {
            const src = readFileSync(join(ROOT, relPath), 'utf8');
            expect(src).not.toMatch(/[?&]key=\$\{/);
            expect(src).not.toMatch(/[?&]key=\$\{?apiKey/);
        });
    }

    it('image-router.ts Gemini calls carry x-goog-api-key on every generateContent fetch', () => {
        const src = readFileSync(join(ROOT, 'src/lib/ai/image-router.ts'), 'utf8');
        const geminiUrlCount = (src.match(/generativelanguage\.googleapis\.com\/v1beta\/models\/\$\{modelId\}:generateContent`/g) || []).length;
        const headerCount = (src.match(/'x-goog-api-key':\s*apiKey/g) || []).length;
        expect(geminiUrlCount).toBeGreaterThan(0);
        expect(headerCount).toBe(geminiUrlCount);
    });

    it('nano-banana + google-llm manifests inject auth via x-goog-api-key header', () => {
        for (const relPath of [
            'src/lib/studio-bridge/manifests/nano-banana.ts',
            'src/lib/studio-bridge/manifests/google-llm.ts',
        ]) {
            const src = readFileSync(join(ROOT, relPath), 'utf8');
            expect(src).toMatch(/injectAuth:\s*\(url,\s*headers,\s*key\)\s*=>\s*\(\{[\s\S]{0,400}'x-goog-api-key':\s*key/);
        }
    });
});
