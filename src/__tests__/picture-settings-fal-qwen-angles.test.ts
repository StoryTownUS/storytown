import { describe, it, expect } from 'vitest';
import { PICTURE_SPECS, pictureValuesToSend, pictureApiFields, pictureRefusal } from '@/lib/picture-settings';
import type { PictureValues } from '@/lib/picture-settings';
import { falQwenAnglesManifest } from '@/lib/studio-bridge/manifests/fal-qwen-angles';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const spec = PICTURE_SPECS['fal-qwen-angles'];

function angleReq(options?: Record<string, unknown>): GenerationRequest {
    return {
        provider: 'fal-qwen-angles',
        capability: 'character-angle',
        prompt: '',
        providerOptions: options,
        image: 'https://example.test/source.png',
    } as unknown as GenerationRequest;
}

describe('fal-qwen-angles picture spec', () => {
    it('is registered with the maker page as its source', () => {
        expect(spec).toBeDefined();
        expect(spec!.source).toBe('https://fal.ai/models/fal-ai/qwen-image-edit-2511-multiple-angles/llms.txt');
    });

    it('carries the maker defaults for every non-info field (no hidden defaults)', () => {
        expect(pictureValuesToSend('fal-qwen-angles', undefined)).toEqual({
            extraWords: '',
            promptStrength: 4.5,
            angleStrength: 1,
            avoid: '',
            steps: 28,
            seed: '',
        });
    });

    it('maps to the maker API names via sendAs (defaults on the wire)', () => {
        expect(pictureApiFields('fal-qwen-angles', undefined)).toEqual({
            additional_prompt: '',
            guidance_scale: 4.5,
            lora_scale: 1,
            negative_prompt: '',
            num_inference_steps: 28,
            seed: '',
        });
        expect(pictureApiFields('fal-qwen-angles', {})).toEqual({
            additional_prompt: '',
            guidance_scale: 4.5,
            lora_scale: 1,
            negative_prompt: '',
            num_inference_steps: 28,
            seed: '',
        });
    });

    it("the person's choice wins, keyed by the spec's sendAs", () => {
        const chosen: PictureValues = {
            extraWords: 'golden hour, warm rim light',
            promptStrength: 8,
            angleStrength: 2.5,
            avoid: 'blurry, extra limbs',
            steps: 32,
            seed: '42',
        };
        expect(pictureApiFields('fal-qwen-angles', chosen)).toEqual({
            additional_prompt: 'golden hour, warm rim light',
            guidance_scale: 8,
            lora_scale: 2.5,
            negative_prompt: 'blurry, extra limbs',
            num_inference_steps: 32,
            seed: '42',
        });
    });

    it('falls back to the maker default on an invalid value (never an unknown shape on the wire)', () => {
        expect(pictureApiFields('fal-qwen-angles', {
            promptStrength: 99, // above max 20
            angleStrength: 'strong', // not a number
            steps: 0, // below min 1
            avoid: 12, // not a string
        } as PictureValues)).toEqual({
            additional_prompt: '',
            guidance_scale: 4.5,
            lora_scale: 1,
            negative_prompt: '',
            num_inference_steps: 28,
            seed: '',
        });
    });

    it('refuses an out-of-range slider in plain words, with the model name', () => {
        const msg = pictureRefusal('Qwen Multi-Angle', 'fal-qwen-angles', { promptStrength: 99 });
        expect(msg).toMatch(/Qwen Multi-Angle/);
        expect(msg).toMatch(/Prompt strength/);
        expect(msg).toMatch(/goes from 1 to 20, maker's default 4\.5/);
    });

    it('refuses a number where text is expected (seed)', () => {
        const msg = pictureRefusal('Qwen Multi-Angle', 'fal-qwen-angles', { seed: 123 });
        expect(msg).toMatch(/Qwen Multi-Angle's Seed expects text/);
        expect(msg).toMatch(/123/);
    });
});

describe('fal-qwen-angles manifest uses the spec on the wire', () => {
    it('sends the maker defaults and NEVER sends an empty seed', () => {
        const r = falQwenAnglesManifest.requestTransformer!(angleReq());
        expect(r.body).toMatchObject({
            image_urls: ['https://example.test/source.png'],
            horizontal_angle: 0,
            vertical_angle: 0,
            zoom: 5,
            additional_prompt: '',
            guidance_scale: 4.5,
            lora_scale: 1,
            negative_prompt: '',
            num_inference_steps: 28,
            num_images: 1,
        });
        expect(r.body).not.toHaveProperty('seed');
    });

    it('honors the person’s choices and camera options on the wire', () => {
        const r = falQwenAnglesManifest.requestTransformer!(angleReq({
            extraWords: 'rain, neon reflections',
            promptStrength: 9,
            angleStrength: 2.5,
            avoid: 'washed out',
            steps: 40,
            seed: '777',
            horizontal_angle: 90,
            zoom: 8,
        }));
        expect(r.body).toMatchObject({
            additional_prompt: 'rain, neon reflections',
            guidance_scale: 9,
            lora_scale: 2.5,
            negative_prompt: 'washed out',
            num_inference_steps: 40,
            seed: 777,
            horizontal_angle: 90,
            zoom: 8,
        });
    });

    it('throws loudly on non-numeric seed junk instead of silently dropping it', () => {
        expect(() => falQwenAnglesManifest.requestTransformer!(angleReq({ seed: 'soon' })))
            .toThrow(/Seed must be a whole number/);
    });
});
