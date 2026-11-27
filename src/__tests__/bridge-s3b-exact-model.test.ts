/* Bridge S3b (Axon, 2026-11-06) — owner rule: "we can't change it randomly". The model picked is
   the model that runs; only the key door may change (Google → fal → OpenRouter). */
import { describe, it, expect, vi } from 'vitest';

const routeMock = vi.fn(async () => ({ provider: 'x', capability: 'text-to-image', outputUrl: 'https://x/y.png' }));
vi.mock('@/lib/studio-bridge/routing', () => ({ route: routeMock }));

import { sameModelDoor, routeImage } from '@/lib/ai/image-router';
import { falModelFor, falPrice, falNanoBananaManifest } from '@/lib/studio-bridge/manifests/fal-nano-banana';
import { nanoBananaManifest } from '@/lib/studio-bridge/manifests/nano-banana';

const K = 'k'.repeat(40);

describe('exact-model door', () => {
    it('Nano Banana 2 on Google, fal key only → Nano Banana 2 on fal (never Pro)', async () => {
        expect(await sameModelDoor('nano-banana', 'gemini-3.1-flash-image', 'text-to-image', { FAL_KEY: K } as never))
            .toEqual({ provider: 'fal-nano-banana', model: 'nano-banana-2' });
    });
    it('Nano Banana Pro on Google, fal key only → Nano Banana Pro on fal', async () => {
        expect(await sameModelDoor('nano-banana', 'gemini-3-pro-image', 'text-to-image', { FAL_KEY: K } as never))
            .toEqual({ provider: 'fal-nano-banana', model: 'nano-banana-pro' });
    });
    it('Nano Banana 2, OpenRouter key only → Nano Banana 2 on OpenRouter', async () => {
        expect(await sameModelDoor('nano-banana', 'gemini-3.1-flash-image', 'text-to-image', { OPENROUTER_API_KEY: K } as never))
            .toEqual({ provider: 'openrouter-image', model: 'google/gemini-3.1-flash-image' });
    });
    it('Nano Banana Pro, OpenRouter key only → loud error (no Pro door there), never NB2', async () => {
        await expect(sameModelDoor('nano-banana', 'gemini-3-pro-image', 'text-to-image', { OPENROUTER_API_KEY: K } as never))
            .rejects.toThrow(/Nano Banana Pro needs a key that reaches it/);
    });
    it('Google key → stays on Google with the picked model', async () => {
        expect(await sameModelDoor('nano-banana', 'gemini-3-pro-image', 'text-to-image', { GOOGLE_AI_API_KEY: K } as never))
            .toEqual({ provider: 'nano-banana', model: 'gemini-3-pro-image' });
    });
});

describe('the picked model rides to the engine', () => {
    it('routeImage sends providerOptions.model (Pro on Google used to run NB2)', async () => {
        await routeImage({ capability: 'text-to-image', prompt: 'a bicycle by a wall', preferredProvider: 'nano-banana',
            config: { model: 'gemini-3-pro-image' } } as never, { GOOGLE_AI_API_KEY: K } as never);
        const [sent, , opts] = routeMock.mock.calls.at(-1) as unknown as [Record<string, unknown>, unknown, Record<string, unknown>];
        expect(sent.providerOptions).toEqual({ model: 'gemini-3-pro-image' });
        expect(opts).toEqual({ preferredProvider: 'nano-banana' });
    });
    it('Google wire URL is the picked model', () => {
        const w = nanoBananaManifest.requestTransformer({ type: 'image', capability: 'text-to-image', prompt: 'x',
            providerOptions: { model: 'gemini-3-pro-image' } } as never);
        expect(w.url).toContain('/models/gemini-3-pro-image:generateContent');
    });
    it('fal wire URL is the picked model; Pro when none', () => {
        const nb2 = falNanoBananaManifest.requestTransformer({ type: 'image', capability: 'text-to-image', prompt: 'x',
            providerOptions: { model: 'nano-banana-2' } } as never);
        expect(nb2.url).toBe('https://fal.run/fal-ai/nano-banana-2');
        expect(falModelFor({ providerOptions: {} } as never)).toBe('nano-banana-pro');
    });
    it('fal prices are per model', () => {
        expect(falPrice('nano-banana-2', '1K')).toBe(0.08);
        expect(falPrice('nano-banana-2', '2K')).toBe(0.12);
        expect(falPrice('nano-banana-pro', '2K')).toBe(0.15);
    });
});
