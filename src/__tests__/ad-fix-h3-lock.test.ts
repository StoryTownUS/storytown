/* LOCK — AD-FIX H3 (Klotho rerun 4, 2026-11-17).
     KR4-9  the AD chat's cards are per project: a take card (Keep · Retake · Remove from timeline) and an ask card
            carry their project id; project B's chat never shows project A's. ONE chat panel, its content per project.
     KR4-11 makeBiblePicture takes `size` like makeShotPicture (the same picture-cell size function): the card shows
            the real pixels, the run sends that size; a size the engine can't make → plain refusal before the card.
   No paid calls: the Bible picture's maker is a stubbed fetch. */

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Node's stub localStorage throws without --localstorage-file: a real in-memory one before the stores import.
vi.hoisted(() => {
    const m = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; },
    } });
});
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ falKey: 'f-key' }), getUserApiKey: () => undefined }));

import { useMakeBox, resultsOfProject } from '@/stores/make-box-store';
import { useADConversationStore, shownPending } from '@/stores/ad-conversation-store';
import { liveChatMedia } from '@/stores/ad-drawer-store';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { biblePictureSize } from '@/lib/image-tools/picture-cell';
import { useProjectStore } from '@/stores/project-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { useImageEngine } from '@/stores/image-engine-store';
import type { MakeResult } from '@/lib/make-box/make-run';

const take = (id: string): MakeResult => ({ id, mode: 'video', ok: true, take: 1, run: 1, runs: 1, line: 'Video · take 1' } as MakeResult);

describe('KR4-9 — the chat\'s cards belong to their project', () => {
    beforeEach(() => {
        useMakeBox.setState({ results: [] });
        useADConversationStore.setState({ activeProjectId: null, jobProjectId: null, pending: null });
    });
    it('a take card made in project A never shows in project B (and comes back in A)', () => {
        useADConversationStore.getState().syncProject('A');
        useMakeBox.getState().addResult(take('r1'));
        useMakeBox.getState().addResult(take('r2'));
        expect(useMakeBox.getState().results.map((r) => r.projectId)).toEqual(['A', 'A']);
        useADConversationStore.getState().syncProject('B');
        expect(resultsOfProject(useMakeBox.getState().results, 'B')).toEqual([]);
        expect(liveChatMedia().refs.filter((r) => 'resultId' in r)).toEqual([]);
        useADConversationStore.getState().syncProject('A');
        expect(resultsOfProject(useMakeBox.getState().results, 'A').map((r) => r.id)).toEqual(['r1', 'r2']);
    });
    it('a job running in A that asks while B is open: B never shows the ask card', () => {
        useADConversationStore.setState({ activeProjectId: 'B', jobProjectId: 'A' });
        useADConversationStore.getState().setPending({ call: { tool: 'makeSegment', args: {} }, prompt: 'Make shot 1A?' });
        expect(useADConversationStore.getState().pending?.projectId).toBe('A');
        expect(shownPending(useADConversationStore.getState())).toBeNull();
        useADConversationStore.setState({ activeProjectId: 'A' });
        expect(shownPending(useADConversationStore.getState())?.prompt).toBe('Make shot 1A?');
    });
    it('both doors that draw take cards read them per project', () => {
        for (const f of ['src/components/assistant-director/AssistantDirectorOverlay.tsx', 'src/components/assistant-director/ADTakesDrawer.tsx', 'src/stores/ad-drawer-store.ts']) {
            expect(readFileSync(f, 'utf8'), f).toMatch(/resultsOfProject\(/);
        }
        for (const f of ['src/lib/assistant-director/use-assistant-director.ts', 'src/components/assistant-director/AssistantDirectorBar.tsx']) {
            expect(readFileSync(f, 'utf8'), f).toMatch(/useADConversationStore\(shownPending\)/);
        }
    });
});

const NB2 = { providerId: 'fal-nano-banana', modelId: 'nano-banana-2', modelName: 'Nano Banana 2' };

describe('KR4-11 — makeBiblePicture takes a size (one size function)', () => {
    let sent: Record<string, unknown>[] = [];
    beforeEach(() => {
        sent = [];
        // a browser (the key check reads THIS browser's keys; no window = no keys)
        (globalThis as { window?: unknown }).window = Object.assign(new EventTarget(), { location: { pathname: '/bible', search: '' } });
        useImageEngine.getState().setEngine('text-to-image', 'fal-nano-banana|nano-banana-2');
        const st = useProjectStore.getState();
        st.newProject('Klotho Rerun 4');
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, bibleEntities: [{ id: 'conductor', name: 'CONDUCTOR', type: 'character', description: 'a tall man' }] } as never });
        useADSettingsStore.getState().setApprovalMode(String(p.id), 'manual');
        vi.stubGlobal('fetch', async (_u: string, init: { body: string }) => {
            sent.push(JSON.parse(init.body));
            return { ok: false, status: 500, json: async () => ({ error: 'test stop' }) };
        });
    });
    afterEach(() => { delete (globalThis as { window?: unknown }).window; });
    it('"smallest" → the card shows the real pixels of the portrait at 1K; the run sends that size', async () => {
        const fit = biblePictureSize(NB2, '3:4', 'smallest');
        expect('resolution' in fit && fit.resolution).toBe('1K');   // shape-not-resolution: the size setting itself, no film target
        const px = 'pixels' in fit ? fit.pixels : '';
        expect(px).toMatch(/^\d+×\d+$/);
        const card = await executeADTool({ tool: 'makeBiblePicture', args: { card: 'CONDUCTOR', size: 'smallest' } }, {});
        expect(card.status).toBe('needs-approval');
        expect(JSON.stringify(card)).toContain(px);
        await executeADTool({ tool: 'makeBiblePicture', args: { card: 'CONDUCTOR', size: 'smallest' } }, { approved: true });
        expect(sent.map((b) => b.resolution)).toEqual(['1K']);
    });
    it('a size the engine can\'t make → a plain refusal before any card, nothing sent', async () => {
        const out = await executeADTool({ tool: 'makeBiblePicture', args: { card: 'CONDUCTOR', size: '9000x9000' } }, {});
        expect(out.status).toBe('error');
        expect(out.result.message).toMatch(/^Nano Banana 2 makes \d+×\d+ at its smallest for 3:4 .*Nothing was made\.$/);
        expect(sent).toEqual([]);
    });
    it('no size asked → today\'s usual size (nothing added to the send)', async () => {
        await executeADTool({ tool: 'makeBiblePicture', args: { card: 'CONDUCTOR' } }, { approved: true });
        expect(sent.length).toBe(1);
        expect(sent[0].resolution).toBeUndefined();
    });
});
