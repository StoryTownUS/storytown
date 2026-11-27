/* OR-DOORS (owner rule 2026-11-06): a picked model is never swapped. Flux 3, MiniMax H3,
   Hailuo 3 Max and Grok Imagine Video 1.5 go: fal key → the SAME model on OpenRouter → loud error.
   What OpenRouter can't do for that model (resolution, length, end frame, several keyframes)
   fails loudly with the model's name. No real network: Bridge route() is mocked. */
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
vi.mock('@/lib/ai/prepare-frames', () => ({
    prepareFramesForBridge: async (a: { image?: string; endFrameImage?: string }) => ({ firstFrame: a.image, lastFrame: a.endFrameImage }),
}));
vi.mock('@/lib/ai/host-frame', () => ({ cleanupHostedFrames: vi.fn(), hostVideo: vi.fn(), hostFrame: vi.fn() }));

import { routeVideo, resolveVideoDoor, VIDEO_SAME_MODEL_DOORS } from '@/lib/ai/video-router';
import { openrouterVideoManifest, OPENROUTER_VIDEO_SPECS } from '@/lib/studio-bridge/manifests/openrouter-video';
import { videoCostUsd } from '@/lib/studio-bridge/video-pricing';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

type Body = Record<string, unknown>;
const OR = { OPENROUTER_API_KEY: 'or' };
const wire = (req: Record<string, unknown>) =>
    (openrouterVideoManifest.requestTransformer(req as unknown as GenerationRequest) as { body: Body }).body;
const orReq = (model: string, extra: Record<string, unknown> = {}) =>
    ({ type: 'video', capability: 'image-to-video', prompt: 'a cat', duration: 5, resolution: '720p', firstFrame: 'https://x/a.png', providerOptions: { model }, ...extra });
const pick = (preferredProvider: string, extra: Record<string, unknown> = {}) =>
    ({ capability: 'image-to-video' as const, prompt: 'a cat', duration: 5, image: 'https://x/a.png', preferredProvider, ...extra });

beforeEach(() => { routeCalls.length = 0; });

describe('only an OpenRouter key → the SAME model on OpenRouter', () => {
    it.each([
        ['fal-flux3', 'black-forest-labs/flux-3-video', '720p'],
        ['fal-minimax-h3', 'minimax/hailuo-3', '1440p'],
        ['fal-minimax-h3-max', 'minimax/hailuo-3-max', '720p'],
        ['fal-grok-video', 'x-ai/grok-imagine-video-1.5', '720p'],
    ])('%s → openrouter-video %s', async (id, orModel, resolution) => {
        await routeVideo(pick(id, { resolution }), OR);
        expect(routeCalls).toHaveLength(1);
        expect(routeCalls[0].opts?.preferredProvider).toBe('openrouter-video');
        const po = routeCalls[0].req.providerOptions as Body;
        expect(po.model).toBe(orModel);
        // the wire body and the reported model are that exact model
        const body = wire(routeCalls[0].req);
        expect(body.model).toBe(orModel);
        const res = openrouterVideoManifest.responseTransformer({ unsigned_urls: ['data:video/mp4;base64,AA'] }, routeCalls[0].req as unknown as GenerationRequest);
        expect(res.metadata?.model).toBe(orModel);
    });
    it('Grok never goes to the -lite model', () => {
        const all = Object.values(VIDEO_SAME_MODEL_DOORS).flat().map(d => d.model);
        expect(all).not.toContain('x-ai/grok-imagine-video-1.5-lite');
        expect(OPENROUTER_VIDEO_SPECS['x-ai/grok-imagine-video-1.5-lite']).toBeUndefined();
    });
    it('FLUX 3 Max (a different model) gets no OpenRouter door', () => {
        expect(VIDEO_SAME_MODEL_DOORS['fal-flux-3-max']).toBeUndefined();
    });
});

describe('a fal key still wins', () => {
    it.each(['fal-flux3', 'fal-minimax-h3', 'fal-minimax-h3-max', 'fal-grok-video'])('%s + fal + OpenRouter keys → fal', async (id) => {
        await routeVideo(pick(id), { FAL_KEY: 'f', ...OR });
        expect(routeCalls[0].opts?.preferredProvider).toBe(id);
        expect((routeCalls[0].req.providerOptions as Body | undefined)?.model).toBeUndefined();
    });
    it('Flux 3 several-keyframes + fal key → fal', () => {
        expect(resolveVideoDoor('fal-flux3', { FAL_KEY: 'f', ...OR }, undefined, 'keyframed-multi')).toEqual({ provider: 'fal-flux3' });
    });
});

