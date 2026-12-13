/* H-RUN-103 (paid live re-test 2026-11-11): a 15-min SeedVR2 4K run.
   1. The open project went to "Untitled" mid-step → the before/after look listed "64 things changed: Shots 1–6
      removed". A look across a project switch is ONE change (the open project), never the old film's contents.
   2. The finished job's line must land in the chat of the project the job belongs to, not the one open now.
   3. setToolCard's read-back said "the card did not take SeedVR2": the card the director sees (React Flow's store)
      takes the write on React's NEXT render — the read-back must settle on it, against the args. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
    const mem = new Map<string, string>(); // the persisted store needs a localStorage (node has none)
    globalThis.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v),
        removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: () => null, length: 0 } as Storage;
    return {
    shown: { engine: { manifestId: 'fal-flashvsr-plus', modelId: 'flashvsr-plus' } } as Record<string, unknown>,
    written: { engine: { manifestId: 'fal-seedvr', modelId: 'seedvr2' } } as Record<string, unknown>,
    };
});
vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    getCanvasCardDoors: () => ({ read: (id: string) => ({ id, type: 'finishingNode', data: h.shown }), list: () => ({ nodes: [], edges: [] }) }),
    getToolCardRunDeps: () => ({ getNodes: () => [{ id: 'up-1', data: h.written }], getEdges: () => [], updateCardData: () => {} }),
}));

import { worldOf, diffWorld, unasked, changeWords } from '@/lib/assistant-director/ad-world';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { MUYBRIDGE_READ_BACKS } from '@/lib/assistant-director/ad-read-backs-muybridge';

describe('H-RUN-103: a project switch mid-step is one change, not "Shots 1–6 removed"', () => {
    it('collapses the diff to the open project and says it', () => {
        const segments = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `seg-${n}`, prompt: `shot ${n}` }));
        const before = worldOf({ project: { id: 'film-a', name: 'Film A', scenes: [{ id: 's1', heading: 'INT.' }] }, segments });
        const after = worldOf({ project: { id: 'blank-b', name: 'Untitled' } });
        const changes = diffWorld(before, after);
        expect(changes).toHaveLength(1);
        expect(changeWords(changes[0])).toMatch(/open project was switched from film-a to blank-b/);
        expect(unasked(changes, new Set(['up-1']))).toHaveLength(1); // said on the receipt, never hidden
    });
});

describe('H-RUN-103: a job posts to ITS project\'s chat', () => {
    beforeEach(() => useADConversationStore.setState({ activeProjectId: null, jobProjectId: null, turns: [], byProject: {}, busy: false }));
    it('a line that lands after the director switched project goes to the job\'s project', () => {
        const st = () => useADConversationStore.getState();
        st().syncProject('film-a');
        st().setBusy(true); // the AD's job starts in film-a
        st().syncProject('blank-b'); // the open project changes mid-job
        st().addTurn({ role: 'assistant', content: 'The Upscale is done.' });
        expect(st().byProject['film-a']?.map((t) => t.content)).toEqual(['The Upscale is done.']);
        expect(st().turns).toEqual([]);
        st().setBusy(false);
        st().addTurn({ role: 'user', content: 'hi' });
        expect(st().turns.map((t) => t.content)).toEqual(['hi']);
    });
});

describe('H-RUN-103: setToolCard read-back settles on the card the director sees', () => {
    it('passes once the card shows the asked engine on the next render (no change in the early look)', async () => {
        h.shown = { engine: { manifestId: 'fal-flashvsr-plus', modelId: 'flashvsr-plus' } };
        setTimeout(() => { h.shown = h.written; }, 150); // React's next render
        const v = await MUYBRIDGE_READ_BACKS.setToolCard({ cardId: 'up-1', engine: 'fal-seedvr|seedvr2' }, { ok: true, message: '', data: { changed: true } }, { changes: [] });
        expect(v.ok).toBe(true);
    });
    it('still fails loudly when the card never shows the asked engine', async () => {
        h.shown = { engine: { manifestId: 'fal-flashvsr-plus', modelId: 'flashvsr-plus' } };
        const v = await MUYBRIDGE_READ_BACKS.setToolCard({ cardId: 'up-1', engine: 'fal-seedvr|seedvr2' }, { ok: true, message: '', data: { changed: true } }, { changes: [] });
        expect(v.ok).toBe(false);
    });
});
