// 2026-10-18: one picture request for the Image editor AND the AD (makePicture). Checks the request it sends.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/lib/fetchAI', () => ({ recordUsageFromResponse: vi.fn() }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'k' }) }));
vi.mock('@/components/image-editor-providers', () => ({
    getEditorProviderOptions: () => [{ providerId: 'nano-banana', modelId: 'gemini-3.1-flash-image-preview', modelName: 'Nano Banana 2', isDefault: true }],
    resolveEnginePick: (opts: unknown[]) => opts[0],
}));

import { makePicture } from '@/lib/image-make';

describe('makePicture', () => {
    let sent: { request: Record<string, unknown>; preferredProvider?: string } | null = null;
    beforeEach(() => {
        sent = null;
        globalThis.fetch = vi.fn(async (_u: unknown, init?: { body?: string }) => {
            sent = JSON.parse(init!.body!);
            return new Response(JSON.stringify({ outputUrl: 'https://x/y.png' }), { status: 200 });
        }) as unknown as typeof fetch;
    });
    it('sends the picked model, shape and resolution to the Studio Bridge', async () => {
        const r = await makePicture({ prompt: 'a lighthouse', aspectRatio: '16:9', resolution: '2K' });
        expect(r.url).toBe('https://x/y.png');
        expect(sent!.preferredProvider).toBe('nano-banana');
        expect(sent!.request).toMatchObject({ type: 'image', capability: 'text-to-image', prompt: 'a lighthouse', aspectRatio: '16:9', resolution: '2K', providerOptions: { model: 'gemini-3.1-flash-image-preview' } });
    });
    it('fails loudly when the bridge says no', async () => {
        globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ error: 'quota', friendly: 'Out of quota' }), { status: 429 })) as unknown as typeof fetch;
        await expect(makePicture({ prompt: 'x', resolution: '1K' })).rejects.toThrow('Out of quota');
    });
});
