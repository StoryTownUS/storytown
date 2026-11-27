import { describe, it, expect } from 'vitest';
import { PICTURE_SPECS, pictureValuesToSend, pictureApiFields, pictureRefusal } from '@/lib/picture-settings';
import { falClarityUpscaleManifest } from '@/lib/studio-bridge/manifests/fal-skin';
import type { ImageGenerationRequest } from '@/lib/studio-bridge/types';

// Clarity Upscaler (fal-ai/clarity-upscaler) — the detail/realism upscale engine that also
// serves as the Face Enhancement finisher. Its numbers come ONLY from the maker's API page:
// https://fal.ai/models/fal-ai/clarity-upscaler/api
const ID = 'fal-clarity-upscale';

const MAKER_DEFAULTS = {
    prompt: 'masterpiece, best quality, highres',
    avoid: '(worst quality, low quality, normal quality:2)',
    promptStrength: 4,
    creativity: 0.35,
    resemblance: 0.6,
    steps: 18,
    upscaleFactor: 2,
};

const MAKER_API_DEFAULTS = {
    prompt: 'masterpiece, best quality, highres',
    negative_prompt: '(worst quality, low quality, normal quality:2)',
    guidance_scale: 4,
    creativity: 0.35,
    resemblance: 0.6,
    num_inference_steps: 18,
    upscale_factor: 2,
};

describe('fal-clarity-upscale spec — registered and sourced from the maker page', () => {
    it('is in PICTURE_SPECS with seven sent fields and the maker page as source', () => {
        const spec = PICTURE_SPECS[ID];
        expect(spec).toBeDefined();
        expect(spec.source).toBe('https://fal.ai/models/fal-ai/clarity-upscaler/api');
        expect(spec.fields.filter((f) => f.kind !== 'info').map((f) => f.key)).toEqual([
            'prompt', 'avoid', 'promptStrength', 'creativity', 'resemblance', 'steps', 'upscaleFactor',
        ]);
    });
});

describe('fal-clarity-upscale — nothing is left to a hidden maker default', () => {
    it('with nothing chosen, sends exactly the maker defaults under their maker API names', () => {
        expect(pictureValuesToSend(ID, undefined)).toEqual(MAKER_DEFAULTS);
        expect(pictureApiFields(ID, undefined)).toEqual(MAKER_API_DEFAULTS);
    });

    it("the person's valid choice wins on the wire", () => {
        expect(
            pictureApiFields(ID, { prompt: 'sharp focus, clean skin', avoid: 'blurry', creativity: 0.8, steps: 30, upscaleFactor: 3 }),
        ).toEqual({
            prompt: 'sharp focus, clean skin',
            negative_prompt: 'blurry',
            guidance_scale: 4,
            creativity: 0.8,
            resemblance: 0.6,
            num_inference_steps: 30,
            upscale_factor: 3,
        });
    });

    it('an invalid choice falls back to the maker default, never to silence', () => {
        expect(pictureApiFields(ID, { creativity: 5, steps: 0, resemblance: 'high' })).toEqual(MAKER_API_DEFAULTS);
    });
});

describe('pictureRefusal — loud plain-words reasons for Clarity Upscaler', () => {
    it('creativity outside 0–1', () => {
        expect(pictureRefusal('Clarity Upscaler', ID, { creativity: 2 })).toMatch(/goes from 0 to 1/);
    });

    it('steps must be a number', () => {
        expect(pictureRefusal('Clarity Upscaler', ID, { steps: 'eighteen' })).toMatch(/expects a number/);
    });

    it('prompt must be text', () => {
        expect(pictureRefusal('Clarity Upscaler', ID, { prompt: 42 })).toMatch(/expects text/);
    });

    it('null when the values are fine — or when nothing was given', () => {
        expect(pictureRefusal('Clarity Upscaler', ID, MAKER_DEFAULTS)).toBeNull();
        expect(pictureRefusal('Clarity Upscaler', ID, {})).toBeNull();
        expect(pictureRefusal('Clarity Upscaler', ID, undefined)).toBeNull();
    });
});

describe('falClarityUpscaleManifest requestTransformer — wires the spec onto the wire', () => {
    const req = (providerOptions?: Record<string, unknown>): ImageGenerationRequest =>
        ({ image: 'https://example.com/in.png', providerOptions }) as unknown as ImageGenerationRequest;

    it('with no settings chosen, the body still carries every maker field explicitly', () => {
        const body = falClarityUpscaleManifest.requestTransformer(req())?.body as Record<string, unknown>;
        expect(body.image_url).toBe('https://example.com/in.png');
        expect(body).toEqual(expect.objectContaining(MAKER_API_DEFAULTS));
    });

    it('chosen settings are mapped by the spec sendAs names', () => {
        const body = falClarityUpscaleManifest.requestTransformer(
            req({ creativity: 0.8, resemblance: 0.9, steps: 30, promptStrength: 8 }),
        )?.body as Record<string, unknown>;
        expect(body.creativity).toBe(0.8);
        expect(body.resemblance).toBe(0.9);
        expect(body.num_inference_steps).toBe(30);
        expect(body.guidance_scale).toBe(8);
    });

    it('sends upscale_factor (the maker key) with the chosen value — never the old scale key', () => {
        const body = falClarityUpscaleManifest.requestTransformer(
            req({ upscaleFactor: 3 }),
        )?.body as Record<string, unknown>;
        expect(body.upscale_factor).toBe(3);
        expect(body).not.toHaveProperty('scale');
    });

    it('the legacy saved-options key scale still wins as an alias for upscale_factor', () => {
        const body = falClarityUpscaleManifest.requestTransformer(
            req({ scale: 4 }),
        )?.body as Record<string, unknown>;
        expect(body.upscale_factor).toBe(4);
        expect(body).not.toHaveProperty('scale');
    });
});
