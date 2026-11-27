import { describe, it, expect } from 'vitest';
import { pictureSpec, pictureValuesToSend, pictureApiFields, pictureRefusal } from '@/lib/picture-settings';
import { falRecraftV4Manifest } from '@/lib/studio-bridge/manifests/fal-recraft-v4';

type TransformReq = Parameters<typeof falRecraftV4Manifest.requestTransformer>[0];

function req(overrides: Partial<Record<string, unknown>> = {}): TransformReq {
    return {
        capability: 'text-to-image',
        prompt: 'a lighthouse at dusk',
        aspectRatio: '16:9',
        providerOptions: {},
        ...overrides,
    } as unknown as TransformReq;
}

describe('fal-recraft-v4 spec — registered and sourced from the maker', () => {
    it('is registered under its Studio-Bridge provider id', () => {
        expect(pictureSpec('fal-recraft-v4')).not.toBeNull();
    });

    it('cites the maker API page as its source', () => {
        expect(pictureSpec('fal-recraft-v4')!.source).toBe('https://fal.ai/models/fal-ai/recraft/v4/pro/text-to-image/llms.txt');
    });
});

describe('fal-recraft-v4 — nothing is left to a hidden maker default', () => {
    it('with nothing chosen, sends exactly the maker defaults', () => {
        expect(pictureValuesToSend('fal-recraft-v4', undefined)).toEqual({
            colors: '',
            backgroundColor: '',
            safetyChecker: true,
        });
        expect(pictureApiFields('fal-recraft-v4', undefined)).toEqual({
            colors: '',
            background_color: '',
            enable_safety_checker: true,
        });
    });

    it("the person's valid choice wins", () => {
        expect(pictureApiFields('fal-recraft-v4', {
            colors: '#e63946, #f1faee',
            backgroundColor: '#0b132b',
            safetyChecker: false,
        })).toEqual({
            colors: '#e63946, #f1faee',
            background_color: '#0b132b',
            enable_safety_checker: false,
        });
    });

    it('an invalid choice falls back to the maker default, never sent raw', () => {
        // onoff only accepts booleans
        expect(pictureApiFields('fal-recraft-v4', { safetyChecker: 'off' })!.enable_safety_checker).toBe(true);
        // text only accepts strings
        expect(pictureApiFields('fal-recraft-v4', { colors: 42 })!.colors).toBe('');
        expect(pictureApiFields('fal-recraft-v4', { backgroundColor: true })!.background_color).toBe('');
    });

    it('the AD gets plain-words refusals for impossible values', () => {
        expect(pictureRefusal('Recraft V4 [pro]', 'fal-recraft-v4', { safetyChecker: 'yes' })).toContain('Safety checker');
        expect(pictureRefusal('Recraft V4 [pro]', 'fal-recraft-v4', { noSuchKnob: 1 })).toContain('noSuchKnob');
        expect(pictureRefusal('Recraft V4 [pro]', 'fal-recraft-v4', { colors: 7 })).toContain('Preferred colors');
    });
});

describe('fal-recraft-v4 manifest — requestTransformer sends the settings', () => {
    it('defaults: the safety checker is sent explicitly; blank colors / background_color are omitted', () => {
        const out = falRecraftV4Manifest.requestTransformer(req());
        expect(out.url).toBe('https://fal.run/fal-ai/recraft/v4/pro/text-to-image');
        expect(out.body).toMatchObject({
            prompt: 'a lighthouse at dusk',
            image_size: 'landscape_16_9',
            enable_safety_checker: true,
        });
        expect('colors' in out.body).toBe(false);
        expect('background_color' in out.body).toBe(false);
    });

    it('chosen hex colors are parsed into the maker\'s { r, g, b } objects', () => {
        const out = falRecraftV4Manifest.requestTransformer(req({
            providerOptions: {
                colors: '#4a90d9, #e63946',
                backgroundColor: '#123456',
                safetyChecker: false,
            },
        }));
        expect(out.body).toMatchObject({
            colors: [
                { r: 74, g: 144, b: 217 },
                { r: 230, g: 57, b: 70 },
            ],
            background_color: { r: 18, g: 52, b: 86 },
            enable_safety_checker: false,
        });
    });

    it('3-digit shorthand and a missing "#" are accepted', () => {
        const out = falRecraftV4Manifest.requestTransformer(req({
            providerOptions: { colors: 'f00', backgroundColor: '0f0' },
        }));
        expect(out.body).toMatchObject({
            colors: [{ r: 255, g: 0, b: 0 }],
            background_color: { r: 0, g: 255, b: 0 },
        });
    });

    it('whitespace-only color fields count as blank and are omitted', () => {
        const out = falRecraftV4Manifest.requestTransformer(req({
            providerOptions: { colors: '  ,  ', backgroundColor: '   ' },
        }));
        expect('colors' in out.body).toBe(false);
        expect('background_color' in out.body).toBe(false);
    });

    it('a malformed color fails LOUDLY, naming the setting — never sent raw, never silently dropped', () => {
        expect(() => falRecraftV4Manifest.requestTransformer(req({
            providerOptions: { colors: 'red' },
        }))).toThrow(/Preferred colors/);
        expect(() => falRecraftV4Manifest.requestTransformer(req({
            providerOptions: { backgroundColor: '#12345' },
        }))).toThrow(/Background color/);
    });
});
