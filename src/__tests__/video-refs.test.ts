/* VIDEO REFS (owner 2026-11-09): the character's PICTURE (+ wardrobe) goes along on VIDEO too.
   - per supporting manifest: a stubbed route() call shows the refs land in that model's REAL field
   - an engine that can't take them: the plain line, and nothing is sent with pictures
   - wardrobe: words always; picture order = character picture, then wardrobe picture
   NO network, NO paid calls: route() and hostFrame are stubbed; fetch is stubbed for Omni. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const routeCalls: Array<{ req: Record<string, unknown>; opts?: { preferredProvider?: string } }> = [];
vi.mock('@/lib/studio-bridge/routing', async (orig) => ({
    ...(await orig<object>()),
    route: async (req: Record<string, unknown>, _keys: unknown, opts?: { preferredProvider?: string }) => {
        routeCalls.push({ req, opts });
        return { provider: opts?.preferredProvider ?? 'x', capability: req.capability, outputUrl: 'https://cdn.test/v.mp4', cost: 0, metadata: {} };
    },
}));
vi.mock('@/lib/ai/host-frame', () => ({
    hostFrame: async (f: string) => `https://host.test/${f.length}.jpg`,
    hostVideo: async () => 'https://host.test/v.mp4',
    cleanupHostedFrames: async () => {},
}));
// The GRID's wired flag for MiniMax H3 Max's Reference door, flippable per test (proven no longer gates refs).
let forceRefDoorUnwired = false;
vi.mock('@/lib/studio-bridge/grid', async (orig) => {
    const real = await orig<typeof import('@/lib/studio-bridge/grid')>();
    return {
        ...real,
        gridCellByMenuId: (id: string) => {
            const c = real.gridCellByMenuId(id);
            return c && forceRefDoorUnwired && id.startsWith('fal-minimax-h3-max-ref|') ? { ...c, wired: false } : c;
        },
    };
});

import { routeVideo } from '@/lib/ai/video-router';
import { resolveManifestForCapability } from '@/lib/studio-bridge/routing';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { videoReferencePlan } from '@/lib/studio-bridge/reference-images';
import type { GenerationRequest, VideoReferenceImage } from '@/lib/studio-bridge/types';

const PIC = 'data:image/png;base64,AAAA';
const SAL: VideoReferenceImage[] = [
    { url: 'data:image/png;base64,SALPIC', label: 'Sal', entityId: 'e-sal', role: 'picture' },
    { url: 'data:image/png;base64,SALWARDROBE', label: 'Sal — wardrobe', entityId: 'e-sal', role: 'wardrobe' },
];
const FAL = { FAL_KEY: 'fal-test' } as never;

async function sendAndBuild(preferredProvider: string, modelId: string | undefined, capability: 'image-to-video' | 'text-to-video', keyBag: never = FAL, extra: Record<string, unknown> = {}) {
    routeCalls.length = 0;
    await routeVideo({ ...extra, capability, prompt: 'Sal (old man; wearing a blue coat) walks in', preferredProvider, modelId,
        ...(capability === 'image-to-video' ? { image: PIC } : {}), referenceImages: SAL, duration: 5 }, keyBag);
    expect(routeCalls).toHaveLength(1);
    const { req, opts } = routeCalls[0];
    const m = getProviderById(opts!.preferredProvider!)!;
    const built = await m.requestTransformer(req as unknown as GenerationRequest);
    return { req, m, body: built.body as Record<string, unknown> };
}

beforeEach(() => { forceRefDoorUnwired = false; });
afterEach(() => { vi.unstubAllGlobals(); });

describe('video refs land in each model\'s REAL field (stubbed route, no network)', () => {
    // VIDEO-J2 (owner 2026-11-17): First frame and Ingredients are two tools — Kling 3.0 Pro's elements ride only next to a
    // start frame, so the app never sends them (its manifest still knows the field).
    it('Kling 3.0 Pro picture → video with refs: a plain stop, nothing sent (no references next to a first frame)', async () => {
        routeCalls.length = 0;
        await expect(routeVideo({ capability: 'image-to-video', prompt: 'Sal', image: PIC, preferredProvider: 'fal-kling-v3', modelId: 'kling-v3.0-pro', referenceImages: SAL }, FAL))
            .rejects.toThrow(/Kling 3\.0 Pro takes a first frame or references, not both — Sal goes in as words\. Nothing was sent/);
        expect(routeCalls).toHaveLength(0);
    });

    it('Kling 3.0 Pro on text → video: no elements field there → plain stop, nothing sent', async () => {
        routeCalls.length = 0;
        await expect(routeVideo({ capability: 'text-to-video', prompt: 'Sal', preferredProvider: 'fal-kling-v3', modelId: 'kling-v3.0-pro', referenceImages: SAL }, FAL))
            .rejects.toThrow(/Kling 3\.0 Pro can't take reference pictures on this kind of shot — Sal goes in as words/);
        expect(routeCalls).toHaveLength(0);
    });

    it('Gemini Omni Flash (google-omni): Ingredients = image parts in `input` with NO start frame, roles in plain words', async () => {
        const { body, m } = await sendAndBuild('google-omni', 'gemini-omni-1.2-flash', 'text-to-video', { GOOGLE_AI_API_KEY: 'g-test' } as never);
        expect(body._refs).toHaveLength(2);
        expect(body.input).toMatch(/picture 1 is Sal; picture 2 is the wardrobe Sal wears/);
        // submit: [start frame, Sal, Sal's wardrobe, text] — fetch stubbed, nothing leaves the test
        const posted: Array<{ input: Array<{ type: string }> }> = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
            if (init?.body) { posted.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: 'job1' }), { status: 200 }); }
            return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
        }));
        await m.asyncLifecycle!.submit({ ...body }, 'g-test');
        expect(posted[0].input.map(p => p.type)).toEqual(['image', 'image', 'text']);
        expect(JSON.stringify(posted[0])).not.toContain('_refs');
    });

    // AD-FIX I1 (owner 2026-11-17, KR5-1): a first frame + references ride together only on the engine's OWN
    // image-to-video endpoint — MiniMax H3 Max's Reference door (reference-to-video) is never used next to a first frame.
    it('MiniMax H3 Max picture → video with refs: a plain stop, nothing sent (wired or not)', async () => {
        for (const unwired of [false, true]) {
            forceRefDoorUnwired = unwired;
            routeCalls.length = 0;
            await expect(routeVideo({ capability: 'image-to-video', prompt: 'Sal', image: PIC, preferredProvider: 'fal-minimax-h3-max', modelId: 'minimax-h3-max', referenceImages: SAL }, FAL))
                .rejects.toThrow(/MiniMax H3 Max takes a first frame or references, not both — Sal goes in as words/);
            expect(routeCalls).toHaveLength(0);
        }
        expect(videoReferencePlan('fal-minimax-h3-max', 'minimax-h3-max', 'image-to-video', ['Sal'], 2).takes).toBe(false);
    });

    it('Higgsfield Cinema Studio 4.0: image_urls (≤30, shared with the start frame), named in the words', async () => {
        const m = getProviderById('higgsfield')!;
        const req = { type: 'video', capability: 'image-to-video', prompt: 'Sal walks', duration: 5, firstFrame: 'https://f.test/start.jpg',
            providerOptions: { model: 'higgsfield/cinema-studio/4.0' }, referenceImages: SAL.map((r, i) => ({ ...r, url: `https://r.test/${i}.jpg` })) };
        const body = (await m.requestTransformer(req as unknown as GenerationRequest)).body as Record<string, unknown>;
        expect(body.image_urls).toEqual(['https://f.test/start.jpg', 'https://r.test/0.jpg', 'https://r.test/1.jpg']);
        expect(body.prompt).toMatch(/Image 2 is Sal\. Image 3 is Sal — wardrobe\./);
        expect(videoReferencePlan('higgsfield', 'higgsfield/cinema-studio/4.0', 'image-to-video', ['Sal'], 2)).toMatchObject({ takes: true, max: 29, field: 'image_urls' });
    });

    // Owner 2026-11-09: every engine whose maker takes reference pictures, wired with the maker's real field.
    const T2V: Array<[string, string, string, (b: Record<string, unknown>) => void]> = [
        ['fal-grok-video', 'grok-imagine-1.5', 'xai/grok-imagine-video/v1.5/reference-to-video', b => {
            expect(b.reference_image_urls).toHaveLength(2); expect(b.prompt).toMatch(/<IMAGE_0> is Sal\. <IMAGE_1> is Sal — wardrobe\./); }],
        ['fal-wan3', 'wan-3.0', 'alibaba/wan-3.0/reference-to-video', b => {
            expect(b.reference_image_urls).toHaveLength(2); expect(b.prompt).toMatch(/Image 1 is Sal\. Image 2 is Sal — wardrobe\./); }],
        ['fal-minimax-h3', 'minimax-h3', 'minimax/h3/reference-to-video', b => {
            expect(b.reference_image_urls).toHaveLength(2); expect(b.prompt).toMatch(/Image 1 is Sal\./); }],
        ['fal-happyhorse', 'happy-horse-1.1', 'alibaba/happy-horse/v1.1/reference-to-video', b => {
            expect(b.image_urls).toHaveLength(2); expect(b.prompt).toMatch(/character1 is Sal\. character2 is Sal — wardrobe\./); }],
        ['fal-veo31', 'veo-3.1', 'fal-ai/veo3.1/reference-to-video', b => {
            expect(b.image_urls).toHaveLength(2); expect(b.prompt).toMatch(/Reference image 1 is Sal\./); }],
        ['fal-kling-v4', 'kling-v4', 'kling/v4/reference-to-video', b => {
            expect(b.image_urls).toHaveLength(2); expect(b.prompt).toMatch(/Sal is @Image1\. Sal — wardrobe is @Image2\./); }],
    ];
    for (const [provider, model, endpoint, check] of T2V) {
        it(`${provider}: words → video shot sends the pictures to ${endpoint}`, async () => {
            expect(videoReferencePlan(provider, model, 'text-to-video', ['Sal'], 2).takes).toBe(true);
            const { body } = await sendAndBuild(provider, model, 'text-to-video', FAL, provider === 'fal-minimax-h3' ? { resolution: '720p' } : {});
            expect(body._endpoint ?? endpoint).toBe(endpoint);
            check(body);
        });
    }

    it('Veo 3.1 on fal: the submit endpoint follows the body (reference-to-video)', async () => {
        const { body, m } = await sendAndBuild('fal-veo31', 'veo-3.1', 'text-to-video');
        const built = await m.requestTransformer({ type: 'video', capability: 'text-to-video', prompt: 'x', referenceImages: SAL } as never);
        expect(built.url).toBe('https://queue.fal.run/fal-ai/veo3.1/reference-to-video');
        expect(body.image_urls).toBeTruthy();
    });

    it('Kling 4.0 picture → video with refs: a plain stop (AD-FIX I1 — reference-to-video did not open on the start frame)', async () => {
        routeCalls.length = 0;
        await expect(routeVideo({ capability: 'image-to-video', prompt: 'Sal', image: PIC, preferredProvider: 'fal-kling-v4', modelId: 'kling-v4', referenceImages: SAL }, FAL))
            .rejects.toThrow(/Kling 4\.0 takes a first frame or references, not both — Sal goes in as words/);
        expect(routeCalls).toHaveLength(0);
        expect(videoReferencePlan('fal-kling-v4', 'kling-v4', 'image-to-video', ['Sal'], 2).takes).toBe(false);
        expect(videoReferencePlan('fal-kling-v4-flash', 'kling-v4-flash', 'image-to-video', ['Sal'], 2).takes).toBe(false);
    });

    it('Kling O3 Edit (video → video): image_urls, ≤4 total with the caller\'s own images/elements', () => {
        const m = getProviderById('fal-kling-o3-edit')!;
        const refs = SAL.map((r, i) => ({ ...r, url: `https://r.test/${i}.jpg` }));
        const body = m.requestTransformer({ type: 'video', capability: 'video-to-video', prompt: 'Sal dances', sourceVideo: 'https://v.test/a.mp4',
            providerOptions: { referenceImages: ['https://own.test/a.jpg'] }, referenceImages: refs } as never).body as Record<string, unknown>;
        expect(body.image_urls).toEqual(['https://own.test/a.jpg', 'https://r.test/0.jpg', 'https://r.test/1.jpg']);
        expect(body.prompt).toMatch(/Sal is @Image2\. Sal — wardrobe is @Image3\./);
        expect(videoReferencePlan('fal-kling-o3-edit', 'kling-o3-edit-pro', 'video-to-video', ['Sal'], 2)).toMatchObject({ takes: true, max: 4, field: 'image_urls' });
        expect(() => m.requestTransformer({ type: 'video', capability: 'video-to-video', prompt: 'x', sourceVideo: 'https://v.test/a.mp4',
            providerOptions: { referenceImages: ['a', 'b', 'c'] }, referenceImages: refs } as never)).toThrow(/at most 1 reference picture \(got 2\)\. Nothing was sent/);
    });

    it('reference endpoints with no frame field: a picture → video shot says so plainly, nothing sent', async () => {
        expect(videoReferencePlan('fal-grok-video', 'grok-imagine-1.5', 'image-to-video', ['Sal']).line)
            .toBe('Grok Imagine Video 1.5 takes a first frame or references, not both — Sal goes in as words.'); // AD-FIX I1 wording
        routeCalls.length = 0;
        await expect(routeVideo({ capability: 'image-to-video', prompt: 'Sal', image: PIC, preferredProvider: 'fal-wan3', modelId: 'wan-3.0', referenceImages: SAL }, FAL))
            .rejects.toThrow(/Wan3\.0 takes a first frame or references, not both — Sal goes in as words\. Nothing was sent/);
        expect(routeCalls).toHaveLength(0);
    });

    it('route(): a NAMED untested door runs (picked = runs); auto stays on proven engines', () => {
        expect(getProviderById('fal-minimax-h3-max-ref')?.wireVerified).toBe(false);
        expect(resolveManifestForCapability('image-to-video', FAL, 'fal-minimax-h3-max-ref').id).toBe('fal-minimax-h3-max-ref');
        expect(resolveManifestForCapability('image-to-video', FAL).wireVerified).toBe(true);
    });

    it('over the cap → the manifest refuses loudly (never a silent drop)', async () => {
        const m = getProviderById('google-omni')!;
        const many = Array.from({ length: 6 }, (_, i) => ({ ...SAL[0], url: `https://r.test/${i}.jpg`, entityId: `e${i}` }));
        expect(() => m.requestTransformer({ type: 'video', capability: 'image-to-video', prompt: 'x', firstFrame: 'https://f.test/a.jpg', referenceImages: many } as never))
            .toThrow(/at most 5 reference pictures \(got 6\)\. Nothing was sent/);
    });
});

describe('engines that can\'t take references say so in plain words, BEFORE spending', () => {
    it('Seedance 2.5 / LTX: the line under the prompt, and routeVideo stops with it (route never called)', async () => {
        expect(videoReferencePlan('fal-seedance-2.5', 'seedance-2.5', 'image-to-video', ['Sal']).line)
            .toBe("Seedance 2.5 can't take reference pictures — Sal goes in as words.");
        expect(videoReferencePlan('fal-ltx', undefined, 'image-to-video', ['Sal', 'Mo']).line).toMatch(/can't take reference pictures — Sal and Mo go in as words\.$/);
        routeCalls.length = 0;
        await expect(routeVideo({ capability: 'image-to-video', prompt: 'Sal', image: PIC, preferredProvider: 'fal-seedance-2.5', modelId: 'seedance-2.5', referenceImages: SAL }, FAL))
            .rejects.toThrow(/Seedance 2\.5 can't take reference pictures — Sal goes in as words\. Nothing was sent/);
        expect(routeCalls).toHaveLength(0);
    });

    it('words-only shots (no refs) are untouched', async () => {
        routeCalls.length = 0;
        await routeVideo({ capability: 'image-to-video', prompt: 'Sal (old man) walks', image: PIC, preferredProvider: 'fal-seedance-2.5', modelId: 'seedance-2.5' }, FAL);
        expect(routeCalls[0].req.referenceImages).toBeUndefined();
    });

    it('a supporting engine says the pictures go along (and how many fit)', () => {
        expect(videoReferencePlan('fal-kling-v4', 'kling-v4', 'text-to-video', ['Sal'], 2).line).toBe("Sal's pictures go along as reference, and in words.");
        expect(videoReferencePlan('google-omni', 'gemini-omni-1.2-flash', 'text-to-video', ['Sal', 'Mo', 'Ann'], 7).line).toMatch(/Only the first 6 fit — the rest go in as words\./);
        // VIDEO-J2: never next to a first frame, on any engine that takes references
        for (const [m, id] of [['fal-kling-v3', 'kling-v3.0-pro'], ['google-omni', 'gemini-omni-1.2-flash']]) expect(videoReferencePlan(m, id, 'image-to-video', ['Sal'], 2).takes).toBe(false);
    });
});
