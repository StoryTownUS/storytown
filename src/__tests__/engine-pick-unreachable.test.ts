/* Maya-test hole #6: with nothing picked, the four-walls job went to the local GPU (first option)
   while it was switched off — every wall failed. With no pick, a GPU flagged not-reachable is skipped;
   a real pick is still honoured (it fails loudly rather than being swapped). */
import { describe, it, expect } from 'vitest';
import { resolveEnginePick, type EditorProviderOption } from '@/components/image-editor-providers';

const opt = (providerId: string, modelId: string, extra: Partial<EditorProviderOption> = {}) =>
    ({ providerId, modelId, reachable: true, ...extra }) as EditorProviderOption;

const gpuOff = opt('comfyui', 'qwen-edit', { reachable: false });
const fal = opt('fal-nano-banana', 'fal-ai/nano-banana-pro/edit');

describe('resolveEnginePick — a switched-off GPU', () => {
    it('nothing picked → skips the unreachable GPU and takes the first model that can run', () => {
        expect(resolveEnginePick([gpuOff, fal], undefined)).toBe(fal);
    });
    it('nothing picked → an unreachable GPU marked default is still skipped', () => {
        expect(resolveEnginePick([{ ...gpuOff, isDefault: true } as EditorProviderOption, fal], undefined)?.providerId).toBe('fal-nano-banana');
    });
    it('the user picked the GPU → honoured, never swapped', () => {
        expect(resolveEnginePick([gpuOff, fal], 'comfyui|qwen-edit')).toBe(gpuOff);
    });
    it('only the GPU on offer → still returned (the caller then says it is not reachable)', () => {
        expect(resolveEnginePick([gpuOff], undefined)).toBe(gpuOff);
    });
});

describe('resolveEnginePick — Nano Banana Pro default (owner rule)', () => {
    const nb2 = opt('fal-nano-banana', 'fal-ai/nano-banana-2/edit', { isDefault: true, modelName: 'Nano Banana 2' });
    const nbPro = opt('google-ai', 'gemini-3-pro-image', { modelName: 'Nano Banana Pro' });

    it('options [NB2 isDefault, NB Pro], no pick → NB Pro', () => {
        expect(resolveEnginePick([nb2, nbPro], undefined)).toBe(nbPro);
    });

    it('same options, stored pick for NB2 → NB2 wins (stored pick honoured)', () => {
        expect(resolveEnginePick([nb2, nbPro], 'fal-nano-banana|fal-ai/nano-banana-2/edit')).toBe(nb2);
    });
});
