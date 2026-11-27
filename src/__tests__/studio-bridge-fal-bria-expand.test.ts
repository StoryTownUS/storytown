/* fal-bria-expand — registration + request/response shape (t_af9cdb30, BRIDGE-E1 item 1)
   Bria Expand Image: canvas-extend / Expand with NO mask. Verifies it is registered for
   'outpaint' alongside FLUX.1 Fill (mask-based, stays the priority default), its request
   body matches fal's own schema fields (canvas_size / original_image_size /
   original_image_location), and its price matches fal's own rate ($0.04/generation). */
import { describe, it, expect } from 'vitest';
import { getProviderById, getProvidersForCapability } from '@/lib/studio-bridge/registry';
import { falBriaExpandManifest } from '@/lib/studio-bridge/manifests/fal-bria-expand';
import type { ImageGenerationRequest } from '@/lib/studio-bridge/types';

describe('fal-bria-expand — registration', () => {
    it('is registered under its stable id', () => {
        expect(getProviderById('fal-bria-expand')).toBe(falBriaExpandManifest);
    });

    it('is offered for outpaint (Expand), behind FLUX.1 Fill\'s default priority', () => {
        const providers = getProvidersForCapability('outpaint');
        expect(providers.map((p) => p.id)).toContain('fal-bria-expand');
        const flux = providers.find((p) => p.id === 'fal-flux-fill');
        const bria = providers.find((p) => p.id === 'fal-bria-expand');
        expect(flux!.priority).toBeLessThan(bria!.priority);
    });

    it('its model is marked frame-geometry (no mask), not "mask"', () => {
        const model = falBriaExpandManifest.models[0];
        expect(model.supportedFeatures).toContain('frame-geometry');
        expect(model.supportedFeatures).not.toContain('mask');
    });
});

describe('fal-bria-expand — request shape', () => {
    const req: ImageGenerationRequest = {
        type: 'image',
        capability: 'outpaint',
        prompt: 'match the lighting',
        image: 'data:image/png;base64,AAAA',
        providerOptions: { frame: { width: 1778, height: 1000, x: 389, y: 0 }, sourceWidth: 1000, sourceHeight: 1000 },
    };

    it('posts to the real fal endpoint with fal\'s own field names (canvas_size/original_image_size/original_image_location)', () => {
        const out = falBriaExpandManifest.requestTransformer(req);
        expect(out.url).toBe('https://fal.run/fal-ai/bria/expand');
        expect(out.method).toBe('POST');
        expect(out.body.image_url).toBe('data:image/png;base64,AAAA');
        expect(out.body.canvas_size).toEqual([1778, 1000]);
        expect(out.body.original_image_size).toEqual([1000, 1000]);
        expect(out.body.original_image_location).toEqual([389, 0]);
        expect(out.body.prompt).toBe('match the lighting');
    });

    it('maps an UNEVEN frame correctly (asymmetric left/right padding)', () => {
        const uneven: ImageGenerationRequest = {
            ...req,
            providerOptions: { frame: { width: 1600, height: 900, x: 50, y: 230 }, sourceWidth: 1200, sourceHeight: 440 },
        };
        const out = falBriaExpandManifest.requestTransformer(uneven);
        expect(out.body.canvas_size).toEqual([1600, 900]);
        expect(out.body.original_image_size).toEqual([1200, 440]);
        expect(out.body.original_image_location).toEqual([50, 230]);
    });

    it('throws loudly with no image — never a silent empty request', () => {
        expect(() => falBriaExpandManifest.requestTransformer({ ...req, image: undefined, imageUrl: undefined }))
            .toThrow(/requires an image/);
    });

    it('throws loudly with no frame — never silently falls back to a mask shape', () => {
        expect(() => falBriaExpandManifest.requestTransformer({ ...req, providerOptions: { sourceWidth: 1000, sourceHeight: 1000 } }))
            .toThrow(/requires providerOptions\.frame/);
    });

    it('throws loudly with no source size', () => {
        expect(() => falBriaExpandManifest.requestTransformer({ ...req, providerOptions: { frame: { width: 1778, height: 1000, x: 389, y: 0 } } }))
            .toThrow(/sourceWidth\/sourceHeight/);
    });

    it('response transformer reads the maker\'s { image: { url } } shape', () => {
        const result = falBriaExpandManifest.responseTransformer({ image: { url: 'https://cdn.fal/x.png' }, seed: 1 }, req);
        expect(result.outputUrl).toBe('https://cdn.fal/x.png');
        expect(result.cost).toBe(0.04);
    });
});

describe('fal-bria-expand — price', () => {
    it('costEstimator matches fal\'s own rate ($0.04/generation, verified 2026-11-06)', () => {
        const est = falBriaExpandManifest.costEstimator({ type: 'image', capability: 'outpaint', prompt: '' });
        expect(est.min).toBe(0.04);
        expect(est.max).toBe(0.04);
    });
});
