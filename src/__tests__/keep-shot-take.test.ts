/* KEEP-5 · TAKES RULE (owner 2026-11-08): "Keep selected" keeps every take.
   Keep selected → that take is current, the others HIDDEN (still in the project + vault);
   clicking an older take makes it current; a reload (JSON round trip) keeps them; nothing
   calls a delete on the media vault. Render-free. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const vault = vi.hoisted(() => ({ deleteMedia: vi.fn(), deleteByPrefix: vi.fn(), purgeProjectMedia: vi.fn() }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), ...vault }));

const store = vi.hoisted(() => {
    const s: { project: any; updateShotRow: (id: string, patch: any) => void; removeBinAsset: any } = {
        project: null,
        updateShotRow(id, patch) {
            s.project = { ...s.project, shotRows: s.project.shotRows.map((r: any) => (r.id === id ? { ...r, ...patch } : r)) };
        },
        removeBinAsset: vi.fn(),
    };
    return s;
});
vi.mock('@/stores/project-store', () => ({
    useProjectStore: { getState: () => store, setState: vi.fn(), subscribe: vi.fn() },
}));

import { keepShotTake, setShotCurrentTake, hiddenShotTakes } from '@/lib/shot-picture-edit';
import { setShotTake } from '@/lib/assistant-director/ad-shot-picture';
import { splitCardTakes } from '@/components/vpb/shot-card-takes';

const A = 'shot-img:p1:s1:a', B = 'shot-img:p1:s1:b', C = 'shot-img:p1:s1:c';
const URL_OF: Record<string, string> = { [A]: 'url-a', [B]: 'url-b', [C]: 'url-c' };
const lookup = (ref: string) => URL_OF[ref];

function freshProject() {
    store.project = {
        id: 'p1',
        shotRows: [{
            id: 's1', sceneId: 'sc1', order: 0,
            media: {
                imageRef: C,
                imageVersions: [A, B, C],
                imageVersionMeta: [A, B, C].map((ref, i) => ({ ref, generatedAt: i, label: `Take ${'ABC'[i]}` })),
            },
        }],
        binAssets: [],
        scenes: [{ id: 'sc1' }],
    };
}
const media = () => store.project.shotRows[0].media;
// The card's view of the same shot: A, B in history, C live.
const cardState = () => ({
    image: { url: 'url-c', provider: '', model: '', promptUsed: '', timestamp: 0 },
    imageHistory: [
        { url: 'url-a', provider: '', model: '', promptUsed: '', timestamp: 0 },
        { url: 'url-b', provider: '', model: '', promptUsed: '', timestamp: 0 },
    ],
});

describe('Keep selected (TAKES RULE)', () => {
    beforeEach(() => { vi.clearAllMocks(); freshProject(); });

    it('makes the take current and HIDES the others — every take stays in the project', () => {
        const r = keepShotTake('s1', B);
        expect(r).toEqual({ kept: B, hidden: [A, C] });
        expect(media().imageRef).toBe(B);
        expect(media().imageVersions).toEqual([A, B, C]);
        expect(media().imageVersionMeta.map((m: any) => m.ref)).toEqual([A, B, C]);
        expect(hiddenShotTakes(media())).toEqual([A, C]);
        const split = splitCardTakes(cardState(), media(), lookup);
        expect(split.visible.map((t) => t.ref)).toEqual([B]);
        expect(split.hidden.map((t) => t.ref)).toEqual([A, C]);
    });

    it('accepts a take letter too (same lookup as the AD) and throws plainly on an unknown take', () => {
        expect(keepShotTake('s1', 'A').kept).toBe(A);
        expect(() => keepShotTake('s1', 'Z')).toThrow(/Take A, Take B, Take C/);
        expect(() => keepShotTake('nope', 'A')).toThrow(/not found/);
    });

    it('clicking an older take makes it current and brings only that one back', () => {
        keepShotTake('s1', B);
        const older = splitCardTakes(cardState(), media(), lookup).hidden.find((t) => t.ref === A)!;
        expect(older.versionIndex).toBe(0);
        setShotCurrentTake('s1', older.ref!);
        expect(media().imageRef).toBe(A);
        expect(hiddenShotTakes(media())).toEqual([C]);
        const split = splitCardTakes(cardState(), media(), lookup);
        expect(split.visible.map((t) => t.ref)).toEqual([A, B]);
        expect(split.hidden.map((t) => t.ref)).toEqual([C]);
    });

    it('the AD setShotTake door brings a hidden take back through the same function', async () => {
        keepShotTake('s1', B);
        const res = await setShotTake.run({ shotId: 's1', take: 'C' }, {} as never);
        expect(res.message).toMatch(/current take/);
        expect(res.ok).toBe(true);
        expect(media().imageRef).toBe(C);
        expect(hiddenShotTakes(media())).toEqual([A]);
    });

    it('a reload (save → load round trip) still has every take and the hidden list', () => {
        keepShotTake('s1', B);
        store.project = JSON.parse(JSON.stringify(store.project));
        expect(media().imageVersions).toEqual([A, B, C]);
        expect(media().imageRef).toBe(B);
        expect(splitCardTakes(cardState(), media(), lookup).hidden.map((t) => t.ref)).toEqual([A, C]);
    });

    it('a NEW take made after Keep selected is visible (only the old ones stay hidden)', () => {
        keepShotTake('s1', B);
        const D = 'shot-img:p1:s1:d';
        store.updateShotRow('s1', { media: { ...media(), imageVersions: [A, B, C, D], imageRef: D } });
        expect(splitCardTakes({ ...cardState(), image: { url: 'url-d' } as any, imageHistory: [...cardState().imageHistory, cardState().image] },
            media(), (r) => ({ ...URL_OF, [D]: 'url-d' })[r]).visible.map((t) => t.ref)).toEqual([B, D]);
    });

    it('nothing calls a delete on the media vault or the Bin', () => {
        keepShotTake('s1', B);
        setShotCurrentTake('s1', A);
        keepShotTake('s1', C);
        expect(vault.deleteMedia).not.toHaveBeenCalled();
        expect(vault.deleteByPrefix).not.toHaveBeenCalled();
        expect(vault.purgeProjectMedia).not.toHaveBeenCalled();
        expect(store.removeBinAsset).not.toHaveBeenCalled();
    });
});
