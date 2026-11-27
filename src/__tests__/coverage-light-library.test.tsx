/* cov-light-library — the ready-made LIGHTS (owner 2026-10-29: "two kinds of light source, natural and lamps,
   with different qualities (harsh…). Predetermined, pre-designed by us, the same way we predetermined the floor plans").
   - LIGHT_LIBRARY: two shelves (Natural, Lamps), every preset = name + kind + warmth + quality + above + aim
   - every preset produces picture words that NAME it (lightWords), no numbers
   - natural light needs a window indoors (or is outdoors); "sun through a window" needs a window, always
   - Blocking "+ Light" picks from the library (no free-typed light); one Ctrl+Z undoes an add
   - the AD ("add a table lamp by the piano") = the button: the same function, the same saved light */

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
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/storyboard' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { SceneCoverage, CoverageLine } from '@/lib/coverage/model';
import type { FloorPlan, RoomOpening } from '@/lib/coverage/types';
import {
    LIGHT_LIBRARY, LIGHT_SHELVES, lightPreset, findLightPreset, lightFromLibrary, libraryLightProblem, lightWords, windowsLitBy,
} from '@/lib/coverage';
import { addLibraryLight } from '@/components/coverage/dance-actions';
import { addLibraryLightTool } from '@/lib/assistant-director/ad-coverage-tools';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';
import { HALL } from './coverage-fixture';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - DAY' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });
const EAST_WINDOW: RoomOpening = { id: 'win-east', kind: 'window', side: 'East', at: 13.5, w: 1.5, name: 'window' };
const PIANO = { id: 'piece-piano', name: 'piano', x: 36, y: 12 };

