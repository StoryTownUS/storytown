/* Maya test #42: the Storyboard sent only the provider, so Google's "Nano Banana Pro" pick ran
   Nano Banana 2. pickedModelOptions is the ONE rule (image tool + Storyboard) that carries the model. */
import { describe, it, expect } from 'vitest';
import { pickedModelOptions } from '@/lib/picture-settings';

describe('pickedModelOptions', () => {
    it('carries the exact Google Pro model id', () => {
        const o = pickedModelOptions({ providerId: 'nano-banana', modelId: 'gemini-3-pro-image' });
        expect(o?.model).toBe('gemini-3-pro-image');
    });
    it('Nano Banana 2 and Pro send different models', () => {
        const two = pickedModelOptions({ providerId: 'nano-banana', modelId: 'gemini-3.1-flash-image' });
        const pro = pickedModelOptions({ providerId: 'nano-banana', modelId: 'gemini-3-pro-image' });
        expect(two?.model).not.toBe(pro?.model);
    });
    it('no pick → nothing added', () => {
        expect(pickedModelOptions(undefined)).toBeUndefined();
    });
});
