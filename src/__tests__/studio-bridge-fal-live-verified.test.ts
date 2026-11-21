import { describe, it, expect } from 'vitest';
import { falSeedreamEditManifest } from '@/lib/studio-bridge/manifests/fal-seedream-edit';
import { falIclightManifest } from '@/lib/studio-bridge/manifests/fal-iclight';
import { falFluxFillManifest } from '@/lib/studio-bridge/manifests/fal-flux-fill';
import { getProvidersForCapability } from '@/lib/studio-bridge/registry';
import type { ImageGenerationRequest } from '@/lib/studio-bridge/types';

/* ═══════════════════════════════════════════════════════════════
   t_93b112b4 — 8 fal image tools live-verified; 3 fixes the live test found.
   ═══════════════════════════════════════════════════════════════ */

describe('fal-seedream-edit — keeps the shot aspect (live test found a 2:1 frame coming back square)', () => {
    const baseReq: ImageGenerationRequest = {
        type: 'image',
        capability: 'instruct-edit',
        prompt: 'make the coat blue',
        image: 'https://example.com/source.png',
        aspectRatio: '16:9',
    };

    it('sends image_size derived from a 16:9 request', () => {
        const wire = falSeedreamEditManifest.requestTransformer(baseReq);
        expect((wire.body as Record<string, unknown>).image_size).toBe('landscape_16_9');
    });

    it('falls back to auto (matches source image) when no aspectRatio is given', () => {
        const wire = falSeedreamEditManifest.requestTransformer({ ...baseReq, aspectRatio: undefined });
        expect((wire.body as Record<string, unknown>).image_size).toBe('auto');
    });
});

describe('fal-iclight — async queue lifecycle (live test measured ~157s, past the 110s server timeout)', () => {
    it('declares asyncLifecycle with submit/poll against queue.fal.run URLs', () => {
        expect(falIclightManifest.asyncLifecycle).toBeDefined();
        expect(typeof falIclightManifest.asyncLifecycle?.submit).toBe('function');
        expect(typeof falIclightManifest.asyncLifecycle?.poll).toBe('function');
    });

    it('requestTransformer targets the queue endpoint, not fal.run', () => {
        const wire = falIclightManifest.requestTransformer({
            type: 'image',
            capability: 'relight',
            prompt: 'sunset relight',
            image: 'https://example.com/source.png',
        });
        expect(wire.url).toBe('https://queue.fal.run/fal-ai/iclight-v2');
    });

    it('is wireVerified and describes background regeneration, not preservation', () => {
        expect(falIclightManifest.wireVerified).toBe(true);
        expect(falIclightManifest.description.toLowerCase()).toContain('regenerate');
        expect(falIclightManifest.description.toLowerCase()).toMatch(/does not preserve|replaces the background/);
    });
});

describe('inpaint priority resolution — deterministic tie-break (live test found flux-fill threw without a mask)', () => {
    it('picks nano-banana first when both google and fal keys are present', () => {
        const providers = getProvidersForCapability('inpaint', {
            GOOGLE_AI_API_KEY: 'google_key',
            FAL_KEY: 'fal_key',
        });
        expect(providers[0].id).toBe('nano-banana');
    });

    it('fal-flux-fill is still available for inpaint, just behind nano-banana', () => {
        const providers = getProvidersForCapability('inpaint', {
            GOOGLE_AI_API_KEY: 'google_key',
            FAL_KEY: 'fal_key',
        });
        const ids = providers.map(p => p.id);
        expect(ids).toContain('fal-flux-fill');
        expect(ids.indexOf('nano-banana')).toBeLessThan(ids.indexOf('fal-flux-fill'));
    });

    it('fal-flux-fill is priority 2 (behind nano-banana at the inpaint tie) and still covers outpaint', () => {
        expect(falFluxFillManifest.priority).toBe(2);
        expect(falFluxFillManifest.capabilities).toContain('outpaint');
        expect(falFluxFillManifest.capabilities).toContain('inpaint');
    });
});
