// @vitest-environment jsdom
/* BRIDGE-S1c (t_8507ee99): useVideoGeneration's /api/generate-video call must send
   providerKeys: getProviderConfig() (the whole key bag) ALONGSIDE the existing
   ltxApiKey/userApiKey fields (kept — the server route still reads them), so a
   fal-only or Google-only user's other keys (e.g. openrouterKey) still reach the
   server for this call too. */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { useVideoGeneration } from '@/hooks/vpb-video-generation';
import type { ShotImageState, ShotVideoState } from '@/lib/imageTypes';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let cfg: Record<string, unknown> = {};
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => cfg }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/lib/fetchAI', () => ({ recordUsageFromResponse: () => {} }));
vi.mock('@/lib/image-utils', () => ({ imageUrlToDataUrl: async () => 'data:image/png;base64,AAAA' }));
vi.mock('./use-auto-save', () => ({ autoSaveShotVideo: async () => {} }));
vi.mock('@/hooks/use-auto-save', () => ({ autoSaveShotVideo: async () => {} }));
// shot plan Step 9: no open warnings, no look (this test is about the keys; the store here is a stub)
vi.mock('@/components/coverage/shot-findings-now', () => ({ goAheadAnyway: async () => true }));
vi.mock('@/lib/shot-picture-check', () => ({ lookBeforeVideo: async () => null }));
vi.mock('@/lib/schema', () => ({ MediaKey: { editTakeVideo: () => 'k', shotVideo: () => 'k' } }));
vi.mock('@/stores/project-store', () => ({ useProjectStore: { getState: () => ({ project: { id: 'p1' } }) } }));

let host: HTMLDivElement;
let root: Root;

function Harness({ onReady }: { onReady: (fn: (i: number) => Promise<void>) => void }) {
    const videoStates: ShotVideoState[] = [{ shotRowId: 'r1', status: 'idle', error: null } as unknown as ShotVideoState];
    const { generateShotVideo } = useVideoGeneration({
        shotList: [{ id: 'r1', prompt: 'a shot', emotion: 'calm' } as unknown as import('@/lib/shot-display').ShotDisplayInput],
        platform: 'horizontal',
        isLocal: false,
        comfyProvider: undefined,
        shotStates: [{ image: { url: 'blob:fake' } } as unknown as ShotImageState],
        videoStates,
        setVideoStates: () => {},
        setGeneratingAllVideos: () => {},
    });
    onReady(generateShotVideo);
    return null;
}

beforeEach(() => {
    cfg = { googleKey: 'g-key', falKey: 'fal-key', openrouterKey: 'or-key-999' };
    host = document.createElement('div');
    document.body.appendChild(host);
});

afterEach(() => {
    act(() => { root?.unmount(); });
    host.remove();
    vi.unstubAllGlobals();
});

describe('useVideoGeneration — /api/generate-video providerKeys (BRIDGE-S1c → S5d)', () => {
    it('sends providerKeys: getProviderConfig() and NO hand-picked ltxApiKey/userApiKey or key-box engine pick', async () => {
        let sentBody: Record<string, unknown> | null = null;
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            if (url === '/api/generate-video') {
                sentBody = JSON.parse(init!.body as string);
                return { ok: true, json: async () => ({ videoUrl: 'data:video/mp4;base64,AAAA' }) };
            }
            return { ok: true, blob: async () => new Blob(['x']), json: async () => ({}) };
        }));

        let gen: ((i: number) => Promise<void>) | null = null;
        root = createRoot(host);
        act(() => { root.render(<Harness onReady={(fn) => { gen = fn; }} />); });

        await act(async () => { await gen!(0); });

        expect(sentBody).not.toBeNull();
        const sent = sentBody as unknown as { providerKeys: Record<string, unknown>; ltxApiKey?: string; userApiKey?: string; provider?: string };
        // BRIDGE-S5d: the hand-picked pair is gone — the whole bag carries every key.
        expect(sent.ltxApiKey).toBeUndefined();
        expect(sent.userApiKey).toBeUndefined();
        expect(sent.providerKeys).toMatchObject({ googleKey: 'g-key', falKey: 'fal-key', openrouterKey: 'or-key-999' });
        // No engine chosen from which key boxes are filled (was: Google key → 'veo'). VIDEO-GRID (2026-11-11): the
        // engine is THE video decider's cell, named before the run — the send carries that cell's door + model.
        expect(sent.provider).toBeTruthy();
        expect(sent.provider).not.toBe('veo');
        expect((sent as { modelId?: string }).modelId).toBeTruthy();
    });
});
