/* fal-codeformer — registration + request/response shape (t_af9cdb30, BRIDGE-E1 item 2)
   CodeFormer (face repair) was missing from the registry per the AD's model list
   ("Recommended by the sources but not in the app yet"). Verifies it is registered
   for 'image-edit' (same surface as Face Enhancement), its request body matches
   fal's schema field names, and its price matches fal's own rate ($0.0021/MP). */
import { describe, it, expect } from 'vitest';
import { getProviderById, getProvidersForCapability } from '@/lib/studio-bridge/registry';
import { falCodeformerManifest } from '@/lib/studio-bridge/manifests/fal-codeformer';
import type { ImageGenerationRequest } from '@/lib/studio-bridge/types';

describe('fal-codeformer — registration', () => {
    it('is registered under its stable id', () => {
        expect(getProviderById('fal-codeformer')).toBe(falCodeformerManifest);
    });

    it('is offered for image-edit (same surface as Face Enhancement)', () => {
        const providers = getProvidersForCapability('image-edit');
        expect(providers.map((p) => p.id)).toContain('fal-codeformer');
        // Face Enhancement stays the deterministic default (priority 1).
        const face = providers.find((p) => p.id === 'fal-face-enhance');
        const codeformer = providers.find((p) => p.id === 'fal-codeformer');
        expect(face!.priority).toBeLessThan(codeformer!.priority);
    });
});

describe('fal-codeformer — request shape', () => {
    const req: ImageGenerationRequest = {
        type: 'image',
        capability: 'image-edit',
        prompt: '',
        image: 'https://example.com/face.jpg',
        providerOptions: { fidelity: 0.7 },
    };

    it('posts to the real fal endpoint with fal\'s own field names', () => {
        const out = falCodeformerManifest.requestTransformer(req);
        expect(out.url).toBe('https://fal.run/fal-ai/codeformer');
        expect(out.method).toBe('POST');
        expect(out.body.image_url).toBe('https://example.com/face.jpg');
        expect(out.body.fidelity).toBe(0.7);
        expect(out.body.upscale_factor).toBe(2); // fal default
        expect(out.body.aligned).toBe(false);
        expect(out.body.only_center_face).toBe(false);
        expect(out.body.face_upscale).toBe(true);
    });

    it('throws loudly with no image — never a silent empty request', () => {
        expect(() => falCodeformerManifest.requestTransformer({ ...req, image: undefined, imageUrl: undefined }))
            .toThrow(/requires an image/);
    });

    it('response transformer reads the maker\'s { image: { url } } shape', () => {
        const result = falCodeformerManifest.responseTransformer({ image: { url: 'https://cdn.fal/x.png' }, seed: 1 }, req);
        expect(result.outputUrl).toBe('https://cdn.fal/x.png');
        // MONEY-GRID: fal bills OUTPUT megapixels — no size in the answer → null (routing prices the send).
        expect(result.cost).toBeNull();
        const sized = falCodeformerManifest.responseTransformer({ image: { url: 'https://cdn.fal/x.png', width: 3072, height: 1714 }, seed: 1 }, req);
        expect(sized.cost).toBe(0.0126); // ceil(5.27 MP) = 6 × $0.0021
    });
});

describe('fal-codeformer — price', () => {
    it('costEstimator matches fal\'s own rate ($0.0021/megapixel, verified 2026-11-06)', () => {
        const est = falCodeformerManifest.costEstimator({ type: 'image', capability: 'image-edit', prompt: '' });
        // t_fba68122: no input size → quoted at the largest send (1536² × 2 upscale = 10 MP rounded up × $0.0021), never 1 MP.
        expect(est.min).toBe(0.021);
    });
});
