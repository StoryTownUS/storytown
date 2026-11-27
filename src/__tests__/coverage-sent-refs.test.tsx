/* t_06153ebc: what one Storyboard picture SENDS. When a shot has a made background crop, the request carries
   the crop FIRST, then each in-frame character's Bible picture, and the prompt says which reference is which.
   No crop → the request is unchanged. A stale crop → sent WITHOUT it, loudly. MediaKey only (never a blob:). */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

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
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));
const putMediaToBin = vi.fn(async (_blob: Blob, _meta: { mediaKey: string; type: string }) => 'bin-1');
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: (b: Blob, m: { mediaKey: string; type: string }) => putMediaToBin(b, m) }));
const getMedia = vi.fn(async (key: string) => (key.startsWith('bible-side:') ? new Blob([new Uint8Array([1])], { type: 'image/png' }) : null));
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: (k: string) => getMedia(k) }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { rectSides, type SceneCoverage } from '@/lib/coverage';
import * as A from '@/components/coverage/background-crop-actions';
import { shotSentRefs } from '@/lib/coverage/shot-references';
import ShotBlockingWords from '@/components/coverage/ShotBlockingWords';

const WORLD = 'bible-world:proj-c:loc-hall:splat-500k:w1';

function fixture(opts: { north?: boolean; face?: string | null; cast?: Array<[string, string]> } = {}): Project {
    const { north = true, face = 'bible-img:proj-c:cond:1', cast = [['cond', 'Conductor']] } = opts;
    const p = createProject('Crop');
    p.id = 'proj-c';
    const s = createScene('INT. CONCERT HALL - NIGHT', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [
        // t_673ac818: the background comes from the location's ready 3D set (north = the set is there)
        { id: 'loc-hall', name: 'INT. CONCERT HALL', type: 'location', media: north ? { worldRef: WORLD } : {},
            ...(north ? { set3d: { status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: { w: 8, d: 6, h: 3, camX: 4, camY: 5 } } } : {}) },
        ...cast.map(([id, name]) => ({
            id, name, type: 'character',
            ...(face ? { media: { imageRef: id === 'cond' ? face : `bible-img:proj-c:${id}:1` } } : {}),
        })),
    ] as never;
    p.shotRows = [createShotRow('scene-1', 0, 'Close on the podium', {
        id: 'shot-a', shotFraming: 'CU', focalLength: '85mm', locationId: 'loc-hall', characterIds: cast.map(([id]) => id),
    })];
    const cov: SceneCoverage = {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 6 }, 'interior'), actors: [], roomId: 'set:loc-hall' },
        setups: [{ id: 's1', label: '', x: 4, y: 4, aim: { x: 4, y: 0 }, subjectIds: cast.map(([id]) => id), lineIds: ['l1'], order: 1 }],
        lines: [{ id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-a', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' }],
        actorPositions: {},
    };
    p.coverage = { 'scene-1': cov };
    return p;
}

const compose = vi.fn(async () => new Blob([new Uint8Array([9])], { type: 'image/png' }));

beforeEach(() => {
    useProjectStore.setState({ project: fixture() } as never);
    useScreenplayStore.setState({
        document: {
            version: 1, conceptId: 0, title: 'Crop',
            lines: [{ id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' }, { id: 'a', type: 'action', text: 'The conductor steps up.' }],
            lastModifiedAt: 0, hasUserEdits: true, source: 'manual',
        } as never,
        isHydrated: true,
    });
    putMediaToBin.mockClear(); getMedia.mockClear(); compose.mockClear();
});

describe('shotSentRefs — what one Storyboard picture sends', () => {
    it('no Coverage for the shot → null (the request is unchanged)', () => {
        expect(shotSentRefs('shot-nope')).toBeNull();
        expect(shotSentRefs(null)).toBeNull();
    });

    it('a character in frame, no crop made yet → only the character picture (crop first when made)', () => {
        const r = shotSentRefs('shot-a')!;
        expect(r.refs.map((x) => x.kind)).toEqual(['character']);
        expect(r.words).toBe('Conductor · Face (card)');
        expect(r.crop).toBeNull();
        expect(r.staleWords).toBe('');
        expect(r.promptLead).toContain('Image 1 is Conductor');
    });

    it('the character picture is a MediaKey (never a blob:)', () => {
        const r = shotSentRefs('shot-a')!;
        for (const ref of r.refs) expect(ref.mediaKey).not.toMatch(/^blob:/);
        expect(r.refs[0].entityId).toBe('cond');
    });

    it('a made crop → the crop is the FIRST reference, then the characters by Bible id, with the prompt naming them', async () => {
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', compose);
        const r = shotSentRefs('shot-a')!;
        expect(r.refs.map((x) => x.kind)).toEqual(['background', 'character']);
        expect(r.refs[0].label).toBe('background 3D set view (85mm)');
        expect(r.refs[0].mediaKey).toMatch(/^shot-bg:/);
        expect(r.refs[1].label).toBe('Conductor · Face (card)');
        expect(r.words).toBe('background 3D set view (85mm) + Conductor · Face (card)');
        expect(r.promptLead).toBe('References sent: Image 1 is the background 3D set view (85mm), the room behind them. Image 2 is Conductor.');
        expect(r.crop?.mediaKey).toBe(r.refs[0].mediaKey);
    });

    it('a stale crop (lens changed) → sent WITHOUT it, said loudly, never silently', async () => {
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', compose);
        // the shot list's lens changes → the saved crop is no longer current
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, shotRows: [{ ...p.shotRows[0], focalLength: '24mm' }] } } as never);
        const r = shotSentRefs('shot-a')!;
        expect(r.refs.map((x) => x.kind)).toEqual(['character']); // no background
        expect(r.crop).toBeNull();
        expect(r.staleWords).toBe('background view out of date — press Make background view');
    });

    it('no crop ever made → no stale words (it is just not made yet)', () => {
        expect(shotSentRefs('shot-a')!.staleWords).toBe('');
    });

    it('two characters in frame → crop first, then each character by Bible id, numbered in the prompt', async () => {
        useProjectStore.setState({ project: fixture({ cast: [['cond', 'Conductor'], ['viol', 'Violinist']] }) } as never);
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', compose);
        const r = shotSentRefs('shot-a')!;
        expect(r.refs.map((x) => x.label)).toEqual([
            'background 3D set view (85mm)', 'Conductor · Face (card)', 'Violinist · Face (card)',
        ]);
        expect(r.refs.map((x) => x.entityId)).toEqual([undefined, 'cond', 'viol']);
        expect(r.promptLead).toContain('Image 1 is the background 3D set view (85mm), the room behind them.');
        expect(r.promptLead).toContain('Image 2 is Conductor.');
        expect(r.promptLead).toContain('Image 3 is Violinist.');
    });
});

