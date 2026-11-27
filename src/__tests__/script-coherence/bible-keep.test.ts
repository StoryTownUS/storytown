/* LOCK (owner 2026-11-16, Step 3b): "Nothing made is ever deleted silently." Live: the AI read made cards for people
   only MENTIONED (auto-bill, auto-paige, auto-kay); opening a page re-ran the rules' Bible merge, which pruned every
   `auto-` card with no picture the rules could not see → the cards vanished (no undo) and Coverage said "someone".
   Now: the rules prune ONLY a card they made that nothing touched or points at (undoable, said in the Bell); a card
   the read named that went missing comes back by the read's name; a missing id never shows as "someone". */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeAll } from 'vitest';

vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = {
        getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
        setItem: (k: string, v: string) => { mem.set(k, String(v)); },
        removeItem: (k: string) => { mem.delete(k); },
        clear: () => mem.clear(),
        key: (i: number) => Array.from(mem.keys())[i] ?? null,
        get length() { return mem.size; },
    };
});
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));
vi.mock('@/lib/studio-bridge', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge')>()),
    route: async () => {
        const { shelfRoute } = await import('./shelf');
        shelfRoute.calls++;
        if (shelfRoute.answer === null) throw new Error('no recorded answer for this script');
        return { provider: 'fal-llm', cost: 0, metadata: { text: shelfRoute.answer, model: 'recorded-fixture', inputTokens: 1, outputTokens: 1 } };
    },
}));
vi.mock('@/lib/usage-recorder', async (orig) => ({ ...(await orig<typeof import('@/lib/usage-recorder')>()), recordTextUsage: () => Promise.resolve() }));

import { importOnShelf, fixture, techFixtureOf } from './shelf';
import { mergeScriptIntoBible } from '@/hooks/use-entity-extraction';
import { nameOfIn } from '@/lib/technical-script/tech-lines';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import { hasBibleStep, undoLastBibleDelete, __resetBibleUndo } from '@/lib/undo/bible-undo';

const SCRIPT = 'standin-quarter.fountain';
const p = () => useProjectStore.getState().project!;
const has = (id: string) => p().bibleEntities.some((e) => e.id === id);
const lines = () => useScreenplayStore.getState().document?.lines ?? [];
const bellSays = (words: string) => useErrorLogStore.getState().entries.some((e) => e.message.includes(words));
const namedIds = () => [...new Set(p().scenes.flatMap((s) => (s.techLines ?? []).flatMap((t) => [...Object.keys(t.presence), ...(t.speaker ? [t.speaker] : [])])))];

/** The recorded answer + BILL, a person only MENTIONED (never speaks, never cued — the rules can't see him). */
function answerWithBill(): string {
    const a = JSON.parse(techFixtureOf(SCRIPT)!);
    const line = a.scenes[0].lines.find((l: any) => l.text === "Daniel's lawyer called.");
    line.presence.BILL = 'mentioned';
    return JSON.stringify(a);
}

describe('Step 3b — the rules\' Bible merge never removes a card the read made', () => {
    beforeAll(async () => {
        await importOnShelf(fixture(SCRIPT), SCRIPT, { techAnswer: answerWithBill() });
        // DANIEL gets a picture (the director's work)
        const daniel = p().bibleEntities.find((e) => e.name.toUpperCase() === 'DANIEL')!;
        useProjectStore.getState().updateBibleEntity(daniel.id, { media: { imageRef: 'bible:daniel-photo' } as any });
    });

    it('after a read, opening a page (the rules merge again) keeps Daniel and the mentioned-only BILL; every presence name resolves', () => {
        expect(has('auto-bill')).toBe(true);
        expect(p().bibleEntities.find((e) => e.id === 'auto-bill')!.fromScriptRead).toBe(true);
        mergeScriptIntoBible(lines());
        mergeScriptIntoBible(lines());
        expect(has('auto-bill')).toBe(true);
        expect(p().bibleEntities.some((e) => e.name.toUpperCase() === 'DANIEL')).toBe(true);
        const missing = namedIds().filter((id) => !has(id));
        expect(missing).toEqual([]);
        const nameOf = nameOfIn(p().bibleEntities);
        expect(namedIds().map(nameOf)).not.toContain('someone');
    });

    it('a card missing from the Bible shows the read\'s name, never "someone"', () => {
        const sc = p().scenes.find((s) => s.techNames?.['auto-bill'])!;
        expect(sc.techNames!['auto-bill']).toBe('BILL');
        expect(nameOfIn([], sc.techNames)('auto-bill')).toBe('BILL');
        expect(nameOfIn([])('auto-paige')).toBe('PAIGE'); // a line read before the name map: the name in its id
    });

    it('repair on load: an old project whose lines name a removed card gets it back, said in the Bell', () => {
        useProjectStore.getState().deleteBibleEntity('auto-bill');
        for (const s of p().scenes) useProjectStore.getState().updateScene(s.id, { techNames: undefined }); // an old project: no name map
        expect(has('auto-bill')).toBe(false);
        mergeScriptIntoBible(lines());
        const bill = p().bibleEntities.find((e) => e.id === 'auto-bill');
        expect(bill?.name).toBe('BILL');
        expect(bill?.fromScriptRead).toBe(true);
        expect(bill?.type).toBe('character');
        expect(bellSays('Brought back 1 Story Bible card that was removed by mistake: BILL')).toBe(true);
    });

    it('only an empty, unreferenced card the rules made is pruned — undoable, said in the Bell', () => {
        __resetBibleUndo();
        useProjectStore.getState().addBibleEntity('character', 'OLDNAME', '', { id: 'auto-oldname' });        // a renamed character's old empty card
        useProjectStore.getState().addBibleEntity('character', 'WROTE', '', { id: 'auto-wrote', wardrobe: 'a grey coat' }); // the user wrote on it
        mergeScriptIntoBible(lines());
        expect(has('auto-oldname')).toBe(false);
        expect(has('auto-wrote')).toBe(true);
        expect(bellSays('Removed 1 empty card the script no longer names: OLDNAME — Ctrl+Z brings it back')).toBe(true);
        expect(hasBibleStep()).toBe(true);
        expect(undoLastBibleDelete().ok).toBe(true);
        expect(has('auto-oldname')).toBe(true);
    });
});
