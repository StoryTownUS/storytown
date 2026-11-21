import { describe, it, expect } from 'vitest';
import { pictureSpec, pictureValuesToSend, pictureApiFields, pictureRefusal } from '@/lib/picture-settings';
import { falSeedreamEditManifest } from '@/lib/studio-bridge/manifests/fal-seedream-edit';

type TransformReq = Parameters<typeof falSeedreamEditManifest.requestTransformer>[0];

function req(overrides: Partial<Record<string, unknown>> = {}): TransformReq {
    return {
        capability: 'instruct-edit',
        prompt: 'recolor the coat to crimson',
        aspectRatio: '2:1',
        image: 'data:image/png;base64,AAAA',
        providerOptions: {},
        ...overrides,
    } as unknown as TransformReq;
}

describe('fal-seedream-edit spec — registered and sourced from the maker', () => {
    it('is registered under its Studio-Bridge provider id', () => {
        expect(pictureSpec('fal-seedream-edit')).not.toBeNull();
    });

    it('cites the maker API page as its source', () => {
        expect(pictureSpec('fal-seedream-edit')!.source).toBe('https://fal.ai/models/fal-ai/bytedance/seedream/v4/edit/api');
    });
});

describe('fal-seedream-edit — the spec carries every prompt-affecting setting', () => {
    it('exposes prompt rewrite (choice, no Off), safety checker (on/off) and seed (text)', () => {
        const spec = pictureSpec('fal-seedream-edit')!;
        const rewrite = spec.fields.find((f) => f.key === 'promptRewrite')!;
        expect(rewrite.kind).toBe('choice');
        if (rewrite.kind === 'choice') {
            expect(rewrite.sendAs).toBe('enhance_prompt_mode');
            expect(rewrite.options.map((o) => o.value)).toEqual(['fast', 'standard']); // NO 'off' value exists
            // Owner rule: when the maker offers no Off, default to the LEAST rewriting value.
            expect(rewrite.def).toBe('fast');
        }
        expect(spec.fields.some((f) => f.kind === 'info' && f.text.includes('there is no Off'))).toBe(true);
        const safety = spec.fields.find((f) => f.key === 'safetyChecker')!;
        expect(safety.kind).toBe('onoff');
        if (safety.kind === 'onoff') {
            expect(safety.sendAs).toBe('enable_safety_checker');
            expect(safety.def).toBe(true); // maker default
        }
        const seed = spec.fields.find((f) => f.key === 'seed')!;
        expect(seed.kind).toBe('text'); // integer with NO maker default — blank = random
        if (seed.kind === 'text') {
            expect(seed.sendAs).toBe('seed');
            expect(seed.def).toBe('');
        }
    });
});

describe('fal-seedream-edit — nothing is left to a hidden maker default', () => {
    it('with nothing chosen, sends the spec defaults (least rewriting, safety on, blank seed)', () => {
        expect(pictureValuesToSend('fal-seedream-edit', undefined)).toEqual({
            promptRewrite: 'fast',
            safetyChecker: true,
            seed: '',
        });
        expect(pictureApiFields('fal-seedream-edit', undefined)).toEqual({
            enhance_prompt_mode: 'fast',
            enable_safety_checker: true,
            seed: '',
        });
    });

    it("the person's valid choice wins", () => {
        expect(pictureApiFields('fal-seedream-edit', {
            promptRewrite: 'standard',
            safetyChecker: false,
            seed: '123',
        })).toEqual({
            enhance_prompt_mode: 'standard',
            enable_safety_checker: false,
            seed: '123',
        });
    });

    it('an invalid choice falls back to the default, never sent raw', () => {
        // enhance_prompt_mode only accepts 'fast' | 'standard'
        expect(pictureApiFields('fal-seedream-edit', { promptRewrite: 'off' })!.enhance_prompt_mode).toBe('fast');
        expect(pictureApiFields('fal-seedream-edit', { promptRewrite: 'balanced' })!.enhance_prompt_mode).toBe('fast');
        // onoff only accepts booleans
        expect(pictureApiFields('fal-seedream-edit', { safetyChecker: 'yes' })!.enable_safety_checker).toBe(true);
        // text only accepts strings
        expect(pictureApiFields('fal-seedream-edit', { seed: 123 })!.seed).toBe('');
    });

    it('the AD gets plain-words refusals for impossible values', () => {
        expect(pictureRefusal('Seedream 4.0 Edit', 'fal-seedream-edit', { promptRewrite: 'off' })).toContain('Prompt rewrite');
        expect(pictureRefusal('Seedream 4.0 Edit', 'fal-seedream-edit', { safetyChecker: 'maybe' })).toContain('Safety checker');
        expect(pictureRefusal('Seedream 4.0 Edit', 'fal-seedream-edit', { noSuchKnob: 1 })).toContain('noSuchKnob');
    });
});

describe('fal-seedream-edit manifest — requestTransformer sends the settings', () => {
    it('the maker defaults are sent explicitly, blank seed is omitted', () => {
        const out = falSeedreamEditManifest.requestTransformer(req());
        expect(out.url).toBe('https://fal.run/fal-ai/bytedance/seedream/v4/edit');
        expect(out.body).toMatchObject({
            enhance_prompt_mode: 'fast', // least rewriting, ALWAYS sent (no off exists)
            enable_safety_checker: true,
        });
        expect('seed' in out.body).toBe(false); // blank seed = maker's documented "random"
    });

    it('chosen settings override, and a filled seed is sent as a whole number', () => {
        const out = falSeedreamEditManifest.requestTransformer(req({
            providerOptions: { promptRewrite: 'standard', safetyChecker: false, seed: '42' },
        }));
        expect(out.body).toMatchObject({
            enhance_prompt_mode: 'standard',
            enable_safety_checker: false,
            seed: 42,
        });
    });

    it('a non-integer seed fails LOUDLY, not silently', () => {
        expect(() => falSeedreamEditManifest.requestTransformer(req({ providerOptions: { seed: 'abc' } })))
            .toThrow(/Seed/);
    });

    it('keeps the 2026-10-12 fix: image_size derives from aspectRatio, else auto (never square_hd silently)', () => {
        expect(falSeedreamEditManifest.requestTransformer(req()).body).toMatchObject({ image_size: 'auto' });
        expect(falSeedreamEditManifest.requestTransformer(req({ aspectRatio: '16:9' })).body)
            .toMatchObject({ image_size: 'landscape_16_9' });
    });

    it('an edit with no reference image fails LOUDLY', () => {
        expect(() => falSeedreamEditManifest.requestTransformer(req({ image: undefined })))
            .toThrow(/reference image/i);
    });
});
