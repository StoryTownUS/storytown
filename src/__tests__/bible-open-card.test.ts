/* t_3611f197: ONE door to open a Bible card. Double-click (BibleStudio) and the AD's openBibleCard both call
   bible-view-store openCard(id), by entity id. The state report names the open card and, for a location,
   its CURRENT 3D set status read from readLocationSet — never the chat's memory. */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.hoisted(() => {
    // Before the imports (they are hoisted): the persisted store needs a storage when it is created.
    const m = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    };
});
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {},
        listProjectIds: async () => [], listProjects: async () => [],
    }),
}));

import { useProjectStore } from '@/stores/project-store';
import { useBibleViewStore, openCardOf, savedBibleView } from '@/stores/bible-view-store';
import { createProject, type Project } from '@/lib/schema';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { buildStateReport, openBibleCardLines, readOpenBibleCard, type StateReportInput } from '@/lib/assistant-director/ad-state-report';
import { READ_ONLY } from '@/lib/assistant-director/ad-change-check';

function fixture(): Project {
    const p = createProject('Diner');
    p.id = 'proj-d';
    p.bibleEntities = [
        { id: 'loc-rosie', name: "Rosie's Diner", type: 'location', media: { imageRef: 'bible-img:proj-d:loc-rosie:1' },
            set3d: { status: 'ready', operationId: 'op-1', worldId: 'w-1', worldUrl: 'https://marble.worldlabs.ai/world/w-1' } },
        { id: 'loc-alley', name: 'Back Alley', type: 'location' },
        { id: 'char-rosie', name: 'Rosie', type: 'character' },
        { id: 'obj-mug', name: 'Coffee Mug', type: 'object' },
    ] as never;
    return p;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() } as never);
    useBibleViewStore.setState({ openCardId: null });
});

describe('one door: double-click and the AD open the same card', () => {
    it('openBibleCard calls the store\'s openCard (the same call double-click makes), by id, and goes to /bible', async () => {
        const real = useBibleViewStore.getState().openCard;
        const calls: (string | null)[] = [];
        useBibleViewStore.setState({ openCard: (id) => { calls.push(id); real(id); } });
        try {
            const r = await getADTool('openBibleCard')!.run({ card: "Rosie's Diner" });
            expect(r.ok).toBe(true);
            expect(calls).toEqual(['loc-rosie']);
            expect(useBibleViewStore.getState().openCardId).toBe('loc-rosie');
            expect((r.data as Record<string, unknown>).navigateTo).toBe('/bible');
            // by id works too; a character and an object open the same way
            expect((await getADTool('openBibleCard')!.run({ card: 'obj-mug' })).ok).toBe(true);
            expect(calls.at(-1)).toBe('obj-mug');
            expect((await getADTool('openBibleCard')!.run({ card: 'rosie' })).ok).toBe(true);
            expect(calls.at(-1)).toBe('char-rosie');
        } finally {
            useBibleViewStore.setState({ openCard: real });
        }
    });
    it('an unknown name fails loudly and opens nothing; a read-back mismatch fails', async () => {
        const r = await getADTool('openBibleCard')!.run({ card: 'The Moon' });
        expect(r.ok).toBe(false);
        expect(useBibleViewStore.getState().openCardId).toBeNull();
        const real = useBibleViewStore.getState().openCard;
        useBibleViewStore.setState({ openCard: () => {} }); // a door that does nothing
        try {
            expect((await getADTool('openBibleCard')!.run({ card: 'Back Alley' })).ok).toBe(false);
        } finally {
            useBibleViewStore.setState({ openCard: real });
        }
        expect(READ_ONLY.has('openBibleCard')).toBe(true); // truth checks: a view only → read-only
    });
    it('from another page it also leaves the one-shot hand-off BibleStudio reads on mount (a full reload keeps the card); on /bible it does not', async () => {
        const ss = new Map<string, string>();
        const win = { location: { pathname: '/storyboard' }, sessionStorage: { setItem: (k: string, v: string) => void ss.set(k, v) } };
        vi.stubGlobal('window', win);
        try {
            expect((await getADTool('openBibleCard')!.run({ card: "Rosie's Diner" })).ok).toBe(true);
            expect(JSON.parse(ss.get('st-open-bible-card')!)).toEqual({ id: 'loc-rosie', type: 'location' });
            ss.clear(); win.location.pathname = '/bible';
            expect((await getADTool('openBibleCard')!.run({ card: 'Rosie' })).ok).toBe(true);
            expect(ss.size).toBe(0);
        } finally {
            vi.unstubAllGlobals();
        }
        const src = readFileSync(join(process.cwd(), 'src/components/bible/BibleStudio.tsx'), 'utf8');
        expect(src).toMatch(/sessionStorage\.getItem\('st-open-bible-card'\)[\s\S]{0,300}setSelectedCard\(req\)/);
    });
    it('BibleStudio\'s open card comes from the store: double-click → openCard(id), close → openCard(null)', () => {
        const src = readFileSync(join(process.cwd(), 'src/components/bible/BibleStudio.tsx'), 'utf8');
        expect(src).not.toMatch(/useState<\{ id: string; type: 'character' \| 'location' \| 'object' \} \| null>/);
        expect(src).toMatch(/useBibleViewStore\(\(s\) => s\.openCardId\)/);
        expect(src).toMatch(/openCard\(c\?\.id \?\? null\)/);
        expect(src).toMatch(/onSelect=\{\(\) => setSelectedCard\(\{ id: loc\.id, type: 'location' \}\)\}/);
        expect(src).toMatch(/onClose=\{\(\) => setSelectedCard\(null\)\}/);
    });
    it('the open card id is not saved across reloads (only hidden tiers are)', () => {
        useBibleViewStore.getState().openCard('loc-rosie');
        expect(savedBibleView(useBibleViewStore.getState())).toEqual({ hiddenTiers: useBibleViewStore.getState().hiddenTiers });
        const src = readFileSync(join(process.cwd(), 'src/stores/bible-view-store.ts'), 'utf8');
        expect(src).toMatch(/partialize: savedBibleView/);
    });
    it('openCardOf finds the type by id, never position', () => {
        const lists = { characters: [{ id: 'a' }], locations: [{ id: 'b' }], objects: [{ id: 'c' }] };
        expect(openCardOf('b', lists)).toEqual({ id: 'b', type: 'location' });
        expect(openCardOf('c', lists)).toEqual({ id: 'c', type: 'object' });
        expect(openCardOf('zz', lists)).toBeNull();
        expect(openCardOf(null, lists)).toBeNull();
    });
});

