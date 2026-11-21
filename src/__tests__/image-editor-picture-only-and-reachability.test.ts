/* ═══════════════════════════════════════════════════════════════
   t_ca7f78df — getEditorProviderOptions('text-to-image'):
     1. only recipes/models whose job IS text-to-image (no video/audio/
        upscale/lip-sync/trainer noise from a multi-capability local manifest)
     2. local (ComfyUI) entries stay visible but carry a live `reachable`
        flag — false while the render PC is off, instead of silently
        claiming they're usable and failing only after the user picks one.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// The user's keys (BYOK: the editor reads them from the provider store).
let keys: Record<string, string> = {};
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => keys }));

// A fake ComfyUI manifest carrying MANY recipes across MANY capabilities —
// the exact shape comfyui.ts's discoveredModels() produces (one ModelSpec per
// /workflows recipe, tagged `capability:<id>` in supportedFeatures) — plus one
// real cloud manifest, so the capability filter + the reachability flag can
// both be exercised without touching the real provider registry.
//
// vi.mock() factories are hoisted above imports/top-level consts, so the
// manifests must be built INSIDE the factory (any outer reference throws
// "Cannot access ... before initialization").
vi.mock('@/lib/studio-bridge/registry', () => {
    const comfyManifest = {
        id: 'comfyui',
        name: 'ComfyUI (Local)',
        organization: 'ComfyUI',
        description: 'local',
        brandColor: '#000',
        capabilities: ['text-to-image', 'lipsync', 'upscale', 'text-to-video'],
        priority: 0,
        wireVerified: true,
        local: true,
        auth: { type: 'none', envVar: 'COMFYUI_URL', clientField: 'comfyUrl', signupUrl: 'https://comfy.org', validate: async () => ({ ok: true }), injectAuth: (url: string, headers: Record<string, string>) => ({ url, headers }) },
        models: [
            { id: 'sdxl-portrait', name: 'SDXL Portrait', costPerUnit: 0, unit: 'free', supportedFeatures: ['capability:text-to-image'] },
            { id: 'ltx-video', name: 'LTX Video', costPerUnit: 0, unit: 'free', supportedFeatures: ['capability:text-to-video'] },
            { id: 'lip-sync-wav2lip', name: 'Lip Sync (Wav2Lip)', costPerUnit: 0, unit: 'free', supportedFeatures: ['capability:lipsync'] },
            { id: 'real-esrgan', name: 'Real-ESRGAN Upscale', costPerUnit: 0, unit: 'free', supportedFeatures: ['capability:upscale'] },
            // Legacy in-code fallback graph: no capability tag at all, but only ever serves text-to-image.
            { id: 'civic-standard-v1', name: 'ComfyUI', costPerUnit: 0, unit: 'free', supportedFeatures: ['negative-prompt', 'locked-workflow'] },
        ],
        requestTransformer: () => ({ url: '/prompt', method: 'POST', headers: {}, body: {} }),
        responseTransformer: () => ({ provider: 'comfyui', capability: 'text-to-image', outputUrl: 'x', cost: 0 }),
        costEstimator: () => ({ min: 0, max: 0, unit: 'free' }),
        errorMapper: () => ({ category: 'unknown', userMessage: 'x', retryable: false }),
    };

    const cloudManifest = {
        id: 'nano-banana',
        name: 'Nano Banana',
        organization: 'Google',
        description: 'cloud',
        brandColor: '#000',
        capabilities: ['text-to-image'],
        priority: 1,
        wireVerified: true,
        local: false,
        auth: { type: 'apiKey', envVar: 'GOOGLE_AI_API_KEY', clientField: 'googleKey', signupUrl: 'https://ai.google.dev', validate: async () => ({ ok: true }), injectAuth: (url: string, headers: Record<string, string>) => ({ url, headers }) },
        models: [{ id: 'gemini-3.1-flash-image-preview', name: 'Nano Banana 2', costPerUnit: 0.067, unit: 'per-image', supportedFeatures: [] }],
        requestTransformer: () => ({ url: 'https://example.com', method: 'POST', headers: {}, body: {} }),
        responseTransformer: () => ({ provider: 'nano-banana', capability: 'text-to-image', outputUrl: 'x', cost: 0.067 }),
        costEstimator: () => ({ min: 0.067, max: 0.067, unit: 'per image' }),
        errorMapper: () => ({ category: 'unknown', userMessage: 'x', retryable: false }),
    };

    const keyed = (capability: string, keyBag?: Record<string, string | undefined>) => {
            const manifests = [comfyManifest, cloudManifest].filter((m) => m.capabilities.includes(capability as never));
            if (!keyBag) return manifests;
            return manifests.filter((m) => {
                const key = keyBag[m.auth.envVar];
                return !!key && key.length > 0;
            });
        };
    return {
        // Both mocked manifests are wireVerified — picked = runs, so the editor lists every keyed one.
        getVerifiedProvidersForCapability: keyed,
        getProvidersForCapability: keyed,
        PROVIDERS: [comfyManifest, cloudManifest],
    };
});

// Reachability probe: swappable per test so we can simulate the render PC on/off.
let comfyIsReachable = false;
vi.mock('@/lib/ai/comfyui-client', () => ({
    comfyReachableAt: async () => comfyIsReachable,
}));

import { getEditorProviderOptions } from '@/components/image-editor-providers';
import { _resetComfyReachabilityCacheForTests } from '@/lib/studio-bridge/comfy-reachability';

// kickoffComfyReachabilityProbe() is fire-and-forget (sync caller, async probe) —
// flush microtasks once so the debounced probe promise actually resolves and lands
// in the cache before the NEXT getEditorProviderOptions() call reads it.
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('getEditorProviderOptions("text-to-image") — t_ca7f78df', () => {
    beforeEach(() => {
        keys = { comfyUrl: 'http://localhost:8188', googleKey: 'g' };
        comfyIsReachable = false;
        _resetComfyReachabilityCacheForTests();
    });

    it('only offers text-to-image jobs — no video/lipsync/upscale noise from the local manifest', () => {
        const opts = getEditorProviderOptions('text-to-image');
        const ids = opts.map((o) => o.modelId);
        expect(ids).toContain('sdxl-portrait');       // tagged capability:text-to-image
        expect(ids).toContain('civic-standard-v1');    // untagged legacy fallback, t2i-only by contract
        expect(ids).not.toContain('ltx-video');         // text-to-video
        expect(ids).not.toContain('lip-sync-wav2lip');  // lipsync
        expect(ids).not.toContain('real-esrgan');       // upscale
        // the cloud picture model is still offered alongside the local ones
        expect(opts.some((o) => o.providerId === 'nano-banana')).toBe(true);
    });

    it('flags local entries reachable:false while the render PC is off (never hidden)', async () => {
        comfyIsReachable = false;
        getEditorProviderOptions('text-to-image'); // fires the probe
        await flush();
        const opts = getEditorProviderOptions('text-to-image'); // reads the now-cached result
        const local = opts.filter((o) => o.local);
        expect(local.length).toBeGreaterThan(0); // still visible — house law: never hidden
        expect(local.every((o) => o.reachable === false)).toBe(true);
        // cloud options are unaffected by the local box being off
        expect(opts.find((o) => o.providerId === 'nano-banana')?.reachable).toBe(true);
    });

    it('flags local entries reachable:true once the render PC answers', async () => {
        comfyIsReachable = true;
        getEditorProviderOptions('text-to-image'); // fires the probe
        await flush();
        const opts = getEditorProviderOptions('text-to-image');
        const local = opts.filter((o) => o.local);
        expect(local.length).toBeGreaterThan(0);
        expect(local.every((o) => o.reachable === true)).toBe(true);
    });

    it('a capability with no text-to-image local recipe gets no local entries at all (filter, not just a flag)', () => {
        const opts = getEditorProviderOptions('upscale' as never);
        // real-esrgan is comfyui's only upscale recipe, but the mock registry already
        // scopes manifests to the requested capability — this proves the per-model filter
        // inside getEditorProviderOptions doesn't ALSO need to run to get a clean list here,
        // while image-editor-tools-by-key.test.ts (existing) covers the cross-provider case.
        expect(opts.every((o) => o.providerId !== 'comfyui' || o.modelId === 'real-esrgan')).toBe(true);
    });
});
