import { describe, it, expect } from 'vitest';
import { PICTURE_SPECS, pictureValuesToSend, pictureApiFields, pictureRefusal } from '@/lib/picture-settings';
import type { PictureValues } from '@/lib/picture-settings';
import { falFluxFillManifest } from '@/lib/studio-bridge/manifests/fal-flux-fill';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const spec = PICTURE_SPECS['fal-flux-fill'];

function fillReq(options?: Record<string, unknown>): GenerationRequest {
    return {
        provider: 'fal-flux-fill',
        capability: 'inpaint',
        prompt: 'A red mailbox',
        providerOptions: options,
        image: 'https://example.test/source.png',
        maskUrl: 'https://example.test/mask.png',
    } as unknown as GenerationRequest;
}

describe('fal-flux-fill picture spec', () => {
    it('is registered with the maker page as its source', () => {
        expect(spec).toBeDefined();
        expect(spec!.source).toBe('https://fal.ai/models/fal-ai/flux-pro/v1/fill/llms.txt');
    });

    it('sends the maker default for enhance_prompt when nothing is chosen (no hidden defaults)', () => {
        expect(pictureValuesToSend('fal-flux-fill', undefined)).toEqual({ promptRewrite: false });
        expect(pictureApiFields('fal-flux-fill', undefined)).toEqual({ enhance_prompt: false });
        expect(pictureApiFields('fal-flux-fill', {})).toEqual({ enhance_prompt: false });
    });

    it("the person's choice wins, keyed by the spec's sendAs", () => {
        expect(pictureApiFields('fal-flux-fill', { promptRewrite: true } as PictureValues)).toEqual({ enhance_prompt: true });
    });

    it('falls back to the maker default on an invalid value (never an unknown shape on the wire)', () => {
        expect(pictureValuesToSend('fal-flux-fill', { promptRewrite: 'yes', bogus: 1 } as PictureValues)).toEqual({
            promptRewrite: false,
        });
    });

    it('refuses a non-boolean in plain words, with the model name', () => {
        const msg = pictureRefusal('FLUX.1 [pro] Fill', 'fal-flux-fill', { promptRewrite: 'maybe' });
        expect(msg).toMatch(/FLUX\.1 \[pro\] Fill's Prompt rewrite expects On or Off/);
        expect(msg).toMatch(/"maybe"/);
    });

    it('refuses a setting Fill does not have by listing what it has (e.g. seed)', () => {
        const msg = pictureRefusal('FLUX.1 [pro] Fill', 'fal-flux-fill', { seed: 123 });
        expect(msg).toMatch(/no 'seed' setting/);
        expect(msg).toMatch(/Prompt rewrite/);
    });

    it('pictureRefusal judges only the values it is given (null when nothing passed)', () => {
        expect(pictureRefusal('FLUX.1 [pro] Fill', 'fal-flux-fill', {})).toBeNull();
        expect(pictureRefusal('FLUX.1 [pro] Fill', 'fal-flux-fill', undefined)).toBeNull();
    });
});

describe('fal-flux-fill manifest wiring', () => {
    it('sends the spec through pictureApiFields — maker default when nothing chosen', () => {
        const body = falFluxFillManifest.requestTransformer!(fillReq()) as { body: Record<string, unknown> };
        expect(body.body.enhance_prompt).toBe(false);
        // Structural + maker-default fields the manifest owns stay explicit.
        expect(body.body.prompt).toBe('A red mailbox');
        expect(body.body.image_url).toBe('https://example.test/source.png');
        expect(body.body.mask_url).toBe('https://example.test/mask.png');
        expect(body.body.num_images).toBe(1);
        expect(body.body.output_format).toBe('png');
        expect(body.body.safety_tolerance).toBe(2);
    });

    it("the AD's Prompt rewrite reaches the wire", () => {
        const body = falFluxFillManifest.requestTransformer!(fillReq({ promptRewrite: true })) as { body: Record<string, unknown> };
        expect(body.body.enhance_prompt).toBe(true);
    });
});