describe('on the shot card: the "Sent:" line says exactly what the request carries', () => {
    it('after the crop is made: crop first, then the character, in order', async () => {
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', compose);
        const h = renderToStaticMarkup(<ShotBlockingWords shotId="shot-a" />);
        expect(h).toContain('Sent: background 3D set view (85mm) + Conductor · Face (card)');
        expect(h).not.toContain('blob:');
    });

    it('a stale crop is named loudly on the card, never shown as sent', async () => {
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', compose);
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, shotRows: [{ ...p.shotRows[0], focalLength: '24mm' }] } } as never);
        const h = renderToStaticMarkup(<ShotBlockingWords shotId="shot-a" />);
        expect(h).toContain('background view out of date — press Make background view');
        expect(h).not.toContain('Sent: background');
    });

    it('a shot with no coverage shows nothing (card looks as before)', () => {
        expect(renderToStaticMarkup(<ShotBlockingWords shotId="shot-x" />)).toBe('');
    });
});

describe('filenames: slugged + deduplicated (t_7057ec56)', () => {
    it('character filename uses character name (owner #16: background.jpg)', async () => {
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', compose);
        const r = shotSentRefs('shot-a')!;
        // Background: hardcoded to 'background.jpg' (owner #16)
        expect(r.refs[0].filename).toBe('background.jpg');
        // Character: character name "Conductor" → "conductor.jpg" (not from label)
        expect(r.refs[1].filename).toBe('conductor.jpg');
    });

    it('duplicate filenames get -2 suffix (owner #16: collision handling)', async () => {
        // Create a fixture where two characters have the same slugged name
        const p = fixture({ cast: [['cond1', 'Conductor'], ['cond2', 'Conductor']] });
        useProjectStore.setState({ project: p } as never);
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', compose);
        const r = shotSentRefs('shot-a')!;
        // First Conductor gets "conductor.jpg", second gets "conductor-2.jpg"
        const conductorRefs = r.refs.filter(x => x.kind === 'character');
        expect(conductorRefs[0].filename).toBe('conductor.jpg');
        expect(conductorRefs[1].filename).toBe('conductor-2.jpg');
    });

    it('same media key sent only once (shotReferenceKeys already de-dups)', async () => {
        // Create a fixture where two characters share the same media key
        const p = fixture({
            cast: [['cond1', 'Conductor'], ['cond2', 'Conductor']],
            face: 'bible-img:proj-c:cond:shared',
        });
        // Both characters point to the same media
        p.bibleEntities = [
            { id: 'loc-hall', name: 'INT. CONCERT HALL', type: 'location', media: { worldRef: WORLD },
                set3d: { status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: { w: 8, d: 6, h: 3, camX: 4, camY: 5 } } },
            { id: 'cond1', name: 'Conductor', type: 'character', media: { imageRef: 'bible-img:proj-c:cond:shared' } },
            { id: 'cond2', name: 'Conductor', type: 'character', media: { imageRef: 'bible-img:proj-c:cond:shared' } },
        ] as never;
        useProjectStore.setState({ project: p } as never);
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', compose);
        const r = shotSentRefs('shot-a')!;
        // Only ONE character ref should be sent (same media key deduplicated by shotReferenceKeys)
        const characterRefs = r.refs.filter(x => x.kind === 'character');
        expect(characterRefs.length).toBe(1);
        expect(characterRefs[0].mediaKey).toBe('bible-img:proj-c:cond:shared');
    });

    it('filename collision loop: a.jpg, a.jpg, a-2.jpg → three different names', async () => {
        // Three characters all slug to "a.jpg"
        const p = fixture({ cast: [['a1', 'A'], ['a2', 'A'], ['a3', 'A']] });
        useProjectStore.setState({ project: p } as never);
        await A.makeShotBackgroundCrop('scene-1', 'l1', 'start', compose);
        const r = shotSentRefs('shot-a')!;
        const charRefs = r.refs.filter(x => x.kind === 'character');
        expect(charRefs.length).toBe(3);
        expect(charRefs[0].filename).toBe('a.jpg');
        expect(charRefs[1].filename).toBe('a-2.jpg');
        expect(charRefs[2].filename).toBe('a-3.jpg');
    });
});
