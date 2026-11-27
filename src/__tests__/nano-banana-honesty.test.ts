import { it, expect } from 'vitest';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { nanoBananaManifest } from '@/lib/studio-bridge/manifests/nano-banana';

// Honesty check (the owner v1.22): name + price must match the model that RAN.
// Prices: https://ai.google.dev/gemini-api/docs/pricing (Standard, checked 2026-10-22).
// GA ids only — the -preview ids were shut down 2026-06-25 (ai.google.dev/gemini-api/docs/deprecations).
const fakeResp = (modelVersion?: string) => ({
    candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }] } }],
    ...(modelVersion ? { modelVersion } : {}),
});
const req = (model: string | undefined, resolution?: string) => ({
    type: 'image', capability: 'relight', prompt: 'x', image: 'data:image/png;base64,AAAA',
    ...(resolution ? { resolution } : {}),
    ...(model ? { providerOptions: { model } } : {}),
}) as never;

it('Nano Banana 2 vs Pro: right model on the wire, right name, right price per size', async () => {
    const t = nanoBananaManifest.requestTransformer!;
    const r = nanoBananaManifest.responseTransformer!;
    // Standard/paid INTERACTIVE prices (ai.google.dev/gemini-api/docs/pricing, retrieved
    // 2026-10-22). The Batch/Flex rows ($0.0336/$0.067 for NB2; $0.067/$0.12 for Pro) are
    // NOT what a live request pays.
    const cases: Array<[string | undefined, string | undefined, string, string, number]> = [
        // model-names-1: no pick → THE one default (Nano Banana Pro, studio-bridge/default-picture-model).
        [undefined, '4K', 'gemini-3-pro-image', 'Nano Banana Pro', 0.24],
        [undefined, '2K', 'gemini-3-pro-image', 'Nano Banana Pro', 0.134],
        ['gemini-3.1-flash-image', '4K', 'gemini-3.1-flash-image', 'Nano Banana 2', 0.151],
        ['gemini-3.1-flash-image', '1K', 'gemini-3.1-flash-image', 'Nano Banana 2', 0.067],
        ['gemini-3.1-flash-image', '2K', 'gemini-3.1-flash-image', 'Nano Banana 2', 0.101],
        ['gemini-3-pro-image', '4K', 'gemini-3-pro-image', 'Nano Banana Pro', 0.24],
        ['gemini-3-pro-image', '2K', 'gemini-3-pro-image', 'Nano Banana Pro', 0.134],
    ];
    for (const [model, res, wireModel, name, price] of cases) {
        const sent = await t(req(model, res)) as { url?: string; endpoint?: string; body?: { generationConfig?: { imageConfig?: { imageSize?: string } } } };
        expect(JSON.stringify(sent)).toContain(wireModel);
        const out = await r(fakeResp(), req(model, res)) as { cost: number; metadata: Record<string, unknown> };
        expect(out.metadata.model).toBe(wireModel);
        expect(out.metadata.modelDisplayName).toBe(name);
        expect(out.cost).toBeCloseTo(price, 3);
    }
});

// t_22926c81 / Axon ruling: the Standard PAID INTERACTIVE row is the price a live
// render pays. Pin it so the Batch/Flex row ($0.0336/$0.067 NB2; $0.067/$0.12 Pro)
// can't silently come back and understate cost by ~2×.
it('pins the Standard/paid interactive prices for NB2 and Pro (per size)', () => {
    const nb2 = nanoBananaManifest.models.find(m => m.id === 'gemini-3.1-flash-image')!;
    const pro = nanoBananaManifest.models.find(m => m.id === 'gemini-3-pro-image')!;
    expect(nb2.costPerUnit).toBe(0.067);   // NB2 1K (Standard interactive)
    expect(pro.costPerUnit).toBe(0.134);   // Pro 1K/2K (Standard interactive)
});

it('every Google image model the editor can pick is a real registry model with a name', () => {
    const nb = PROVIDERS.find(p => p.id === 'nano-banana')!;
    expect(nb.models.map(m => `${m.id}=${m.name}`)).toEqual(expect.arrayContaining([
        'gemini-3.1-flash-image=Nano Banana 2',
        'gemini-3-pro-image=Nano Banana Pro',
    ]));
});
