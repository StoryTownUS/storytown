import { describe, it, expect, vi, beforeEach } from 'vitest';

// The user's keys, swapped per test (BYOK: the editor reads them from the provider store).
let keys: Record<string, string> = {};
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => keys }));

import { getEditorProviderOptions, keysThatUnlock, needsKeyChip, missingKeyLine } from '@/components/image-editor-providers';

// one entry per provider (a provider can list several models, e.g. Nano Banana 2 + Pro under Google)
const ids = (cap: Parameters<typeof getEditorProviderOptions>[0]) => [...new Set(getEditorProviderOptions(cap).map((o) => o.providerId))];

describe('image editor — each tool offers only what the user\u2019s keys can really do (v1.22)', () => {
    beforeEach(() => { keys = {}; });

    it('Google only: Change + Relight work through Gemini; Remove BG and Upscale say which key they need', () => {
        keys = { googleKey: 'g' };
        expect(ids('relight')).toEqual(['nano-banana', 'google-nano-banana-21']);
        expect(ids('instruct-edit')).toEqual(['nano-banana', 'google-nano-banana-21']);
        expect(ids('remove-background')).toEqual([]);
        expect(ids('upscale')).toEqual([]);
        expect(needsKeyChip('remove-background')).toBe('Needs a fal.ai key');
        expect(missingKeyLine('remove-background', 'Remove BG'))
            .toBe('Remove BG needs a fal.ai key. Google can\u2019t do this one. Add it in Settings \u2192 API keys.');
        expect(missingKeyLine('upscale', 'Upscale')).toContain('Google can\u2019t do this one');
    });

    it('fal only: Remove BG offers BiRefNet and Bria; Relight has no fal provider (IC-Light deregistered, t_fae58bc1); Change offers Nano Banana (via fal) + Kontext + Seedream', () => {
        keys = { falKey: 'f' };
        expect(ids('remove-background')).toEqual(['fal-birefnet', 'fal-bria-rmbg']);
        expect(ids('relight')).toEqual([]);
        expect(ids('instruct-edit')).toEqual(['fal-nano-banana', 'fal-flux-kontext', 'fal-seedream-edit', 'fal-gpt-image']); // GPT Image on fal: untested → last
    });

    it('both keys: Google first for Change/Relight; Face shows only the face tool (no relight/edit models leak in)', () => {
        keys = { googleKey: 'g', falKey: 'f' };
        expect(ids('relight')).toEqual(['nano-banana', 'google-nano-banana-21']);
        expect(ids('instruct-edit')).toEqual(['nano-banana', 'google-nano-banana-21', 'fal-nano-banana', 'fal-flux-kontext', 'fal-seedream-edit', 'fal-gpt-image']);
        expect(ids('image-edit')).toEqual(['fal-face-enhance', 'fal-codeformer']);
    });

    it('no keys: the line names every provider that would unlock the tool, and never mentions a key you have', () => {
        expect(keysThatUnlock('relight')).toEqual(['Google']);
        expect(missingKeyLine('relight', 'Relight')).toBe('Relight needs a Google key. Add it in Settings \u2192 API keys.');
    });
});
