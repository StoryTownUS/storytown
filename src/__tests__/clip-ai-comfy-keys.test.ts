/* URGENT fix (t_8fa4baf5): providerKeys() in clip-ai.ts must forward comfyUrl/comfyToken/
   comfyEnabled to /api/capabilities, or key-bag.ts never sets COMFYUI_URL and "LTX 2.5 ·
   your GPU" (comfyui-ltx) always reports unavailable — "Make it" stops at once.

   BRIDGE-S1c (t_8507ee99): providerKeys() now forwards the user's WHOLE key bag
   (getProviderConfig()) instead of a hand-picked field list, so fal-only/Google-only
   users aren't silently dropped from voice/SFX/video. comfyUrl/comfyToken/comfyEnabled
   ride along as plain passthrough fields of that same object — no more string-coercion
   special-casing of comfyEnabled here. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let cfg: Record<string, unknown> = {};
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => cfg }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: async () => undefined }));
vi.mock('@/lib/media-url-cache', () => ({ resolveMediaUrl: async () => 'blob:resolved' }));
vi.mock('@/stores/project-store', () => ({ useProjectStore: { getState: () => ({ project: { id: 'p1' } }) } }));
vi.mock('./ltx-persist', () => ({ rememberPathKey: () => {} }));

describe('clip-ai providerKeys() — GPU LTX (comfyui-ltx) availability', () => {
    beforeEach(() => { cfg = {}; vi.resetModules(); });

    it('sends comfyUrl + comfyToken + comfyEnabled to /api/capabilities so key-bag.ts can set COMFYUI_URL', async () => {
        cfg = { comfyUrl: 'https://box.ts.net', comfyToken: 'tok', comfyEnabled: true };
        let sentBody: Record<string, unknown> | null = null;
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
            sentBody = JSON.parse(init.body as string);
            return { ok: true, json: async () => ({ videoProviders: [], available: {} }) };
        }));
        const { getClipToolAvailability } = await import('@/components/vpb/ltx/clip-ai');
        await getClipToolAvailability();
        const sent = sentBody as unknown as { providerKeys: Record<string, unknown> };
        expect(sent.providerKeys.comfyUrl).toBe('https://box.ts.net');
        expect(sent.providerKeys.comfyToken).toBe('tok');
        expect(sent.providerKeys.comfyEnabled).toBe(true);
    });

    it('carries comfyEnabled: false through when the Local toggle is off', async () => {
        cfg = { comfyUrl: 'https://box.ts.net', comfyEnabled: false };
        let sentBody: Record<string, unknown> | null = null;
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
            sentBody = JSON.parse(init.body as string);
            return { ok: true, json: async () => ({ videoProviders: [], available: {} }) };
        }));
        const { getClipToolAvailability } = await import('@/components/vpb/ltx/clip-ai');
        await getClipToolAvailability();
        const sent = sentBody as unknown as { providerKeys: Record<string, unknown> };
        expect(sent.providerKeys.comfyEnabled).toBe(false);
        expect(sent.providerKeys.comfyUrl).toBe('https://box.ts.net');
    });

    it('BRIDGE-S1c: forwards a key that is NOT in the old hand-picked list (openrouterKey was NOT previously sent by clip-ai providerKeys; now the whole bag goes)', async () => {
        cfg = { openrouterKey: 'or-key-123' };
        let sentBody: Record<string, unknown> | null = null;
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
            sentBody = JSON.parse(init.body as string);
            return { ok: true, json: async () => ({ videoProviders: [], available: {} }) };
        }));
        const { getClipToolAvailability } = await import('@/components/vpb/ltx/clip-ai');
        await getClipToolAvailability();
        const sent = sentBody as unknown as { providerKeys: Record<string, unknown> };
        expect(sent.providerKeys.openrouterKey).toBe('or-key-123');
    });
});
