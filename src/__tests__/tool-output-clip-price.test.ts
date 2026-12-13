/* t_052a585f — a tool card's price must be for THIS wired clip's real size/length, never the
   fixed EXAMPLE_SECONDS-at-1280-wide fallback. `outputPrice(engine, job, settings, facts?)`:
   facts given → the manifest's costEstimator with THOSE facts merged into providerOptions and
   `facts.durationSec` as the duration; no facts → the existing example-size estimate, now said
   so in `priceWords` ("(example size)"). ONE price fn: the facts-driven number must equal the
   manifest's own costEstimator called with the same providerOptions directly. */
import { describe, it, expect } from 'vitest';
import { outputPrice, priceWords } from '@/components/vpb/tool-output';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { estimateCost } from '@/lib/studio-bridge/cost';
import type { ClipSourceFacts } from '@/components/vpb/ltx/finishing-card-run';

const FLASHVSR = { manifestId: 'fal-flashvsr-plus', modelId: 'flashvsr-plus' };

describe('outputPrice with the clip\'s real facts (t_052a585f)', () => {
    const facts: ClipSourceFacts = { sourceWidth: 3840, sourceHeight: 2160, sourceFps: 24, durationSec: 8 };

    it('priced clip > the no-facts example price (FlashVSR 2x on a real 4K 8 s clip)', () => {
        const noFacts = outputPrice(FLASHVSR, 'upscale-video', {});
        const withFacts = outputPrice(FLASHVSR, 'upscale-video', {}, facts);
        expect(noFacts).not.toBeNull();
        expect(withFacts).not.toBeNull();
        expect(withFacts!.usd).toBeGreaterThan(noFacts!.usd);
    });

    it('is the SAME price the manifest\'s own costEstimator gives for the same providerOptions + duration 8 (one price fn)', () => {
        const withFacts = outputPrice(FLASHVSR, 'upscale-video', { upscaleFactor: 2 }, facts);
        expect(withFacts).not.toBeNull();

        const manifest = getProviderById(FLASHVSR.manifestId)!;
        const direct = estimateCost(manifest, {
            type: 'video', capability: 'video-to-video', prompt: '', duration: 8,
            providerOptions: { upscaleFactor: 2, ...facts },
        } as never);
        expect(withFacts!.usd).toBe(direct.min);
    });

    it('priceWords says "for this 8 s clip (3840×2160)" with real facts', () => {
        const withFacts = outputPrice(FLASHVSR, 'upscale-video', {}, facts);
        expect(priceWords(withFacts)).toBe(`$${withFacts!.usd < 0.01 ? withFacts!.usd.toFixed(4) : withFacts!.usd.toFixed(2)} for this 8 s clip (3840×2160)`);
        expect(priceWords(withFacts)).toMatch(/for this 8 s clip \(3840×2160\)$/);
    });

    it('no facts → "for 8 s (example size)" — never invent a size', () => {
        const noFacts = outputPrice(FLASHVSR, 'upscale-video', {});
        expect(priceWords(noFacts)).toMatch(/for 8 s \(example size\)$/);
    });

    it('empty facts object ({}) behaves like no facts at all — never "sized" on nothing', () => {
        const empty = outputPrice(FLASHVSR, 'upscale-video', {}, {});
        expect(empty!.sized).toBe(false);
        expect(priceWords(empty)).toMatch(/\(example size\)$/);
    });
});
