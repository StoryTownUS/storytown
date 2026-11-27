import { describe, it, expect } from 'vitest';
import { pictureSpec, pictureValuesToSend, pictureApiFields, pictureRefusal } from '@/lib/picture-settings';
import { falNanoBananaManifest } from '@/lib/studio-bridge/manifests/fal-nano-banana';

type TransformReq = Parameters<typeof falNanoBananaManifest.requestTransformer>[0];

function req(overrides: Partial<Record<string, unknown>> = {}): TransformReq {
    return {
        capability: 'text-to-image',
        prompt: 'a lighthouse at dusk',
        aspectRatio: '16:9',
        providerOptions: {},
        ...overrides,
    } as unknown as TransformReq;
}

describe('fal-nano-banana spec — registered and sourced from the maker', () => {
    it('is registered under its Studio-Bridge provider id', () => {
        expect(pictureSpec('fal-nano-banana')).not.toBeNull();
    });

    it('cites the maker API page as its source', () => {
        expect(pictureSpec('fal-nano-banana')!.source).toBe('https://fal.ai/models/fal-ai/nano-banana-pro/edit/api');
    });
});

describe('fal-nano-banana — nothing is left to a hidden maker default', () => {
    it('with nothing chosen, sends exactly the maker defaults', () => {
        expect(pictureValuesToSend('fal-nano-banana', undefined)).toEqual({
            systemPrompt: '',
            webSearch: false,
            safetyTolerance: '4',
            seed: '',
        });
        expect(pictureApiFields('fal-nano-banana', undefined)).toEqual({
            system_prompt: '',
            enable_web_search: false,
            safety_tolerance: '4',
            seed: '',
        });
    });

    it("the person's valid choice wins", () => {
        expect(pictureApiFields('fal-nano-banana', {
            systemPrompt: 'Cinematic stills photographer.',
            webSearch: true,
            safetyTolerance: '2',
            seed: '123',
        })).toEqual({
            system_prompt: 'Cinematic stills photographer.',
            enable_web_search: true,
            safety_tolerance: '2',
            seed: '123',
        });
    });

    it('an invalid choice falls back to the maker default, never sent raw', () => {
        // safety_tolerance only accepts the strings '1'..'6'
        expect(pictureApiFields('fal-nano-banana', { safetyTolerance: '7' })!.safety_tolerance).toBe('4');
        expect(pictureApiFields('fal-nano-banana', { safetyTolerance: 3 })!.safety_tolerance).toBe('4'); // number, not choice string
        // onoff only accepts booleans
        expect(pictureApiFields('fal-nano-banana', { webSearch: 'yes' })!.enable_web_search).toBe(false);
        // text only accepts strings
        expect(pictureApiFields('fal-nano-banana', { seed: 123 })!.seed).toBe('');
    });

    it('the AD gets plain-words refusals for impossible values', () => {
        expect(pictureRefusal('Nano Banana Pro', 'fal-nano-banana', { safetyTolerance: '9' })).toContain('Safety tolerance');
        expect(pictureRefusal('Nano Banana Pro', 'fal-nano-banana', { webSearch: 'maybe' })).toContain('Web search');
        expect(pictureRefusal('Nano Banana Pro', 'fal-nano-banana', { noSuchKnob: 1 })).toContain("noSuchKnob");
    });
});

describe('fal-nano-banana manifest — requestTransformer sends the settings', () => {
    it('text-to-image: maker defaults are sent explicitly, blank seed is omitted', () => {
        const out = falNanoBananaManifest.requestTransformer(req());
        expect(out.url).toBe('https://fal.run/fal-ai/nano-banana-pro');
        expect(out.body).toMatchObject({
            system_prompt: '',
            enable_web_search: false,
            safety_tolerance: '4',
        });
        expect('seed' in out.body).toBe(false); // blank seed = maker's documented "random"
    });

    it('text-to-image: chosen settings override, and a filled seed is sent as a whole number', () => {
        const out = falNanoBananaManifest.requestTransformer(req({
            providerOptions: { safetyTolerance: '2', webSearch: true, systemPrompt: 'No text in images.', seed: '42' },
        }));
        expect(out.body).toMatchObject({
            system_prompt: 'No text in images.',
            enable_web_search: true,
            safety_tolerance: '2',
            seed: 42,
        });
    });

    it('a non-integer seed fails LOUDLY, not silently', () => {
        expect(() => falNanoBananaManifest.requestTransformer(req({ providerOptions: { seed: 'abc' } })))
            .toThrow(/Seed/);
    });

    it('character-composite: the /edit endpoint carries the same explicit settings', () => {
        const out = falNanoBananaManifest.requestTransformer(req({
            capability: 'character-composite',
            image: 'data:image/png;base64,AAAA',
            providerOptions: { safetyTolerance: '6', webSearch: false, systemPrompt: '', seed: '' },
        }));
        expect(out.url).toBe('https://fal.run/fal-ai/nano-banana-pro/edit');
        expect(out.body).toMatchObject({
            system_prompt: '',
            enable_web_search: false,
            safety_tolerance: '6',
        });
        expect('seed' in out.body).toBe(false);
    });
});
