import { describe, it, expect, vi, beforeEach } from 'vitest';
import { IMAGE_PROVIDERS } from '@/lib/ai/image-router';
import type { ImageRequest } from '@/lib/ai/image-router';

describe('fal-nano-banana URL verification (Finding 13)', () => {
    beforeEach(() => {
        global.fetch = vi.fn();
    });

    // BRIDGE-S3 (2026-11-06): the legacy 'fal-nano-banana' entry's character-composite
    // duplicate was deleted — that capability is now owned solely by the proven bridge
    // manifest @/lib/studio-bridge/manifests/fal-nano-banana.ts. This entry only
    // remains reachable for plain text-to-image (no keyBag / tests).
    it('no longer declares character-composite (owned by the bridge manifest)', () => {
        const provider = IMAGE_PROVIDERS['fal-nano-banana'];
        expect(provider).toBeDefined();
        expect(provider.capabilities).toEqual(['text-to-image']);
    });

    it('constructs correct Nano Banana text-to-image endpoint for fal.ai provider', async () => {
        const provider = IMAGE_PROVIDERS['fal-nano-banana'];
        const req: ImageRequest = {
            capability: 'text-to-image',
            prompt: 'Test t2i',
            aspectRatio: '16:9',
        };

        (global.fetch as any).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ images: [{ url: 'http://example.com/test.png' }] }),
        });
        (global.fetch as any).mockResolvedValueOnce({
            arrayBuffer: async () => new ArrayBuffer(0),
        });

        const keyBag = { FAL_KEY: 'test_key' };
        await provider.execute!(req, keyBag as any);

        const t2iFetchCall = (global.fetch as any).mock.calls[0];
        expect(t2iFetchCall[0]).toContain('nano-banana-pro');
        expect(t2iFetchCall[0]).not.toContain('/edit');
        expect(t2iFetchCall[0]).not.toContain('gemini-3-pro-image-preview');
    });
});