describe('what OpenRouter cannot do fails loudly — never a swap, never a resize', () => {
    it('Flux 3 several-keyframes with only OpenRouter → loud error, nothing dispatched', async () => {
        await expect(routeVideo({
            capability: 'keyframed-multi', prompt: 'p', duration: 8, preferredProvider: 'fal-flux3',
            keyframes: [{ image_url: 'https://x/1.png', frame_index: 0 }, { image_url: 'https://x/2.png', frame_index: 48 }],
        } as unknown as Parameters<typeof routeVideo>[0], OR))
            .rejects.toThrow(/FLUX 3 Video \(several-keyframes shots\) needs a fal\.ai key\. OpenRouter sells FLUX 3 Video, but not for several-keyframes shots.*won't swap/);
        expect(routeCalls).toHaveLength(0);
    });
    it('the OpenRouter manifest itself refuses keyframes for Flux 3', () => {
        expect(() => wire(orReq('black-forest-labs/flux-3-video', { capability: 'keyframed-multi', keyframes: [{ image_url: 'a', frame_index: 0 }] })))
            .toThrow(/FLUX 3 Video on OpenRouter can't do several-keyframes/);
    });
    it('Grok + end frame on OpenRouter → loud error (door and manifest)', () => {
        expect(() => resolveVideoDoor('fal-grok-video', OR, undefined, 'keyframed-start-end'))
            .toThrow(/Grok Imagine Video 1\.5 can't do start \+ end frame shots/);
        expect(() => wire(orReq('x-ai/grok-imagine-video-1.5', { capability: 'keyframed-start-end', lastFrame: 'https://x/b.png' })))
            .toThrow(/Grok Imagine Video 1\.5 on OpenRouter only takes a first frame/);
    });
    it('Hailuo 3 on OpenRouter is 2K only — 1080p fails naming the model and 2K', async () => {
        await routeVideo(pick('fal-minimax-h3', { resolution: '1080p' }), OR);
        expect(() => wire(routeCalls[0].req)).toThrow(/MiniMax H3 on OpenRouter doesn't make the size you picked — it only makes 2560×1440/);
    });
    it('Hailuo 3 Max: 1080p not on OpenRouter; 720p → 768p on the wire', () => {
        expect(() => wire(orReq('minimax/hailuo-3-max', { resolution: '1080p' }))).toThrow(/MiniMax H3 Max on OpenRouter doesn't make the size you picked — it only makes 832×480, OpenRouter's "768p" setting \(exact size shown after the first take\)/);
        expect(wire(orReq('minimax/hailuo-3-max')).resolution).toBe('768p');
        expect(wire(orReq('minimax/hailuo-3-max'))).not.toHaveProperty('generate_audio');   // no audio model
    });
    it('durations outside OpenRouter\'s list fail loudly', () => {
        expect(() => wire(orReq('minimax/hailuo-3', { resolution: '1440p', duration: 20 }))).toThrow(/5–15 second clips — 20s/);
        expect(() => wire(orReq('black-forest-labs/flux-3-video', { duration: 4 }))).toThrow(/FLUX 3 Video on OpenRouter makes 5–20 second/);
        expect(() => wire(orReq('x-ai/grok-imagine-video-1.5', { duration: 16 }))).toThrow(/1–15 second/);
    });
    it('Flux 3 2K/4K map to OpenRouter strings; first+last frame allowed', () => {
        expect(wire(orReq('black-forest-labs/flux-3-video', { resolution: '1440p' })).resolution).toBe('2K');
        const b = wire(orReq('black-forest-labs/flux-3-video', { resolution: '4k', capability: 'keyframed-start-end', lastFrame: 'https://x/b.png' }));
        expect(b.resolution).toBe('4K');
        expect((b.frame_images as unknown[]).length).toBe(2);
    });
    it('messages name REAL measured pixel sizes, never 2K/4K labels (owner rule 2026-11-06)', () => {
        expect(() => wire(orReq('minimax/hailuo-3', { resolution: '1080p' }))).toThrow(/only makes 2560×1440/);
        expect(() => wire(orReq('minimax/hailuo-3', { resolution: '1080p' }))).not.toThrow(/2K/);
    });
    it('Hailuo 3 with no OpenRouter key and no fal key → loud key error naming it', () => {
        expect(() => resolveVideoDoor('fal-minimax-h3', {})).toThrow(/MiniMax H3 needs a fal\.ai or OpenRouter key/);
    });
});

describe('cost = that model\'s own OpenRouter price', () => {
    const est = (model: string, extra: Record<string, unknown> = {}) =>
        openrouterVideoManifest.costEstimator(orReq(model, extra) as unknown as GenerationRequest);
    it('rates in VIDEO_PRICING', () => {
        expect(videoCostUsd('black-forest-labs/flux-3-video', 10, '720p')).toBe(1.7);
        expect(videoCostUsd('black-forest-labs/flux-3-video', 10, '1080p')).toBe(1.7);
        expect(videoCostUsd('black-forest-labs/flux-3-video', 10, '1440p')).toBe(2.8);
        expect(videoCostUsd('black-forest-labs/flux-3-video', 10, '4k')).toBe(4.1);
        expect(videoCostUsd('minimax/hailuo-3', 10, '1440p')).toBe(1.3);
        expect(videoCostUsd('minimax/hailuo-3-max', 10, '720p')).toBe(0.8);
        expect(videoCostUsd('minimax/hailuo-3-max', 10, '480p')).toBe(0.5);
        expect(videoCostUsd('x-ai/grok-imagine-video-1.5', 10, '480p')).toBe(0.8);
        expect(videoCostUsd('x-ai/grok-imagine-video-1.5', 10, '720p')).toBe(1.4);
        expect(videoCostUsd('x-ai/grok-imagine-video-1.5', 10, '1080p')).toBe(2.5);
    });
    it('manifest estimate is exact, not the old flat 10–50¢ range', () => {
        expect(est('black-forest-labs/flux-3-video', { duration: 5 })).toMatchObject({ min: 0.85, max: 0.85 });
        expect(est('minimax/hailuo-3-max', { duration: 6 })).toMatchObject({ min: 0.48, max: 0.48 });
        // Grok: 5s × 14¢ + 1¢ for the first-frame image
        expect(est('x-ai/grok-imagine-video-1.5', { duration: 5 })).toMatchObject({ min: 0.71, max: 0.71 });
        expect(est('x-ai/grok-imagine-video-1.5', { duration: 5, firstFrame: undefined, capability: 'text-to-video' })).toMatchObject({ min: 0.7 });
    });
    it('response cost: usage.cost wins; else the model\'s own price', () => {
        const req = orReq('minimax/hailuo-3', { resolution: '1440p', duration: 10 }) as unknown as GenerationRequest;
        expect(openrouterVideoManifest.responseTransformer({ unsigned_urls: ['u'], usage: { cost: 1.23 } }, req).cost).toBe(1.23);
        expect(openrouterVideoManifest.responseTransformer({ unsigned_urls: ['u'] }, req).cost).toBe(1.3);
    });
});

describe('MiniMax H3 on fal: honest size + price (owner rule 2026-11-06)', () => {
    it('a 1080p pick fails loudly instead of quietly making 2560×1440', async () => {
        const { FAL_MINIMAX_H3_MANIFEST } = await import('@/lib/studio-bridge/manifests/fal-minimax-h3');
        expect(() => FAL_MINIMAX_H3_MANIFEST.requestTransformer({ capability: 'text-to-video', prompt: 'p', resolution: '1080p' } as never))
            .toThrow(/doesn't make the size you picked. It makes 1344×768/);
    });
    it("priced at fal's own rate: $0.06/s (1344×768), $0.13/s 2K setting", async () => {
        const { videoCostUsd } = await import('@/lib/studio-bridge/video-pricing');
        expect(videoCostUsd('minimax-h3', 5, '720p')).toBe(0.3);
        expect(videoCostUsd('minimax-h3', 5, '1440p')).toBe(0.65);
    });
});
