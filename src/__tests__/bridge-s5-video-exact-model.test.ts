/* BRIDGE-S5 round 2 — video exact-model rule (owner 2026-11-06).
   The model the user picked is the model that runs. Only the key DOOR may change
   (fal ↔ OpenRouter, same model). No door → loud error naming the model. A picked
   engine that fails → loud error, never a second model.
   Covers round-1 bugs: 1 legacy fall-through, 2 Veo→Omni alias, 3 kling/runway tier
   swaps, 4 same-model doors, 5 OpenRouter reported model, 6 "hasn't been proven" message.
   No real network: the Bridge route() is mocked to capture what would be dispatched,
   and fetch is mocked for the legacy path. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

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
import { PROVIDER_ALIASES, RETIRED_NO_DOOR, getProviderById } from '@/lib/studio-bridge/registry';
import { openrouterVideoManifest } from '@/lib/studio-bridge/manifests/openrouter-video';

const t2v = (preferredProvider?: string, extra: Record<string, unknown> = {}) =>
    ({ capability: 'text-to-video' as const, prompt: 'a cat', duration: 5, preferredProvider, ...extra });

beforeEach(() => { routeCalls.length = 0; });

describe('#2 Veo 3.1 picks run Veo 3.1 — never Gemini Omni Flash', () => {
    it('no alias points at google-omni', () => {
        expect(Object.values(PROVIDER_ALIASES)).not.toContain('google-omni');
        expect(PROVIDER_ALIASES['google-veo']).toBe('fal-veo31');
        expect(getProviderById('google-veo')?.id).toBe('fal-veo31');
    });
    it('google-veo + only a fal key → fal-veo31', async () => {
        await routeVideo(t2v('google-veo'), { FAL_KEY: 'fal' });
        expect(routeCalls[0].opts?.preferredProvider).toBe('fal-veo31');
    });
    it('google-veo + only an OpenRouter key → the SAME model on OpenRouter (google/veo-3.1)', async () => {
        await routeVideo(t2v('google-veo'), { OPENROUTER_API_KEY: 'or' });
        expect(routeCalls[0].opts?.preferredProvider).toBe('openrouter-video');
        expect((routeCalls[0].req.providerOptions as Record<string, unknown>).model).toBe('google/veo-3.1');
    });
    it('google-veo + only a Google key → loud error naming Veo 3.1 (Google shut its endpoint)', async () => {
        await expect(routeVideo(t2v('google-veo'), { GOOGLE_AI_API_KEY: 'g' }))
            .rejects.toThrow(/Veo 3\.1 needs a fal\.ai or OpenRouter key.*won't swap/);
        expect(routeCalls).toHaveLength(0);
    });
    it.each([['google-veo-fast', 'google/veo-3.1-fast'], ['google-veo-lite', 'google/veo-3.1-lite']])(
        '%s → the exact same tier on OpenRouter (%s); never Veo 3.1 Standard or Omni', async (id, orModel) => {
        expect(RETIRED_NO_DOOR[id]).toBeUndefined();
        await routeVideo(t2v(id), { OPENROUTER_API_KEY: 'o' });
        expect(routeCalls[0].opts?.preferredProvider).toBe('openrouter-video');
        expect((routeCalls[0].req.providerOptions as Record<string, unknown>).model).toBe(orModel);
    });
    it.each(['google-veo-fast', 'google-veo-lite'])('%s with only fal + Google keys → loud error naming the tier', async (id) => {
        await expect(routeVideo(t2v(id), { GOOGLE_AI_API_KEY: 'g', FAL_KEY: 'f' }))
            .rejects.toThrow(/Veo 3\.1 (Fast|Lite) needs an OpenRouter key.*won't swap/);
        expect(routeCalls).toHaveLength(0);
    });
});

describe('#3 tier is preserved for legacy kling / runway-gen4 picks', () => {
    it("'kling' (Kling v2.6 on Kling AI's key) → native kling manifest, never fal-kling (v2.6 Pro)", async () => {
        await routeVideo(t2v('kling'), { KLING_API_KEY: 'a:b', FAL_KEY: 'f' });
        expect(routeCalls[0].opts?.preferredProvider).toBe('kling');
    });
    it("'runway-gen4' → runway with model gen4_turbo (even if a non-Runway modelId rides along)", async () => {
        await routeVideo(t2v('runway-gen4', { modelId: 'seedance-2.0' }), { RUNWAY_API_KEY: 'r' });
        expect(routeCalls[0].opts?.preferredProvider).toBe('runway');
        expect((routeCalls[0].req.providerOptions as Record<string, unknown>).model).toBe('gen4_turbo');
    });
    it("'runway-gen4' keeps an explicit Runway model pick (gen4.5)", async () => {
        await routeVideo(t2v('runway-gen4', { modelId: 'gen4.5' }), { RUNWAY_API_KEY: 'r' });
        expect((routeCalls[0].req.providerOptions as Record<string, unknown>).model).toBe('gen4.5');
    });
});

describe('#4 same-model doors (fal ↔ OpenRouter)', () => {
    it.each([
        ['fal-kling-v3', 'kwaivgi/kling-v3.0-pro'],
        ['fal-seedance', 'bytedance/seedance-2.0'],
        ['fal-seedance-2.5', 'bytedance/seedance-2.5'],
        ['fal-wan3', 'alibaba/wan-3.0'],
        ['google-omni', 'google/gemini-omni-1.2-flash'],
    ])('%s with only an OpenRouter key → OpenRouter sends %s', async (pick, model) => {
        await routeVideo({ ...t2v(pick), capability: 'image-to-video' }, { OPENROUTER_API_KEY: 'or' });
        expect(routeCalls[0].opts?.preferredProvider).toBe('openrouter-video');
        expect((routeCalls[0].req.providerOptions as Record<string, unknown>).model).toBe(model);
    });
    it("the picked engine's own key wins over the door", async () => {
        await routeVideo({ ...t2v('fal-wan3'), capability: 'image-to-video' }, { FAL_KEY: 'f', OPENROUTER_API_KEY: 'or' });
        expect(routeCalls[0].opts?.preferredProvider).toBe('fal-wan3');
    });
    it('no key reaching the model → loud error naming it and both doors', async () => {
        await expect(routeVideo(t2v('fal-kling-v3'), { RUNWAY_API_KEY: 'r' }))
            .rejects.toThrow("Kling 3.0 Pro needs a fal.ai or OpenRouter key. Add one in Settings → Keys. StoryTown won't swap in a different video model.");
        expect(routeCalls).toHaveLength(0);
    });
    it('every door row is a real manifest and the OpenRouter door sends the requested model id', () => {
        for (const doors of Object.values(VIDEO_SAME_MODEL_DOORS)) {
            for (const d of doors) expect(getProviderById(d.provider), d.provider).toBeTruthy();
        }
        const built = openrouterVideoManifest.requestTransformer({
            type: 'video', capability: 'text-to-video', prompt: 'x', providerOptions: { model: 'alibaba/wan-3.0' },
        } as never) as { body: Record<string, unknown> };
        expect(built.body.model).toBe('alibaba/wan-3.0');
    });
});

describe('#5 OpenRouter reports the model actually sent', () => {
    it('metadata.model = providerOptions.model', () => {
        const res = openrouterVideoManifest.responseTransformer(
            { unsigned_urls: ['https://or.example/v.mp4'], usage: { cost: 1 } },
            { type: 'video', capability: 'text-to-video', prompt: 'x', providerOptions: { model: 'google/veo-3.1' } } as never,
        );
        expect(res.metadata?.model).toBe('google/veo-3.1');
    });
});

describe('#6 picked = runs; auto = proven first (owner 2026-11-09)', () => {
    it('kling (direct, not yet test-run) with a Kling key → a PICK runs it; auto never lands on it', async () => {
        const { resolveManifestForCapability } = await vi.importActual<typeof import('@/lib/studio-bridge/routing')>('@/lib/studio-bridge/routing');
        expect(getProviderById('kling')?.wireVerified).toBe(false);
        expect(resolveManifestForCapability('text-to-video', { KLING_API_KEY: 'k' }, 'kling').id).toBe('kling');
        expect(() => resolveManifestForCapability('text-to-video', { KLING_API_KEY: 'k' })).toThrow();
    });
    it('a proven pick without its key → names the key, not "can\'t do … here"', async () => {
        const { resolveManifestForCapability } = await vi.importActual<typeof import('@/lib/studio-bridge/routing')>('@/lib/studio-bridge/routing');
        expect(() => resolveManifestForCapability('image-to-video', { FAL_KEY: 'f', GOOGLE_AI_API_KEY: 'g' }, 'ltx-direct'))
            .toThrow(/needs a .* key\. Add one in Settings → Keys/);
    });
});

describe('#1 legacy path: a picked engine runs alone', () => {
    const realFetch = globalThis.fetch;
    const urls: string[] = [];
    beforeEach(() => {
        urls.length = 0;
        globalThis.fetch = vi.fn(async (u: unknown) => {
            urls.push(String(u));
            return new Response('boom', { status: 500 });
        }) as typeof fetch;
    });
    afterEach(() => { globalThis.fetch = realFetch; });

    it('picked extend engine fails → loud error, no second engine tried', async () => {
        const req = { capability: 'extend-video' as const, prompt: 'go on', duration: 5, extendVideoUrl: 'https://x/v.mp4', drivingVideo: 'https://x/v.mp4', preferredProvider: 'ltx-video-extend' };
        const err = await routeVideo(req, { FAL_KEY: 'f' }).catch(e => e as Error);
        expect(err).toBeInstanceOf(Error);
        expect(err.message).toMatch(/^ltx-video-extend failed:/);
        expect(err.message).not.toMatch(/All video providers failed/);
        expect(urls.every(u => !/minimax/i.test(u))).toBe(true);
    });
    it('picked legacy engine without its key → loud key message, nothing runs', async () => {
        const req = { capability: 'extend-video' as const, prompt: 'go on', duration: 5, preferredProvider: 'ltx-direct-extend' };
        await expect(routeVideo(req, { FAL_KEY: 'f' })).rejects.toThrow(/needs a LTX key.*won't swap/);
        expect(urls).toHaveLength(0);
    });
    it('a pick the legacy table cannot do → loud error (no priority fall-through)', async () => {
        const req = { capability: 'motion-control' as const, prompt: 'x', duration: 5, preferredProvider: 'not-an-engine' };
        await expect(routeVideo(req as never, { FAL_KEY: 'f' })).rejects.toThrow(/can't do motion control/);
        expect(urls).toHaveLength(0);
    });
});
