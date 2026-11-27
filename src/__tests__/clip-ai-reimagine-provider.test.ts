/* t_f2fe16b9: Restyle/Reimagine's video-to-video filter dropped comfyui-ltx entirely, leaving
   only the paid Luma option. pickReimagineProvider() is the fix: the GPU is a first-class, $0
   pick for this capability, and — house law — a GPU-down state must say so, never quietly
   fall back to a paid engine. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let cfg: Record<string, unknown> = {};
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => cfg }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: async () => undefined }));
vi.mock('@/lib/media-url-cache', () => ({ resolveMediaUrl: async () => 'blob:resolved' }));
vi.mock('@/stores/project-store', () => ({ useProjectStore: { getState: () => ({ project: { id: 'p1' } }) } }));
vi.mock('./ltx-persist', () => ({ rememberPathKey: () => {} }));

const GPU = { id: 'comfyui-ltx', name: 'LTX · your GPU', desc: '', capabilities: ['text-to-video', 'image-to-video', 'video-to-video'], available: true };
const LUMA = { id: 'fal-luma-modify', name: 'Luma Modify', desc: '', capabilities: ['video-to-video'], available: true };

describe('pickReimagineProvider (video-to-video)', () => {
    beforeEach(() => { cfg = {}; vi.resetModules(); });

    it('offers the GPU by default when it is connected (no explicit pick)', async () => {
        const { pickReimagineProvider } = await import('@/components/vpb/ltx/clip-ai');
        const av = { videoProviders: [GPU, LUMA], video: new Set<string>(), videoUpscale: false, lipsync: new Set<string>() };
        const { provider, downReason } = pickReimagineProvider(av);
        expect(provider?.id).toBe('comfyui-ltx');
        expect(downReason).toBeUndefined();
    });

    it('offers the GPU when the user explicitly picked it', async () => {
        cfg = { videoProvider: 'comfyui-ltx' };
        const { pickReimagineProvider } = await import('@/components/vpb/ltx/clip-ai');
        const av = { videoProviders: [GPU, LUMA], video: new Set<string>(), videoUpscale: false, lipsync: new Set<string>() };
        const { provider } = pickReimagineProvider(av);
        expect(provider?.id).toBe('comfyui-ltx');
    });

    it('does NOT silently fall back to a paid engine when the GPU is down and is the default', async () => {
        const { pickReimagineProvider } = await import('@/components/vpb/ltx/clip-ai');
        const av = { videoProviders: [{ ...GPU, available: false }, LUMA], video: new Set<string>(), videoUpscale: false, lipsync: new Set<string>() };
        const { provider, downReason } = pickReimagineProvider(av);
        expect(provider).toBeNull();
        expect(downReason).toMatch(/GPU/);
    });

    it('does NOT silently fall back when the GPU is the explicit pick but is down', async () => {
        cfg = { videoProvider: 'comfyui-ltx' };
        const { pickReimagineProvider } = await import('@/components/vpb/ltx/clip-ai');
        const av = { videoProviders: [{ ...GPU, available: false }, LUMA], video: new Set<string>(), videoUpscale: false, lipsync: new Set<string>() };
        const { provider, downReason } = pickReimagineProvider(av);
        expect(provider).toBeNull();
        expect(downReason).toMatch(/GPU/);
    });

    it('honours an explicit non-GPU pick even when the GPU is connected', async () => {
        cfg = { videoProvider: 'fal-luma-modify' };
        const { pickReimagineProvider } = await import('@/components/vpb/ltx/clip-ai');
        const av = { videoProviders: [GPU, LUMA], video: new Set<string>(), videoUpscale: false, lipsync: new Set<string>() };
        const { provider } = pickReimagineProvider(av);
        expect(provider?.id).toBe('fal-luma-modify');
    });

    it('falls back to a paid engine only when the GPU is unavailable AND is not listed at all', async () => {
        const { pickReimagineProvider } = await import('@/components/vpb/ltx/clip-ai');
        const av = { videoProviders: [LUMA], video: new Set<string>(), videoUpscale: false, lipsync: new Set<string>() };
        const { provider, downReason } = pickReimagineProvider(av);
        expect(provider?.id).toBe('fal-luma-modify');
        expect(downReason).toBeUndefined();
    });
});
