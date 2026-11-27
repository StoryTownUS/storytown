import { describe, it, expect, afterAll } from 'vitest';
import { PICTURE_SPECS, pictureValuesToSend, pictureApiFields, pictureRefusal } from '@/lib/picture-settings';

// Temporary specs for the refusal branches Kontext can't reach (choice / info); removed afterwards.
afterAll(() => {
    delete PICTURE_SPECS['test-choice'];
    delete PICTURE_SPECS['test-info'];
});

const specs = Object.values(PICTURE_SPECS);

describe('picture-settings shape — every spec in PICTURE_SPECS is well-formed', () => {
    it('has at least the Kontext spec', () => {
        expect(PICTURE_SPECS['fal-flux-kontext']).toBeDefined();
        expect(specs.length).toBeGreaterThanOrEqual(1);
    });

    it.each(specs.map((s) => [s.providerId, s] as const))('%s — source URL, unique keys, valid defaults', (_name, spec) => {
        expect(spec.source).toMatch(/^https?:\/\//);
        const seen = new Set<string>();
        for (const f of spec.fields) {
            expect(seen.has(f.key)).toBe(false);
            seen.add(f.key);
            if (f.kind === 'info') {
                expect(f.text.length).toBeGreaterThan(0);
                expect(Object.hasOwn(f, 'sendAs')).toBe(false); // info fields are NEVER sent
            } else {
                expect(f.sendAs.length).toBeGreaterThan(0);
                if (f.kind === 'slider') {
                    expect(f.def).toBeGreaterThanOrEqual(f.min);
                    expect(f.def).toBeLessThanOrEqual(f.max);
                    expect(f.step).toBeGreaterThan(0);
                } else if (f.kind === 'choice') {
                    expect(f.options.length).toBeGreaterThan(0);
                    expect(f.options.some((o) => o.value === f.def)).toBe(true);
                } else if (f.kind === 'onoff') {
                    expect(typeof f.def).toBe('boolean');
                } else {
                    expect(typeof f.def).toBe('string'); // text
                }
            }
        }
    });
});

describe('Kontext — nothing is left to a hidden maker default', () => {
    it('with nothing chosen, sends exactly the maker defaults', () => {
        expect(pictureValuesToSend('fal-flux-kontext', undefined)).toEqual({ promptStrength: 3.5, promptRewrite: false });
        expect(pictureApiFields('fal-flux-kontext', undefined)).toEqual({ guidance_scale: 3.5, enhance_prompt: false });
    });

    it("the person's valid choice wins; an invalid one falls back to the maker's default", () => {
        expect(pictureApiFields('fal-flux-kontext', { promptStrength: 7, promptRewrite: true })).toEqual({ guidance_scale: 7, enhance_prompt: true });
        expect(pictureValuesToSend('fal-flux-kontext', { promptStrength: 999, foo: 'bar' })).toEqual({ promptStrength: 3.5, promptRewrite: false });
    });

    it('a model without a spec sends nothing (null)', () => {
        expect(pictureValuesToSend('no-such-model')).toBeNull();
        expect(pictureApiFields('no-such-model')).toBeNull();
    });
});

describe('pictureRefusal — loud plain-words reasons', () => {
    it('slider out of range', () => {
        expect(pictureRefusal('FLUX.1 Kontext [pro]', 'fal-flux-kontext', { promptStrength: 30 })).toMatch(/goes from 1 to 20/);
    });

    it('unknown key lists what the model has', () => {
        expect(pictureRefusal('FLUX.1 Kontext [pro]', 'fal-flux-kontext', { foo: 1 })).toMatch(/has no 'foo' setting/);
        expect(pictureRefusal('FLUX.1 Kontext [pro]', 'fal-flux-kontext', { foo: 1 })).toMatch(/Prompt strength, Prompt rewrite/);
    });

    it('wrong type', () => {
        expect(pictureRefusal('FLUX.1 Kontext [pro]', 'fal-flux-kontext', { promptRewrite: 'yes' })).toMatch(/expects On or Off/);
        expect(pictureRefusal('FLUX.1 Kontext [pro]', 'fal-flux-kontext', { promptStrength: 'high' })).toMatch(/expects a number/);
    });

    it('a choice must be one of the options (listed by label)', () => {
        PICTURE_SPECS['test-choice'] = {
            providerId: 'test-choice',
            source: 'https://example.com/api',
            fields: [{ kind: 'choice', key: 'size', label: 'Size', sendAs: 'size', options: [{ value: '1k', label: 'Standard' }, { value: '4k', label: 'Ultra' }], def: '1k' }],
        };
        expect(pictureRefusal('Test Model', 'test-choice', { size: 'huge' })).toMatch(/must be one of: Standard, Ultra/);
    });

    it('an info field cannot be changed', () => {
        PICTURE_SPECS['test-info'] = {
            providerId: 'test-info',
            source: 'https://example.com/api',
            fields: [{ kind: 'info', key: 'license', label: 'License', text: 'commercial' }],
        };
        expect(pictureRefusal('TI', 'test-info', { license: 'other' })).toMatch(/can't be changed/);
    });

    it('null when the values are fine — or when nothing was given', () => {
        expect(pictureRefusal('FLUX.1 Kontext [pro]', 'fal-flux-kontext', { promptStrength: 6, promptRewrite: true })).toBeNull();
        expect(pictureRefusal('FLUX.1 Kontext [pro]', 'fal-flux-kontext', {})).toBeNull();
        expect(pictureRefusal('FLUX.1 Kontext [pro]', 'fal-flux-kontext', undefined)).toBeNull();
    });
});
