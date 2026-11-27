import { describe, it, expect } from 'vitest';
import { PICTURE_SPECS, pictureValuesToSend, pictureApiFields, pictureRefusal } from '@/lib/picture-settings';
import { falFaceEnhanceManifest, falClarityUpscaleManifest } from '@/lib/studio-bridge/manifests/fal-skin';
import type { ImageGenerationRequest } from '@/lib/studio-bridge/types';

// Face Enhancement (fal-ai/image-editing/face-enhancement) — the pure face-retouch
// endpoint. Its numbers come ONLY from the maker's API page:
// https://fal.ai/models/fal-ai/image-editing/face-enhancement/api
// (This is NOT the Clarity Upscaler finisher — the two endpoints' schemas diverge.)
const ID = 'fal-face-enhance';

const MAKER_DEFAULTS = { promptStrength: 3.5, steps: 30 };
const MAKER_API_DEFAULTS = { guidance_scale: 3.5, num_inference_steps: 30 };

describe('fal-face-enhance spec — registered and sourced from the maker page', () => {
    it('is in PICTURE_SPECS with two sent fields and the maker page as source', () => {
        const spec = PICTURE_SPECS[ID];
        expect(spec).toBeDefined();
        expect(spec.source).toBe('https://fal.ai/models/fal-ai/image-editing/face-enhancement/api');
        expect(spec.fields.filter((f) => f.kind !== 'info').map((f) => f.key)).toEqual(['promptStrength', 'steps']);
    });
});

describe('fal-face-enhance — nothing is left to a hidden maker default', () => {
    it('with nothing chosen, sends exactly the maker defaults under their maker API names', () => {
        expect(pictureValuesToSend(ID, undefined)).toEqual(MAKER_DEFAULTS);
        expect(pictureApiFields(ID, undefined)).toEqual(MAKER_API_DEFAULTS);
    });

    it("the person's valid choice wins on the wire", () => {
        expect(pictureApiFields(ID, { promptStrength: 8, steps: 45 })).toEqual({
            guidance_scale: 8,
            num_inference_steps: 45,
        });
    });

    it('an invalid choice falls back to the maker default, never to silence', () => {
        expect(pictureApiFields(ID, { promptStrength: 25, steps: 0 })).toEqual(MAKER_API_DEFAULTS);
    });
});

describe('pictureRefusal — loud plain-words reasons for Face Enhancement', () => {
    it('prompt strength outside 0–20', () => {
        expect(pictureRefusal('Face Enhancement', ID, { promptStrength: 30 })).toMatch(/goes from 0 to 20/);
    });

    it('steps must be a number', () => {
        expect(pictureRefusal('Face Enhancement', ID, { steps: 'thirty' })).toMatch(/expects a number/);
    });

    it('null when the values are fine — or when nothing was given', () => {
        expect(pictureRefusal('Face Enhancement', ID, MAKER_DEFAULTS)).toBeNull();
        expect(pictureRefusal('Face Enhancement', ID, {})).toBeNull();
        expect(pictureRefusal('Face Enhancement', ID, undefined)).toBeNull();
    });
});

describe('falFaceEnhanceManifest requestTransformer — wires the spec onto the wire', () => {
    const req = (providerOptions?: Record<string, unknown>): ImageGenerationRequest =>
        ({ image: 'https://example.com/in.png', providerOptions }) as unknown as ImageGenerationRequest;

    it('with no settings chosen, the body still carries every maker field explicitly', () => {
        const body = falFaceEnhanceManifest.requestTransformer(req())?.body as Record<string, unknown>;
        expect(body.image_url).toBe('https://example.com/in.png');
        expect(body.output_format).toBe('png');
        expect(body.safety_tolerance).toBe('2');
        expect(body).toEqual(expect.objectContaining(MAKER_API_DEFAULTS));
    });

    it('chosen settings are mapped by the spec sendAs names (guidance_scale + num_inference_steps)', () => {
        const body = falFaceEnhanceManifest.requestTransformer(req({ promptStrength: 8, steps: 45 }))?.body as Record<string, unknown>;
        expect(body.guidance_scale).toBe(8);
        expect(body.num_inference_steps).toBe(45);
    });

    it('an out-of-range AD choice falls back to the maker default on the wire (loud, not silent)', () => {
        const body = falFaceEnhanceManifest.requestTransformer(req({ promptStrength: 25 }))?.body as Record<string, unknown>;
        expect(body.guidance_scale).toBe(3.5);
    });
});

describe('falClarityUpscaleManifest — the chosen upscale factor actually reaches the wire', () => {
    const req = (providerOptions?: Record<string, unknown>): ImageGenerationRequest =>
        ({ image: 'https://example.com/in.png', providerOptions }) as unknown as ImageGenerationRequest;

    it('sends upscale_factor (maker key) with the caller’s exact value, not the old `scale` key', () => {
        const body = falClarityUpscaleManifest.requestTransformer(req({ scale: 4 }))?.body as Record<string, unknown>;
        expect(body.upscale_factor).toBe(4);
        expect(body).not.toHaveProperty('scale');
    });

    it('keeps `scale` as a legacy alias from old saved options', () => {
        const body = falClarityUpscaleManifest.requestTransformer(req({ scale: 1 }))?.body as Record<string, unknown>;
        expect(body.upscale_factor).toBe(1);
    });

    it('with no factor given, sends the maker default 2 (range 1–4) explicitly', () => {
        const body = falClarityUpscaleManifest.requestTransformer(req())?.body as Record<string, unknown>;
        expect(body.upscale_factor).toBe(2);
    });
});
