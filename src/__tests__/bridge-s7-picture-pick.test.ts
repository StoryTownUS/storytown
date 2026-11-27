/* Step 7 (Axon, 2026-11-06): a picked picture engine registered in the Studio Bridge is KEPT by
   /api/generate-image. It used to be cleared to "best available" unless it was in a hand list of 7,
   so picking Nano Banana 2.1 ran regular Nano Banana (caught by a real run). */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { getProviderById } from '@/lib/studio-bridge/registry';

const src = readFileSync('src/app/api/generate-image/route.ts', 'utf8');

describe('generate-image keeps the picked engine', () => {
    it('looks the pick up in the Bridge registry instead of clearing it', () => {
        expect(src).toMatch(/getProviderById\(original\)/);
        expect(src).toMatch(/won't swap in a different model/);
    });
    it.each(['google-nano-banana-21', 'openai'])('%s is a registered, proven picture engine', (id) => {
        const m = getProviderById(id)!;
        expect(m.capabilities).toContain('text-to-image');
        expect(m.wireVerified).toBe(true);
    });
});
