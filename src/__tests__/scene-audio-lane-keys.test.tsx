// @vitest-environment jsdom
/* BRIDGE-S1c (t_8507ee99): SceneAudioLane's route-sfx calls (ambient + soundtrack) must send the
   user's WHOLE key bag (getProviderConfig()), not a hand-picked elevenlabs/stability/fal subset —
   a fal-only or Google-only user used to get nothing. Asserts a key NOT in the old hand-picked
   list (googleKey) rides along now. */
import React from 'react';
import { describe, it, expect, vi, beforeAll, afterEach, beforeEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let cfg: Record<string, unknown> = {};
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => cfg }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/hooks/use-app-toast', () => ({ useToast: () => () => {} }));

let host: HTMLDivElement;
let root: Root;

beforeAll(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
});

afterEach(() => {
    act(() => { root?.unmount(); });
});

describe('SceneAudioLane — route-sfx providerKeys (BRIDGE-S1c)', () => {
    beforeEach(() => {
        cfg = { googleKey: 'g-key-1', elevenlabsKey: 'el-1' };
        vi.resetModules();
    });

    it('ambient Gen sends the whole key bag, including googleKey (not in the old hand-picked list)', async () => {
        const { default: SceneAudioLane } = await import('@/components/vpb/SceneAudioLane');
        let sentBody: Record<string, unknown> | null = null;
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
            sentBody = JSON.parse(init.body as string);
            return { ok: true, json: async () => ({ audioUrl: 'blob:x' }) };
        }));
        const scene = { id: 's1', ambientAudioPrompt: 'busy kitchen' } as unknown as import('@/lib/types').StoryScene;

        root = createRoot(host);
        act(() => { root.render(<SceneAudioLane scene={scene} onUpdateScene={() => {}} />); });

        const genBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Gen') as HTMLButtonElement;
        expect(genBtn, 'Gen button must exist').toBeTruthy();
        await act(async () => { genBtn.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        await act(async () => { await Promise.resolve(); await Promise.resolve(); });

        expect(sentBody).not.toBeNull();
        const sent = sentBody as unknown as { providerKeys: Record<string, unknown> };
        expect(sent.providerKeys.googleKey).toBe('g-key-1');
        expect(sent.providerKeys.elevenlabsKey).toBe('el-1');
    });
});
