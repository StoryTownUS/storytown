/* ─── Maya test #38 — fal Nano Banana Pro must SEND the reference pictures ───

   The text-to-image branch posted to `fal-ai/nano-banana-pro` with the prompt only, even
   when `allReferenceImages` was present — so the refs were dropped on the floor. When refs
   are present, the SAME model must run the EDIT endpoint (`fal-ai/nano-banana-pro/edit`)
   with every picture in `image_urls`, in the SAME order they arrived.
*/

import { describe, it, expect, vi, afterEach } from 'vitest';
import { falNanoBananaManifest } from '@/lib/studio-bridge/manifests/fal-nano-banana';
import { executeManifest } from '@/lib/studio-bridge/routing';
import type { ImageGenerationRequest } from '@/lib/studio-bridge/types';
import type { KeyBag } from '@/lib/ai/key-bag';

const ref = (label: string, dataUrl: string) => ({ type: 'character', label, dataUrl });
const png = (marker: string) => `data:image/png;base64,${marker}`;

function transform(req: Partial<ImageGenerationRequest>) {
    return falNanoBananaManifest.requestTransformer({
        type: 'image',
        capability: 'text-to-image',
        prompt: 'a lighthouse at dusk',
        ...req,
    } as ImageGenerationRequest);
}

describe('#38 — fal Nano Banana Pro sends reference pictures', () => {
    it('6 refs in → edit endpoint, 6 image_urls in the SAME order', () => {
        const refs = Array.from({ length: 6 }, (_, i) => ref(`pic-${i}`, png(`IMG${i}`)));
        const out = transform({ allReferenceImages: refs });

        expect(out.url).toBe('https://fal.run/fal-ai/nano-banana-pro/edit');
        const body = out.body as { image_urls?: string[]; prompt?: string };
        expect(body.image_urls).toHaveLength(6);
        expect(body.image_urls).toEqual(refs.map((r) => r.dataUrl));
    });

    it('no refs → the plain text-to-image endpoint (unchanged)', () => {
        const out = transform({});
        expect(out.url).toBe('https://fal.run/fal-ai/nano-banana-pro');
        const body = out.body as { image_urls?: string[] };
        expect(body.image_urls).toBeUndefined();
    });

    it('one ref → edit endpoint with that single picture', () => {
        const only = ref('solo', png('ONLY'));
        const out = transform({ allReferenceImages: [only] });
        expect(out.url).toBe('https://fal.run/fal-ai/nano-banana-pro/edit');
        expect((out.body as { image_urls?: string[] }).image_urls).toEqual([only.dataUrl]);
    });

    it('the response reports metadata.sent.imageCount = 6 through the bridge (honesty check)', async () => {
        const fetchMock = vi.fn(async () => new Response(
            JSON.stringify({ images: [{ url: 'https://v3b.fal.media/files/x.png' }] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
        ));
        vi.stubGlobal('fetch', fetchMock);
        try {
            const refs = Array.from({ length: 6 }, (_, i) => ref(`pic-${i}`, png(`IMG${i}`)));
            const req = {
                type: 'image',
                capability: 'text-to-image',
                prompt: 'a lighthouse at dusk',
                allReferenceImages: refs,
            } as unknown as ImageGenerationRequest;

            const keyBag = { FAL_KEY: 'fal_test_key_0000000000' } as unknown as KeyBag;
            const result = await executeManifest(falNanoBananaManifest, req, keyBag);

            const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
            expect(url).toContain('nano-banana-pro/edit');
            const sent = (result.metadata as { sent?: { imageCount?: number } } | undefined)?.sent;
            expect(sent?.imageCount).toBe(6);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
