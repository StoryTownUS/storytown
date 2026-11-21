/* ═══════════════════════════════════════════════════════════════
   t_a2242a6f — Gemini Nano Banana 2.1 (gemini-nano-banana-2.1)

   No network. Pins the Interactions API request shape, the inline-base64
   response transformer, and the Standard paid per-size prices.

   Docs (retrieved 2026-10-22):
     https://ai.google.dev/gemini-api/docs/image-generation
     https://ai.google.dev/api/interactions-api
     https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-2.1
     https://ai.google.dev/gemini-api/docs/pricing
   Prices — Standard paid: $0.0336 / 1K, $0.0504 / 2K, $0.113 / 4K (no free tier).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { googleNanoBanana21Manifest } from '@/lib/studio-bridge/manifests/google-nano-banana-21';
import { PROVIDERS, getProviderById } from '@/lib/studio-bridge/registry';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const MODEL_ID = 'gemini-nano-banana-2.1';

const req = (over: Partial<GenerationRequest> = {}): GenerationRequest => ({
    type: 'image',
    capability: 'text-to-image',
    prompt: 'A boy in a yellow raincoat at a bus stop',
    aspectRatio: '16:9',
    ...over,
} as GenerationRequest);

const fakeImageResp = () => ({
    id: 'v1_abc',
    object: 'interaction',
    status: 'completed',
    model: MODEL_ID,
    steps: [
        { type: 'model_output', content: [{ type: 'image', mime_type: 'image/png', data: 'AAAA' }] },
    ],
});

describe('Nano Banana 2.1 — identity + registry', () => {
    it('is registered as its own provider with the official model id + UI name', () => {
        const p = getProviderById('google-nano-banana-21');
        expect(p).toBeDefined();
        expect(p!.organization).toBe('Google');
        expect(p!.models.map(m => m.id)).toContain(MODEL_ID);
        expect(p!.models.find(m => m.id === MODEL_ID)!.name).toBe('Nano Banana 2.1');
        expect(PROVIDERS.some(x => x.id === 'google-nano-banana-21')).toBe(true);
    });

    it('offers the SAME jobs as nano-banana, so it is selectable everywhere NB2 is', () => {
        const nb2 = getProviderById('nano-banana')!;
        expect(googleNanoBanana21Manifest.capabilities).toEqual(nb2.capabilities);
        // and is a distinct id — no AD-only copy, same function
        expect(googleNanoBanana21Manifest.id).not.toBe('nano-banana');
    });

    it('does not change the default nano-banana model (Axon decides after a live test)', () => {
        const nb2 = getProviderById('nano-banana')!;
        expect(nb2.models[0].id).toBe('gemini-3.1-flash-image');
    });
});

describe('Nano Banana 2.1 — request shape (Interactions API)', () => {
    it('POSTs to /v1beta/interactions (NOT generateContent) with model + response_format', () => {
        const sent = googleNanoBanana21Manifest.requestTransformer(req({ resolution: '2K' }));
        expect(sent.url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
        expect(sent.method).toBe('POST');
        expect(sent.body.model).toBe(MODEL_ID);
        const rf = sent.body.response_format as Record<string, unknown>;
        expect(rf.type).toBe('image');
        expect(rf.image_size).toBe('2K');       // the exact chosen size reaches the request
        expect(rf.aspect_ratio).toBe('16:9');   // the exact chosen ratio reaches the request
    });

    it('defaults to 1K (the model default) and does NOT offer/emit 0.5K', () => {
        const sent = googleNanoBanana21Manifest.requestTransformer(req());
        const rf = sent.body.response_format as Record<string, unknown>;
        expect(rf.image_size).toBe('1K');
        // 4K honored
        const s4 = googleNanoBanana21Manifest.requestTransformer(req({ resolution: '4K' }));
        expect((s4.body.response_format as Record<string, unknown>).image_size).toBe('4K');
        // a 0.5K pick is never a documented NB2.1 tier → normalize to the default, never emit 0.5K
        const s05 = googleNanoBanana21Manifest.requestTransformer(req({ resolution: '0.5K' }));
        expect((s05.body.response_format as Record<string, unknown>).image_size).toBe('1K');
    });

    it('inlines reference images as content parts before the prompt text', () => {
        const sent = googleNanoBanana21Manifest.requestTransformer(req({
            allReferenceImages: [
                { type: 'character', label: 'Boy', dataUrl: 'data:image/png;base64,REF1' },
                { type: 'location', label: 'Bus stop', dataUrl: 'data:image/jpeg;base64,REF2' },
            ],
        }));
        const input = sent.body.input as Array<Record<string, unknown>>;
        expect(Array.isArray(input)).toBe(true);
        const images = input.filter(p => p.type === 'image');
        const texts = input.filter(p => p.type === 'text');
        expect(images).toHaveLength(2);
        expect(images[0]).toMatchObject({ type: 'image', mime_type: 'image/png', data: 'REF1' });
        expect(images[1]).toMatchObject({ type: 'image', mime_type: 'image/jpeg', data: 'REF2' });
        expect(texts).toHaveLength(1);
        expect(texts[0].text).toContain('yellow raincoat');
    });

    it('sends a bare string input when there are no reference images', () => {
        const sent = googleNanoBanana21Manifest.requestTransformer(req());
        expect(typeof sent.body.input).toBe('string');
        expect(sent.body.input).toBe('A boy in a yellow raincoat at a bus stop');
    });
});

describe('Nano Banana 2.1 — response transformer (inline base64)', () => {
    it('pulls the image out of steps[].content[] as a data URI + base64', () => {
        const out = googleNanoBanana21Manifest.responseTransformer(fakeImageResp(), req({ resolution: '4K' }));
        expect(out.provider).toBe('google-nano-banana-21');
        expect(out.outputUrl).toBe('data:image/png;base64,AAAA');
        expect(out.outputBase64).toBe('AAAA');
        expect(out.cdnUrl).toBeUndefined();
        expect(out.metadata?.model).toBe(MODEL_ID);
        expect(out.metadata?.modelDisplayName).toBe('Nano Banana 2.1');
        expect(out.metadata?.imageSize).toBe('4K');
    });

    it('fails LOUD when no image came back (never a silent success)', () => {
        const refused = { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'I cannot do that.' }] }] };
        expect(() => googleNanoBanana21Manifest.responseTransformer(refused, req())).toThrow(/refused: I cannot do that/);
        expect(() => googleNanoBanana21Manifest.responseTransformer({ steps: [] }, req())).toThrow(/no image data/);
    });
});

describe('Nano Banana 2.1 — Standard paid prices', () => {
    it('charges the exact per-size price from the response (1K/2K/4K)', () => {
        const cases: Array<[string | undefined, number]> = [
            ['1K', 0.0336],
            [undefined, 0.0336],   // default is 1K
            ['2K', 0.0504],
            ['4K', 0.113],
        ];
        for (const [resolution, price] of cases) {
            const r = req(resolution ? { resolution } : {});
            const out = googleNanoBanana21Manifest.responseTransformer(fakeImageResp(), r);
            expect(out.cost).toBeCloseTo(price, 4);
        }
    });

    it('cost estimator reports the same exact price (no range, no free tier)', () => {
        const est2k = googleNanoBanana21Manifest.costEstimator(req({ resolution: '2K' }));
        expect(est2k.min).toBe(0.0504);
        expect(est2k.max).toBe(0.0504);
        const est4k = googleNanoBanana21Manifest.costEstimator(req({ resolution: '4K' }));
        expect(est4k.min).toBe(0.113);
    });

    it('advertises the 1K price on its model row (the cheapest tier)', () => {
        const m = googleNanoBanana21Manifest.models.find(x => x.id === MODEL_ID)!;
        expect(m.costPerUnit).toBe(0.0336);
    });

    it('does NOT offer 0.5K in its size/feature vocabulary', () => {
        const m = googleNanoBanana21Manifest.models.find(x => x.id === MODEL_ID)!;
        expect(googleNanoBanana21Manifest.aspectRatios).toEqual(
            expect.arrayContaining(['1:1', '16:9', '9:16', '4:3', '3:4', '1:4', '4:1', '1:8', '8:1']),
        );
        expect(JSON.stringify(m.supportedSizes)).not.toContain('0.5K');
    });
});

describe('Nano Banana 2.1 — auth is BYOK header (never process.env)', () => {
    it('injects x-goog-api-key as a header, not a query param', () => {
        const { url, headers } = googleNanoBanana21Manifest.auth.injectAuth(
            'https://generativelanguage.googleapis.com/v1beta/interactions',
            { 'Content-Type': 'application/json' },
            'AIzaTestKey',
        );
        expect(url).not.toContain('key=');
        expect(headers['x-goog-api-key']).toBe('AIzaTestKey');
    });
});