describe('the state report shows the open card\'s CURRENT 3D set', () => {
    const base: StateReportInput = {
        projectName: 'Diner', path: '/bible', timeline: null, openShotId: null, selectedShotIds: [],
        scenes: 0, storyboardShots: 0, storyboardShotsWithPicture: 0, askedAboutShot: null,
    };
    it('a ready set reads as ready, from the live project (not the chat)', async () => {
        useBibleViewStore.getState().openCard('loc-rosie');
        const open = await readOpenBibleCard();
        expect(open).toEqual({ name: "Rosie's Diner", type: 'location', set3d: '3D set ready' });
        const t = buildStateReport({ ...base, openBibleCard: open });
        expect(t).toContain("Open Bible card: Rosie's Diner (location)");
        expect(t).toContain('3D set: 3D set ready');
    });
    it('a location with no set says so; a character has no 3D set line; nothing open says none', async () => {
        useBibleViewStore.getState().openCard('loc-alley');
        expect(openBibleCardLines(await readOpenBibleCard())).toEqual(['Open Bible card: Back Alley (location)', '3D set: no 3D set yet']);
        useBibleViewStore.getState().openCard('char-rosie');
        expect(openBibleCardLines(await readOpenBibleCard())).toEqual(['Open Bible card: Rosie (character)']);
        useBibleViewStore.getState().openCard(null);
        expect(await readOpenBibleCard()).toBeNull();
        expect(openBibleCardLines(null)).toEqual(['Open Bible card: none']);
    });
    it('a building set flips to ready the moment the project says so', async () => {
        useBibleViewStore.getState().openCard('loc-rosie');
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, bibleEntities: p.bibleEntities.map((e) => e.id === 'loc-rosie' ? { ...e, set3d: { status: 'building', operationId: 'op-1' } } : e) } } as never);
        expect((await readOpenBibleCard())?.set3d).toMatch(/^Building 3D set/);
        useProjectStore.setState({ project: fixture() } as never);
        expect((await readOpenBibleCard())?.set3d).toBe('3D set ready');
    });
});
