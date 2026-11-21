/** Maya test hole #13: Story Bible pictures use the model the director chose — not a hard-wired Nano Banana 2. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let picked: { providerId: string; modelId: string } | undefined;
vi.mock('@/lib/image-make', () => ({ pickedImageEngine: () => picked }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ googleKey: 'g', falKey: 'f' }), getUserApiKey: () => '' }));

import { bibleImageProvider } from '@/lib/bible-picture';

describe('bibleImageProvider follows the Model menu', () => {
    beforeEach(() => { picked = undefined; });
    it('Nano Banana Pro (Direct · Google) chosen → Gemini 3 Pro, not Nano Banana 2', () => {
        picked = { providerId: 'nano-banana', modelId: 'gemini-3-pro-image' };
        expect(bibleImageProvider()).toEqual({ providerId: 'nano-banana', modelId: 'gemini-3-pro-image' });
    });
    it('Nano Banana Pro via fal chosen → fal', () => {
        picked = { providerId: 'fal-nano-banana', modelId: 'fal-ai/nano-banana-pro' };
        expect(bibleImageProvider()?.providerId).toBe('fal-nano-banana');
    });
    it('nothing chosen → null (BRIDGE-S3: let the Studio Bridge decide by the whole key bag)', () => {
        expect(bibleImageProvider()).toBeNull();
    });
});
