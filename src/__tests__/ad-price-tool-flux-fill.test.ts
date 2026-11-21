// @vitest-environment jsdom
/* ad-price-tool — FLUX.1 Fill (Expand) price route
   t_af9cdb30 (Axon live-test 2026-11-06): the AD's price lookup said "unknown"
   for FLUX.1 Fill because ad-price-tool.ts's NAME_ROUTES had no entry for it.
   Verifies lookUpPrice now answers a real number ($0.05/MP, fal's own rate)
   instead of falling through to the "I don't have a price" branch. */
import { describe, it, expect, vi } from 'vitest';
// H-RUN-88: the price is the Expand card's own (pictureCell) — so the test holds a fal key.
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key' }), getUserApiKey: () => undefined }));
import { lookUpPrice } from '@/lib/assistant-director/ad-price-tool';

describe('lookUpPrice — FLUX.1 Fill (Expand)', () => {
    it('"FLUX.1 Fill" resolves to a real price, not unknown', async () => {
        const result = await lookUpPrice.run({ model: 'FLUX.1 Fill' });
        expect(result.ok).toBe(true);
        expect(result.data?.unknown, result.message).not.toBe(true);
        expect(typeof result.data?.costUsd).toBe('number');
        expect(result.data?.costUsd).toBeGreaterThan(0);
        expect(result.message).toContain('FLUX.1 [pro] Fill'); // the card's own engine words
    });

    it('"Expand" (the AD model-list capability name) also resolves', async () => {
        const result = await lookUpPrice.run({ model: 'Expand' });
        expect(result.ok).toBe(true);
        expect(result.data?.unknown, result.message).not.toBe(true);
        expect(typeof result.data?.costUsd).toBe('number');
        expect(result.data?.costUsd).toBeGreaterThan(0);
    });

    it('matches the manifest costEstimator rate exactly ($0.05/MP, fal official rate)', async () => {
        const result = await lookUpPrice.run({ model: 'FLUX.1 Fill' });
        // fal-flux-fill's costEstimator returns min 0.05 — this route must report that,
        // never an invented/copied number (house law: no second price table).
        // t_fba68122: no canvas size given → quoted at the 1440×1440 maximum (3 MP rounded up × $0.05), never a 1-MP under-quote.
        expect(result.data?.costUsd).toBe(0.15);
    });
});
