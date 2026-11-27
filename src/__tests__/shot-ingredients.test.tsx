/* Job 15: every ingredient switchable on the storyboard card. Off = saved on the shot row by id, left out of
   shotSentRefs (refs) and the Prompt Composer facts/text; the AD tool runs the SAME function as the card click. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {},
        listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/storyboard' }));
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: async () => 'bin-1' }));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: async () => new Blob([new Uint8Array([9])], { type: 'image/png' }) }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { rectSides, type SceneCoverage } from '@/lib/coverage';
import type { PlacementParts, PlacedPerson } from '@/lib/coverage/placement-words';
import * as A from '@/components/coverage/background-crop-actions';
import { shotSentRefs } from '@/lib/coverage/shot-references';
import { buildShotFacts, factsSheet, KEEP_SET_LINE } from '@/lib/shot-description/facts';
import {
    setShotIngredient, withIngredient, isIngredientOn, castIngredientId, castEntityOf,
    partsWithoutOff, factsWithoutOff, setLineFor,
} from '@/lib/shot-ingredients';
import { setShotIngredientTool } from '@/lib/assistant-director/ad-shot-ingredients';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';

function fixture(): Project {
    const p = createProject('Ing');
    p.id = 'proj-i';
    const s = createScene('INT. DINER - DAY', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [
        { id: 'loc-diner', name: 'INT. DINER', type: 'location', media: { worldRef: 'bible-world:proj-i:loc-diner:w1' },
            set3d: { status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: { w: 8, d: 6, h: 3, camX: 4, camY: 5 } } },
        { id: 'sal', name: 'Sal', type: 'character', media: { imageRef: 'bible-img:proj-i:sal:1' } },
        { id: 'maya', name: 'Maya', type: 'character', media: { imageRef: 'bible-img:proj-i:maya:1' } },
    ] as never;
    p.shotRows = [createShotRow('scene-1', 0, 'Two shot', {
        id: 'shot-a', shotFraming: 'MS', focalLength: '35mm', locationId: 'loc-diner', characterIds: ['sal', 'maya'],
    })];
    const cov: SceneCoverage = {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 6 }, 'interior'), actors: [], roomId: 'set:loc-diner' },
        setups: [{ id: 's1', label: '', x: 4, y: 4, aim: { x: 4, y: 0 }, subjectIds: ['sal', 'maya'], lineIds: ['l1'], order: 1 }],
        lines: [{ id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-a', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' }],
        actorPositions: {},
    };
    p.coverage = { 'scene-1': cov };
    return p;
}

const row = () => useProjectStore.getState().project!.shotRows.find((r) => r.id === 'shot-a')!;

beforeEach(() => {
    useProjectStore.setState({ project: fixture() } as never);
    useScreenplayStore.setState({
        document: {
            version: 1, conceptId: 0, title: 'Ing',
            lines: [{ id: 'h1', type: 'scene-heading', text: 'INT. DINER - DAY' }, { id: 'a', type: 'action', text: 'Sal works the grill. Maya waits.' }],
            lastModifiedAt: 0, hasUserEdits: true, source: 'manual',
        } as never,
        isHydrated: true,
    });
});

describe('shot ingredients — saved by id', () => {
    it('withIngredient is pure and by id (order never matters)', () => {
        expect(withIngredient(undefined, 'lens', false)).toEqual(['lens']);
        expect(withIngredient(['lens'], 'lens', false)).toEqual(['lens']);
        expect(withIngredient(['cast:maya', 'lens'], 'lens', true)).toEqual(['cast:maya']);
        expect(castEntityOf(castIngredientId('maya'))).toBe('maya');
        expect(castEntityOf('lens')).toBeNull();
    });

    it('setShotIngredient saves on the shot row by id and back on clears it', () => {
        setShotIngredient('shot-a', 'cast:maya', false);
        expect(row().ingredientsOff).toEqual(['cast:maya']);
        // reorder the rows: identity is the shot id + ingredient id, never position
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, shotRows: [createShotRow('scene-1', 0, 'other', { id: 'shot-z' }), ...p.shotRows] } } as never);
        expect(isIngredientOn(row(), 'cast:maya')).toBe(false);
        expect(isIngredientOn(row(), 'cast:sal')).toBe(true);
        setShotIngredient('shot-a', 'cast:maya', true);
        expect(row().ingredientsOff).toBeUndefined();
    });

    it('loud on a bad shot, a bad ingredient, or an unknown character', () => {
        expect(() => setShotIngredient('nope', 'lens', false)).toThrow(/isn't on the storyboard/);
        expect(() => setShotIngredient('shot-a', 'props', false)).toThrow(/not an ingredient/);
        expect(() => setShotIngredient('shot-a', 'cast:ghost', false)).toThrow(/No Bible character/);
        expect(row().ingredientsOff).toBeUndefined();
    });
});

describe('an off ingredient is left out of the picture', () => {
    it('cast off → that character is not in shotSentRefs (no face sent, not named in the lead)', () => {
        const before = shotSentRefs('shot-a')!;
        expect(before.refs.map((r) => r.entityId)).toEqual(expect.arrayContaining(['sal', 'maya']));
        setShotIngredient('shot-a', 'cast:maya', false);
        const after = shotSentRefs('shot-a')!;
        expect(after.refs.map((r) => r.entityId)).not.toContain('maya');
        expect(after.refs.map((r) => r.entityId)).toContain('sal');
        expect(after.promptLead).not.toMatch(/Maya/);
        expect(after.words).not.toMatch(/Maya/);
    });

    it('background off → no crop sent (and no stale warning)', async () => {
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', async () => new Blob([new Uint8Array([9])], { type: 'image/png' }));
        expect(shotSentRefs('shot-a')!.refs[0].kind).toBe('background');
        setShotIngredient('shot-a', 'background', false);
        const r = shotSentRefs('shot-a')!;
        expect(r.refs.map((x) => x.kind)).not.toContain('background');
        expect(r.crop).toBeNull();
        expect(r.staleWords).toBe('');
    });

    it('composer text: cast off is not named; lens / lights / script / background off are blank', () => {
        const person = (id: string, name: string, third: PlacedPerson['third']): PlacedPerson =>
            ({ id, name, layer: 'middle', subject: true, frameX: 0.5, third, facing: 'toward', looks: null, distanceM: 4, text: '' });
        const parts: PlacementParts = {
            setupId: 's1', label: '1A', size: 'Medium shot', lensMm: 35, distanceM: 4, camera: 'Medium shot, 35 mm.',
            foreground: [], middle: [person('sal', 'Sal', 'left'), person('maya', 'Maya', 'right')],
            background: { people: [], sideIds: [], text: 'Behind them we see the counter.', groups: [] },
            outOfFrame: [], missing: [], unplaced: [], missingText: [],
        };
        const off = new Set(['cast:maya', 'lens', 'lights', 'script', 'background']);
        const facts = factsWithoutOff(buildShotFacts({
            shotName: '1A', parts: partsWithoutOff(parts, off), stagingText: 'Staging: Warm sunlight through the windows.',
            sceneActionLines: ['Sal works the grill. Maya waits.'], moment: 'You waiting on someone, hon?', allCharacterNames: ['Sal', 'Maya'],
            shotCastNames: [{ id: 'sal', name: 'Sal' }],
        }), off);
        const sheet = factsSheet(facts);
        expect(facts.people.map((p) => p.name)).toEqual(['Sal']);
        expect(sheet).not.toMatch(/Maya waits|Maya \(/);
        expect(sheet).not.toMatch(/35mm/);
        expect(sheet).not.toMatch(/sunlight/);
        expect(sheet).not.toMatch(/waiting on someone/);
        expect(sheet).not.toMatch(/counter/);
        // all on → everything is in
        const full = factsSheet(buildShotFacts({
            shotName: '1A', parts, stagingText: 'Staging: Warm sunlight through the windows.',
            sceneActionLines: ['Sal works the grill. Maya waits.'], moment: 'You waiting on someone, hon?', allCharacterNames: ['Sal', 'Maya'],
        }));
        expect(full).toMatch(/35mm/);
        expect(full).toMatch(/Maya/);
    });

    it('set off → the fixed set line is dropped from the render prompt', () => {
        expect(setLineFor(row(), KEEP_SET_LINE)).toBe(KEEP_SET_LINE);
        setShotIngredient('shot-a', 'set', false);
        expect(setLineFor(row(), KEEP_SET_LINE)).toBe('');
    });
});

describe('AD door = the same function as the card click', () => {
    it('setShotIngredient tool is registered and switches the same saved field', async () => {
        expect(AD_TOOLS.find((t) => t.key === 'setShotIngredient')).toBe(setShotIngredientTool);
        const r = await setShotIngredientTool.run({ shotId: 'shot-a', ingredientId: 'cast:sal', on: false });
        expect(r.ok).toBe(true);
        expect(row().ingredientsOff).toEqual(['cast:sal']);
        expect(shotSentRefs('shot-a')!.refs.map((x) => x.entityId)).not.toContain('sal');
        const back = await setShotIngredientTool.run({ shotId: 'shot-a', ingredientId: 'cast:sal', on: true });
        expect(back.ok).toBe(true);
        expect(row().ingredientsOff).toBeUndefined();
        const bad = await setShotIngredientTool.run({ shotId: 'shot-a', ingredientId: 'nonsense', on: false });
        expect(bad.ok).toBe(false);
    });

    it('the card click and the AD tool both call lib/shot-ingredients setShotIngredient', () => {
        const root = process.cwd();
        const card = readFileSync(join(root, 'src/components/vpb/ShotIngredients.tsx'), 'utf8');
        const ad = readFileSync(join(root, 'src/lib/assistant-director/ad-shot-ingredients.ts'), 'utf8');
        for (const src of [card, ad]) {
            expect(src).toMatch(/import \{[^}]*\bsetShotIngredient\b[^}]*\} from '@\/lib\/shot-ingredients'/);
            expect(src).toMatch(/setShotIngredient\(/);
        }
    });
});
