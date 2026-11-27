/* BRIDGE-S5b — owner's must-have models added as Studio Bridge manifests (2026-11-06).
   Kling 4.0 + Kling 4.0 Flash (fal), Gemini Omni Flash (Google key + OpenRouter door),
   Luma Ray 3.2 video generation (Luma key), GPT-Image-2.5/2.6 Flare + Sunburst (OpenAI key).
   Proves: registered with ONLY the documented abilities + the sourced price; the picked model
   id reaches the request body; Omni 1.2's OpenRouter door; Kling 4 vs Kling 4 Flash never swapped.
   No real network: the Bridge route() is mocked to capture what would be dispatched. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const routeCalls: Array<{ req: Record<string, unknown>; opts?: { preferredProvider?: string } }> = [];
vi.mock('@/lib/studio-bridge/routing', async () => {
    const actual = await vi.importActual<typeof import('@/lib/studio-bridge/routing')>('@/lib/studio-bridge/routing');
    return {
        ...actual,
        route: vi.fn(async (req: Record<string, unknown>, _bag: unknown, opts?: { preferredProvider?: string }) => {
            routeCalls.push({ req, opts });
            return { provider: opts?.preferredProvider ?? 'auto', capability: req.capability, outputUrl: 'https://cdn.example/v.mp4', cost: 0, metadata: {} };
        }),
    };
});
vi.mock('@/lib/ai/prepare-frames', () => ({ prepareFramesForBridge: async () => ({ firstFrame: undefined, lastFrame: undefined }) }));
vi.mock('@/lib/ai/host-frame', () => ({ cleanupHostedFrames: vi.fn(), hostVideo: vi.fn(), hostFrame: vi.fn() }));

import { routeVideo, VIDEO_SAME_MODEL_DOORS } from '@/lib/ai/video-router';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { videoCostUsd } from '@/lib/studio-bridge/video-pricing';
import { openrouterVideoManifest } from '@/lib/studio-bridge/manifests/openrouter-video';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

type Body = Record<string, unknown>;
const build = (id: string, req: Record<string, unknown>) => {
    const m = getProviderById(id);
    if (!m) throw new Error(`manifest ${id} not registered`);
    return m.requestTransformer(req as unknown as GenerationRequest) as { url: string; body: Body };
};
const t2v = (preferredProvider?: string, extra: Record<string, unknown> = {}) =>
    ({ capability: 'text-to-video' as const, prompt: 'a cat', duration: 5, preferredProvider, ...extra });

beforeEach(() => { routeCalls.length = 0; });

describe('Kling 4.0 and Kling 4.0 Flash (fal) — two models, never swapped', () => {
    it('registered with only the documented abilities', () => {
        const k4 = getProviderById('fal-kling-v4')!;
        const flash = getProviderById('fal-kling-v4-flash')!;
        expect(k4.name).toBe('Kling 4.0');
        expect(flash.name).toBe('Kling 4.0 Flash');
        expect([...k4.capabilities].sort()).toEqual(['image-to-video', 'keyframed-start-end', 'text-to-video']);
        // fal llms.txt: "Flash does not take an end frame." → no keyframed-start-end.
        expect([...flash.capabilities].sort()).toEqual(['image-to-video', 'text-to-video']);
        expect(k4.wireVerified).toBe(true); // proven by a real fal run 2026-11-06
        expect(flash.wireVerified).toBe(true); // proven by a real fal run 2026-11-06
        expect(k4.models[0].id).toBe('kling-v4');
        expect(flash.models[0].id).toBe('kling-v4-flash');
    });
    it('prices from fal: Kling 4 $0.157/s 720p, $0.235/s 1080p; Flash $0.094/s', () => {
        expect(videoCostUsd('kling-v4', 5, '720p')).toBe(0.785);
        expect(videoCostUsd('kling-v4', 5, '1080p')).toBe(1.175);
        expect(videoCostUsd('kling-v4-flash', 5, '720p')).toBe(0.47);
    });
    it('each manifest calls ITS OWN endpoint', () => {
        const a = build('fal-kling-v4', { capability: 'text-to-video', prompt: 'p', duration: 5, resolution: '720p' });
        expect(a.url).toBe('https://queue.fal.run/kling/v4/text-to-video');
        expect(a.body).toMatchObject({ duration: 5, resolution: '720p', aspect_ratio: '16:9', prompt: 'p' });
        const b = build('fal-kling-v4-flash', { capability: 'text-to-video', prompt: 'p', duration: 5 });
        expect(b.url).toBe('https://queue.fal.run/kling/v4/flash/text-to-video');
        expect(b.body.resolution).toBe('720p');
        const c = build('fal-kling-v4', { capability: 'image-to-video', prompt: 'p', firstFrame: 'https://x/a.png', lastFrame: 'https://x/b.png' });
        expect(c.url).toBe('https://queue.fal.run/kling/v4/image-to-video');
        expect(c.body).toMatchObject({ start_image_url: 'https://x/a.png', end_image_url: 'https://x/b.png' });
        expect(c.body.aspect_ratio).toBeUndefined();
        const d = build('fal-kling-v4-flash', { capability: 'image-to-video', firstFrame: 'https://x/a.png' });
        expect(d.url).toBe('https://queue.fal.run/kling/v4/flash/image-to-video');
    });
    it('Flash refuses an end frame and 1080p loudly (never silently drops them)', () => {
        expect(() => build('fal-kling-v4-flash', { capability: 'image-to-video', firstFrame: 'a', lastFrame: 'b' })).toThrow(/does not take an end frame/);
        expect(() => build('fal-kling-v4-flash', { capability: 'text-to-video', prompt: 'p', resolution: '1080p' })).toThrow(/720p only/);
    });
    it('picking one never routes to the other', async () => {
        await routeVideo(t2v('fal-kling-v4', { modelId: 'kling-v4' }), { FAL_KEY: 'f' });
        await routeVideo(t2v('fal-kling-v4-flash', { modelId: 'kling-v4-flash' }), { FAL_KEY: 'f' });
        expect(routeCalls.map(c => c.opts?.preferredProvider)).toEqual(['fal-kling-v4', 'fal-kling-v4-flash']);
        for (const [k, doors] of Object.entries(VIDEO_SAME_MODEL_DOORS)) {
            for (const d of doors) {
                if (k.startsWith('fal-kling-v4-flash')) expect(d.provider).not.toBe('fal-kling-v4');
                else if (k.startsWith('fal-kling-v4')) expect(d.provider).not.toBe('fal-kling-v4-flash');
            }
        }
    });
});

describe('Gemini Omni Flash — the ONLY Omni (owner: 1.1 retires 2026-12-03)', () => {
    it('google-omni lists only 1.2, priced from Google ($0.07/s 720p)', () => {
        const ids = getProviderById('google-omni')!.models.map(m => m.id);
        expect(ids).toEqual(['gemini-omni-1.2-flash']);
        expect(videoCostUsd('gemini-omni-1.2-flash', 10)).toBe(0.7);
    });
    it('every request runs 1.2 — a saved 1.1 pick from an old project too', () => {
        const base = { capability: 'text-to-video', prompt: 'p' };
        expect(build('google-omni', { ...base, providerOptions: { model: 'gemini-omni-1.2-flash' } }).body._model).toBe('gemini-omni-1.2-flash');
        expect(build('google-omni', { ...base, providerOptions: { model: 'gemini-omni-1.1-flash' } }).body._model).toBe('gemini-omni-1.2-flash');
        expect(build('google-omni', base).body._model).toBe('gemini-omni-1.2-flash');
    });
    it('1.2 pick + Google key → google-omni running 1.2', async () => {
        await routeVideo(t2v('google-omni', { modelId: 'gemini-omni-1.2-flash' }), { GOOGLE_AI_API_KEY: 'g', OPENROUTER_API_KEY: 'o' });
        expect(routeCalls[0].opts?.preferredProvider).toBe('google-omni');
        expect((routeCalls[0].req.providerOptions as Body).model).toBe('gemini-omni-1.2-flash');
    });
    it('1.2 pick + only OpenRouter → the SAME model on OpenRouter (google/gemini-omni-1.2-flash)', async () => {
        await routeVideo(t2v('google-omni', { modelId: 'gemini-omni-1.2-flash' }), { OPENROUTER_API_KEY: 'o' });
        expect(routeCalls[0].opts?.preferredProvider).toBe('openrouter-video');
        const po = routeCalls[0].req.providerOptions as Body;
        expect(po.model).toBe('google/gemini-omni-1.2-flash');
        const wire = openrouterVideoManifest.requestTransformer({ ...routeCalls[0].req } as unknown as GenerationRequest) as { body: Body };
        expect(wire.body.model).toBe('google/gemini-omni-1.2-flash');
    });
    it('an old 1.1 pick + only OpenRouter runs 1.2 (1.1 is retired)', async () => {
        await routeVideo(t2v('google-omni', { modelId: 'gemini-omni-1.1-flash' }), { OPENROUTER_API_KEY: 'o' });
        expect((routeCalls[0].req.providerOptions as Body).model).toBe('google/gemini-omni-1.2-flash');
    });
    it('1.2 pick with no door → loud error naming Gemini Omni Flash', async () => {
        await expect(routeVideo(t2v('google-omni', { modelId: 'gemini-omni-1.2-flash' }), { FAL_KEY: 'f' }))
            .rejects.toThrow(/Gemini Omni Flash needs a Google or OpenRouter key.*won't swap/);
        expect(routeCalls).toHaveLength(0);
    });
});

describe('Luma Ray 3.2 video generation (Luma key)', () => {
    it('registered as its own manifest with t2v, i2v, start+end frame', () => {
        const m = getProviderById('luma-ray-video')!;
        expect([...m.capabilities].sort()).toEqual(['image-to-video', 'keyframed-start-end', 'text-to-video']);
        expect(m.auth.envVar).toBe('LUMA_API_KEY');
        expect(m.wireVerified).toBe(true); // proven by a real Luma run 2026-11-06
        // the performance-transfer stub is untouched
        expect(getProviderById('luma-ray')!.capabilities).toEqual(['performance-transfer']);
    });
    it('builds the Luma Agents request (model ray-3.2, type video)', () => {
        const t = build('luma-ray-video', { capability: 'text-to-video', prompt: 'p', duration: 5, resolution: '720p', aspectRatio: '16:9' });
        expect(t.url).toBe('https://agents.lumalabs.ai/v1/generations');
        expect(t.body).toEqual({ model: 'ray-3.2', type: 'video', prompt: 'p', aspect_ratio: '16:9', video: { resolution: '720p', duration: '5s' } });
        const i = build('luma-ray-video', { capability: 'keyframed-start-end', prompt: 'p', duration: 10, firstFrame: 'https://x/a.png', lastFrame: 'data:image/png;base64,QUJD' });
        expect(i.body.video).toEqual({ resolution: '720p', duration: '10s', start_frame: { url: 'https://x/a.png' }, end_frame: { data: 'QUJD', media_type: 'image/png' } });
    });
    it('cost = Luma credit table (720p 5s = 100 credits, 1080p 10s = 1200 credits)', () => {
        const m = getProviderById('luma-ray-video')!;
        expect(m.costEstimator({ capability: 'text-to-video', prompt: 'p', duration: 5, resolution: '720p' } as unknown as GenerationRequest).min).toBe(0.3);
        expect(m.costEstimator({ capability: 'text-to-video', prompt: 'p', duration: 10, resolution: '1080p' } as unknown as GenerationRequest).min).toBe(3.6);
    });
});

describe('GPT-Image-2.5 / 2.6 — Flare and Sunburst (OpenAI key)', () => {
    const ids = ['gpt-image-2.5-flare', 'gpt-image-2.5-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'];
    it('all four listed (gpt-image-2 left: deprecated, RETIRED-MODELS-SWAP) with plain names, 2.6 Sunburst first (the default)', () => {
        const models = getProviderById('openai')!.models;
        expect(models.map(m => m.id)).toEqual(['gpt-image-2.6-sunburst', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst', 'gpt-image-2.6-flare']);
        expect(models.find(m => m.id === 'gpt-image-2.6-flare')!.name).toBe('GPT-Image-2.6 Flare (faster)');
        expect(models.find(m => m.id === 'gpt-image-2.5-sunburst')!.name).toBe('GPT-Image-2.5 Sunburst (finer detail)');
    });
    it.each(ids)('%s reaches the request body and costs the same as gpt-image-2', (id) => {
        const m = getProviderById('openai')!;
        const req = { capability: 'text-to-image', prompt: 'p', aspectRatio: '1:1', providerOptions: { model: id, quality: 'low' } } as unknown as GenerationRequest;
        const wire = m.requestTransformer(req) as { url: string; body: Body };
        expect(wire.url).toBe('https://api.openai.com/v1/images/generations');
        expect(wire.body.model).toBe(id);
        expect(m.costEstimator(req).min).toBe(0.006);
    });
});
