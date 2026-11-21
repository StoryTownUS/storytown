/* Story Bible: every scene's cast, extras included (owner 2026-10-30, Maya diner scene).
   Today's bug: the Maya scene's cast tags showed only SAL and MAYA; scene.characterIds was [].
   Deke, Walt and June are extras (named in the action, never speak) but "they need to be there…
   part of the whole composition at all times." This pins materializeScenesFromScreenplay filling
   Scene.characterIds by id, in first-appearance order, extras included, never dropping a
   hand-added id on a re-read. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => mem.clear(),
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
    get length() { return mem.size; },
};

vi.mock('@/lib/repository', () => {
    const saved = new Map<string, string>();
    return {
        getRepository: () => ({
            saveProject: async (p: any) => { saved.set(p.id, JSON.stringify(p)); },
            loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
            listProjectIds: async () => Array.from(saved.keys()),
            deleteProject: async (id: string) => { saved.delete(id); },
            saveRestorePoint: async () => {},
            listRestorePoints: async () => [],
            deleteRestorePoint: async () => {},
            loadRestorePoint: async () => null,
        }),
    };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import { useProjectStore } from '@/stores/project-store';
import { materializeScenesFromScreenplay } from '@/lib/materialize-scenes';
import { sceneCharacterNames } from '@/lib/entity-extractor';
import type { ScreenplayLine } from '@/lib/screenplay-model';

const project = () => useProjectStore.getState().project!;

// Rosie's diner (script-staging.test.ts's own fixture, as screenplay lines): SAL and MAYA speak;
// DEKE, WALT and JUNE are named in the action but never get a line — the extras.
const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. ROSIE\'S DINER - DAY' },
    { id: 'a1', type: 'action', text: 'A 1950s diner. Red vinyl booths under big windows to the street.' },
    { id: 'a2', type: 'action', text: 'Behind the counter, SAL (50s), the cook, works the grill.' },
    { id: 'a3', type: 'action', text: 'On a counter stool, DEKE (40s), a trucker, reads a newspaper.' },
    { id: 'a4', type: 'action', text: 'In a red booth by the window, WALT (70s) and JUNE (70s) share a plate of pancakes.' },
    { id: 'a5', type: 'action', text: 'MAYA (30s) stands in the middle of the diner, holding a cup of coffee.' },
    { id: 'c1', type: 'character', text: 'SAL' },
    { id: 'd1', type: 'dialogue', text: 'The usual, Maya?' },
    { id: 'c2', type: 'character', text: 'MAYA' },
    { id: 'd2', type: 'dialogue', text: 'Yeah, thanks Sal.' },
];

function charIds() {
    const p = project();
    const byName = new Map(p.bibleEntities.filter((e) => e.type === 'character').map((e) => [e.name.toUpperCase(), e.id]));
    const ids = project().scenes[0].characterIds;
    // No Bible entity yet → the fill used the SAME 'auto-<name>' convention the Bible itself uses
    // (use-entity-extraction.ts's charEntityToBible) — so 'auto-deke' means the name is DEKE.
    const names = ids.map((id) => {
        const hit = [...byName.entries()].find(([, v]) => v === id);
        if (hit) return hit[0];
        const m = /^auto-(.+)$/.exec(id);
        return m ? m[1].toUpperCase().replace(/-/g, ' ') : id;
    });
    return { ids, names };
}

beforeEach(() => {
    useProjectStore.getState().newProject('blank');
});

describe('sceneCharacterNames — the scene cast, extras included (pure)', () => {
    it('a CAPS intro ("DEKE (40s)") names an extra who never speaks', () => {
        const known = new Set(['SAL', 'DEKE', 'WALT', 'JUNE', 'MAYA']);
        const names = sceneCharacterNames(LINES, known);
        expect(names).toEqual(['SAL', 'DEKE', 'WALT', 'JUNE', 'MAYA']);
    });

    it('two extras named in the same sentence land in reading order', () => {
        const known = new Set(['WALT', 'JUNE']);
        const names = sceneCharacterNames(
            [{ id: 'x', type: 'action', text: 'WALT (70s) and JUNE (70s) share a plate of pancakes.' }],
            known,
        );
        expect(names).toEqual(['WALT', 'JUNE']);
    });

    it('a later plain-name mention of an already-known character still counts', () => {
        const known = new Set(['MAYA']);
        const names = sceneCharacterNames(
            [{ id: 'x', type: 'action', text: 'Maya walks to the empty booth by the window.' }],
            known,
        );
        expect(names).toEqual(['MAYA']);
    });

    it('an unknown ALL-CAPS token (not vetted by scriptCharacterNames) is never invented here', () => {
        const known = new Set(['MAYA']);
        const names = sceneCharacterNames(
            [{ id: 'x', type: 'action', text: 'THE DINER hums with the lunch rush.' }],
            known,
        );
        expect(names).toEqual([]);
    });
});

describe('materializeScenesFromScreenplay — Scene.characterIds, extras included', () => {
    it('fills Maya, Sal, Deke, Walt, June — by id, extras included, in script order', () => {
        materializeScenesFromScreenplay(LINES);
        const p = project();
        expect(p.scenes).toHaveLength(1);
        const { names } = charIds();
        expect(names).toEqual(['SAL', 'DEKE', 'WALT', 'JUNE', 'MAYA']);
        expect(new Set(names)).toEqual(new Set(['SAL', 'DEKE', 'WALT', 'JUNE', 'MAYA']));
    });

    it('matches an EXISTING Bible entity by name, instead of minting a second id', () => {
        const dekeEntity = useProjectStore.getState().addBibleEntity('character', 'Deke', '', { castTier: 'background' });
        materializeScenesFromScreenplay(LINES);
        expect(project().scenes[0].characterIds).toContain(dekeEntity.id);
        // the existing Bible entity's extra flag is untouched by the scene fill
        const back = project().bibleEntities.find((e) => e.id === dekeEntity.id);
        expect(back?.castTier).toBe('background');
    });

    it('a hand-added id survives a re-read — a scene fill never drops it', () => {
        materializeScenesFromScreenplay(LINES);
        const sceneId = project().scenes[0].id;
        useProjectStore.getState().updateScene(sceneId, {
            characterIds: [...project().scenes[0].characterIds, 'hand-added-extra-id'],
        });
        expect(project().scenes[0].characterIds).toContain('hand-added-extra-id');

        // force a re-read: same lines, fresh ids (as a re-import would hand them), style unchanged
        const reimported = LINES.map((l, i) => ({ ...l, id: `re-${i}` }));
        materializeScenesFromScreenplay(reimported);
        expect(project().scenes[0].characterIds).toContain('hand-added-extra-id');
        // and the computed cast is still correct — the hand-added id didn't replace it
        expect(project().scenes[0].characterIds).toEqual(
            expect.arrayContaining(['hand-added-extra-id']),
        );
        const { names } = charIds();
        expect(names.filter((n) => n !== 'hand-added-extra-id')).toEqual(['SAL', 'DEKE', 'WALT', 'JUNE', 'MAYA']);
    });

    it('called twice on the SAME script changes nothing (idempotent, no duplicate ids)', () => {
        materializeScenesFromScreenplay(LINES);
        const first = [...project().scenes[0].characterIds];
        materializeScenesFromScreenplay(LINES);
        expect(project().scenes[0].characterIds).toEqual(first);
    });
});