function coverage(openings: RoomOpening[] = [EAST_WINDOW]): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL, openings, pieces: [PIANO] },
        setups: [{ id: 's1a', label: '', x: 20, y: 31, aim: { x: 20, y: 6 }, subjectIds: ['conductor'], lineIds: [], order: 1 }],
        lines: [{ id: 'l1', sceneId: 'scene-1', setupId: 's1a', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-a' } as CoverageLine],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    } as SceneCoverage;
}

function fixture(openings?: RoomOpening[]): Project {
    const p = createProject('Klotho');
    p.id = 'proj-klotho';
    const s1 = createScene('INT. KLOTHO HALL - DAY', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor'];
    p.scenes = [s1];
    p.bibleEntities = [{ id: 'conductor', name: 'Conductor', type: 'character' }] as never;
    p.shotRows = [createShotRow('scene-1', 0, 'Wide of the hall', { id: 'shot-a', shotFraming: 'WS', focalLength: '24mm', movement: 'static', sourceLineIds: ['a1'] })];
    p.coverage = { 'scene-1': coverage(openings) };
    return p;
}

beforeEach(() => {
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Klotho', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

const cov = () => useProjectStore.getState().project!.coverage!['scene-1'];
const plan = () => cov().floorPlan as FloorPlan;
const CAM = { x: 20, y: 31, aim: { x: 20, y: 6 } };
const COORDS = /\d|°|\bx\s*=|\by\s*=/;
const OUTDOORS: SceneCoverage = { ...coverage([]), floorPlan: { ...coverage([]).floorPlan, setting: 'exterior' } as SceneCoverage['floorPlan'] };

describe('the library: two shelves, every preset designed', () => {
    it('Natural has the six daylight / night looks, Lamps the practicals; each has kind, warmth, quality, above, aim', () => {
        const ids = (shelf: string) => LIGHT_LIBRARY.filter((p) => p.shelf === shelf).map((p) => p.id);
        expect(ids('natural')).toEqual(['noon-sun', 'golden-sun', 'overcast', 'blue-hour', 'moonlight', 'window-sun', 'lightning', 'city-glow', 'skylight']);
        expect(ids('lamp')).toEqual(expect.arrayContaining(['pendant', 'table-lamp', 'desk-lamp', 'fluorescent', 'candle', 'firelight', 'neon-sign', 'street-lamp', 'stage-spot']));
        expect(LIGHT_SHELVES.map((s) => s.label)).toEqual(['Natural', 'Lamps']);
        expect(new Set(LIGHT_LIBRARY.map((p) => p.id)).size).toBe(LIGHT_LIBRARY.length);
        for (const p of LIGHT_LIBRARY) {
            expect(['hard', 'soft', 'diffused']).toContain(p.quality);
            expect(['warm', 'cool', 'neutral']).toContain(p.warmth);
            expect(typeof p.above).toBe('boolean');
            expect(p.name.trim()).toBe(p.name);
            // Blocking v2 (b): city glow is natural light of the night city (kind streetlight)
            if (p.shelf === 'natural') expect(['sun', 'moon', 'streetlight']).toContain(p.kind); else expect(['sun', 'moon']).not.toContain(p.kind);
        }
        expect(lightPreset('noon-sun').quality).toBe('hard');
        expect(() => lightPreset('disco-ball')).toThrow(/not in the light library/);
    });

    it('finds a preset from words ("a table lamp", "harsh noon sun", "candles"), loud when there is none', () => {
        expect(findLightPreset('a table lamp').id).toBe('table-lamp');
        expect(findLightPreset('harsh noon sun').id).toBe('noon-sun');
        expect(findLightPreset('the candles').id).toBe('candle');
        expect(findLightPreset('golden hour').id).toBe('golden-sun');
        expect(findLightPreset('sun through the window').id).toBe('window-sun');
        expect(() => findLightPreset('disco ball')).toThrow(/no "disco ball" in the light library.*table lamp/);
    });
});

describe('every preset produces words that name it', () => {
    it('indoors (a window for the natural ones) and outdoors: words, no numbers, the preset named', () => {
        for (const p of LIGHT_LIBRARY) {
            const scenes = p.id === 'window-sun' || p.indoorsOnly ? [coverage()] : [coverage(), OUTDOORS];
            for (const c of scenes) {
                const l = lightFromLibrary(c, p.id);
                expect(l).toMatchObject({ preset: p.id, kind: p.kind, warmth: p.warmth, quality: p.quality });
                const w = lightWords(l, CAM, { plan: c.floorPlan as FloorPlan, subject: 'the conductor' });
                expect(w, p.id).toContain(p.words);
                expect(w, p.id).not.toMatch(COORDS);
                // mass nouns / plurals / words with their own article take no "a"; flicker may lead
                if (p.mass || p.plural) expect(w.startsWith(p.words) || w.startsWith(`flickering ${p.words}`), `${p.id}: ${w}`).toBe(true);
                else expect(w, p.id).toMatch(/^an? /);
            }
        }
    });

    it('a few exact sentences', () => {
        const words = (c: SceneCoverage, id: string, opts: Parameters<typeof lightFromLibrary>[2] = {}) =>
            lightWords(lightFromLibrary(c, id, opts), CAM, { plan: c.floorPlan as FloorPlan, subject: 'the conductor' });
        expect(words(OUTDOORS, 'noon-sun')).toBe('harsh noon sunlight shines on the conductor from above');
        // Blocking v2 (b) — owner-asked changes: the sun stands outside and says its shadows; lamps say how they spread
        expect(words(coverage(), 'window-sun')).toBe('warm hard sunlight comes through the window on the East side, from frame-right, long low shadows');
        expect(words(coverage(), 'table-lamp', { at: 'by the piano' })).toBe('a warm soft table lamp glows by the piano, lighting everything around it');
        expect(words(coverage(), 'candle', { at: 'by the piano' })).toBe('warm soft flickering candlelight glows by the piano, lighting everything around it');
        expect(words(coverage(), 'stage-spot')).toBe('a hard white stage spotlight beam shines from above');
    });
});

describe('natural light needs a window indoors, or is outdoors', () => {
    it('sun through a window: indoors it stands OUTSIDE facing the window; with no window, or outdoors, it is refused loudly', () => {
        const l = lightFromLibrary(coverage(), 'window-sun');
        expect(l).toMatchObject({ kind: 'sun', x: 40.6, y: 13.5 });   // on the ring, opposite the East window (t_0f8c7b74: slim ring)
        expect(l.windowId).toBeUndefined();                          // the window follows from where the sun is
        expect(windowsLitBy(plan(), l).map((o) => o.id)).toEqual(['win-east']);
        // a picked window still wins (saved)
        expect(lightFromLibrary(coverage(), 'window-sun', { windowId: 'win-east' }).windowId).toBe('win-east');
        expect(() => lightFromLibrary(coverage([]), 'window-sun')).toThrow(/needs a window.*no window/);
        expect(() => lightFromLibrary(OUTDOORS, 'window-sun')).toThrow(/outdoors/);
        expect(libraryLightProblem(coverage([]).floorPlan as FloorPlan, 'window-sun')).toMatch(/no window/);
        expect(libraryLightProblem(coverage().floorPlan as FloorPlan, 'window-sun')).toBeNull();
    });
    it('other natural looks: indoors they stand outside the window side (none = refused); outdoors no window', () => {
        const g = lightFromLibrary(coverage(), 'golden-sun');   // its own side (West) has no window → the East window's side
        expect(g.x).toBe(40.6);
        expect(windowsLitBy(plan(), g).map((o) => o.id)).toEqual(['win-east']);
        expect(() => lightFromLibrary(coverage([]), 'moonlight')).toThrow(/no window/);
        const out = lightFromLibrary(OUTDOORS, 'golden-sun');
        expect(out.windowId).toBeUndefined();
        expect(out.above).toBeFalsy();                       // a low sun comes from a side, not from above
        expect(lightFromLibrary(OUTDOORS, 'noon-sun').above).toBe(true);
        // a picked window that is a door is refused
        expect(() => lightFromLibrary(coverage([{ ...EAST_WINDOW, id: 'door', kind: 'door' }]), 'window-sun', { windowId: 'door' })).toThrow(/not a window|no window/);
        // lamps need no window
        expect(libraryLightProblem(coverage([]).floorPlan as FloorPlan, 'table-lamp')).toBeNull();
    });
});

describe('Blocking "+ Light" = the library; the AD = the same function', () => {
    it('adds a preset as ONE undo step, ids by preset (a second table lamp gets its own id)', () => {
        const before = JSON.stringify(plan().lights ?? []);
        const l = addLibraryLight('scene-1', 'table-lamp', { at: 'by the piano' });
        expect(l.id).toBe('light-table-lamp');
        expect(plan().lights!.find((x) => x.id === l.id)).toMatchObject({ preset: 'table-lamp', name: 'table lamp' });
        const l2 = addLibraryLight('scene-1', 'table-lamp', {});
        expect(l2.id).toBe('light-table-lamp-2');
        undoCoverage();
        expect(plan().lights!.some((x) => x.id === 'light-table-lamp-2')).toBe(false);
        undoCoverage();
        expect(JSON.stringify(plan().lights ?? [])).toBe(before);
    });

    it('the AD "add a table lamp by the piano" = the button: the same saved light, the same words', async () => {
        const r = await addLibraryLightTool.run({ scene: '1', light: 'a table lamp', at: 'by the piano' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/^The table lamp is on the floor plan, .*piano/);
        expect(r.message).not.toMatch(COORDS);
        const byAd = plan().lights!.find((x) => x.id === 'light-table-lamp')!;
        useProjectStore.setState({ project: fixture() });
        addLibraryLight('scene-1', 'table-lamp', { at: 'by the piano' });
        expect(plan().lights!.find((x) => x.id === 'light-table-lamp')).toEqual(byAd);
        // through a window by words; a light that is not in the library is refused and changes nothing
        expect((await addLibraryLightTool.run({ scene: '1', light: 'sun through a window', throughWindow: 'the east window' })).ok).toBe(true);
        const was = JSON.stringify(plan().lights);
        const bad = await addLibraryLightTool.run({ scene: '1', light: 'disco ball' });
        expect(bad.ok).toBe(false);
        expect(bad.message).toMatch(/light library/);
        expect(JSON.stringify(plan().lights)).toBe(was);
    });

    it('the Lights row: "+ Light" is a library picker (Natural / Lamps), no free-typed light name', () => {
        const noop = () => {};
        const h = renderToStaticMarkup(<BlockingDiagram coverage={cov()} start={null} shot={null} modelGets={null} chainChoices={[]}
            fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop} onClearMove={noop} onChain={noop}
            onSetActorMove={noop} onPlaceLight={noop} onAddLibraryLight={noop} {...({} as Record<string, never>)} />);
        expect(h).toContain('data-blocking-add-light=""');
        expect(h).toContain('+ Light');
        expect(h).not.toContain('aria-label="Light name"');
    });
});
