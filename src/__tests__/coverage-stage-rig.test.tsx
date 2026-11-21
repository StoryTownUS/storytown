/* t_d970551b — stage lighting rig (owner 2026-10-29: "Stage lighting, like for theatre and orchestra work. They're up
   high in the grid, so it's not just one, it's a bunch of them pointing in one direction.")
   - 4 ready-made banks on the Lamps shelf (wash front / top, backlight, coloured wash), each ONE light (one id, one dot)
   - the diagram draws a bar of small lamps + ONE wide beam; moving the dot moves the whole bar
   - words through lightWords (same path as every light); the AD finds it by alias ("lighting rig") */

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
    LIGHT_LIBRARY, lightPreset, findLightPreset, lightFromLibrary, lightWords, bankShape, bankWidthM, spreadOfLight,
} from '@/lib/coverage';
import { addLibraryLight } from '@/components/coverage/dance-actions';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';
import type { ADTool } from '@/lib/assistant-director/ad-types';
import { addLibraryLightTool, moveCoverageLight, aimCoverageLight, setCoverageLight, swapCoverageLight } from '@/lib/assistant-director/ad-coverage-tools';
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
/** Run a tool the way the AD does: the tool, then its read-back (ad-change-check). */
async function ad(t: ADTool, args: Record<string, unknown>) {
    return confirmChange(t.key, { scene: 'scene-1', ...args }, await t.run({ scene: 'scene-1', ...args }));
}
const checked = (r: { ok: boolean; message: string }) => {
    expect(r.ok, r.message).toBe(true);
    expect(r.message).toMatch(/Checked:/);
};

const BANKS = ['stage-wash-front', 'stage-wash-top', 'stage-backlight', 'stage-wash-colour'] as const;
const PEOPLE = HALL.actors.map((a) => ({ name: a.name, x: a.x, y: a.y }));
/** A bank at (x, y) aimed `aimDeg` (plan degrees: 270 = toward the stage end / North). */
const bankAt = (preset: string, x: number, y: number, aimDeg: number, extra = {}) => {
    const p = lightPreset(preset);
    return { id: `light-${preset}`, name: p.name, preset, kind: p.kind, warmth: p.warmth, quality: p.quality, x, y, aimDeg, above: true, ...extra };
};

describe('the library: four stage banks on the Lamps shelf', () => {
    it('each is one ready-made light with a bank, a beam aim and its aliases; the stage spot stays the single spot', () => {
        for (const id of BANKS) {
            const p = lightPreset(id);
            expect(p.shelf, id).toBe('lamp');
            expect(p.kind, id).toBe('stage-light');
            expect(p.spread, id).toBe('beam');       // one aim the user turns
            expect(p.bank, id).toBeTruthy();
            expect(p.above, id).toBe(true);
        }
        expect(lightPreset('stage-spot').bank).toBeUndefined();
        expect(findLightPreset('stage spot').id).toBe('stage-spot');
        expect(findLightPreset('a spotlight').id).toBe('stage-spot');
        const want: Record<string, string> = {
            'stage lights': 'stage-wash-front', 'stage lighting': 'stage-wash-front', 'lighting rig': 'stage-wash-front',
            'lighting grid': 'stage-wash-front', truss: 'stage-wash-front', wash: 'stage-wash-front', 'front of house': 'stage-wash-front',
            FOH: 'stage-wash-front', 'concert lighting': 'stage-wash-front', 'theatre lights': 'stage-wash-front',
            'top light': 'stage-wash-top', 'stage wash, top': 'stage-wash-top', backlight: 'stage-backlight', 'rim light': 'stage-backlight',
            'coloured stage wash': 'stage-wash-colour', 'colored wash': 'stage-wash-colour',
            'add stage lights over the orchestra': 'stage-wash-front',
        };
        for (const [w, id] of Object.entries(want)) expect(findLightPreset(w).id, w).toBe(id);
    });
    it('no alias is in two presets (the whole library)', () => {
        const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const seen = new Map<string, string>();
        for (const p of LIGHT_LIBRARY) for (const a of new Set([p.name, ...p.aliases].map(norm))) {
            expect(seen.get(a), `${a}: ${seen.get(a)} and ${p.id}`).toBeUndefined();
            seen.set(a, p.id);
        }
    });
});

describe('the bar: ONE light, many lamps, one wide beam', () => {
    it('a bar 4 m wide across its aim (smaller rooms: sized from the room), lamps centred on the dot', () => {
        const s = bankShape(HALL, bankAt('stage-wash-front', 20, 20, 270))!;
        expect(s.widthM).toBe(4);
        expect(s.lamps).toHaveLength(6);
        const xs = s.lamps.map((q) => q.x), ys = s.lamps.map((q) => q.y);
        expect(new Set(ys)).toEqual(new Set([20]));       // aimed North → the bar runs East-West
        expect(Math.min(...xs)).toBeGreaterThan(18);
        expect(Math.max(...xs)).toBeLessThan(22);
        expect(s.beam.every((q) => q.y <= 20)).toBe(true); // the beam goes the aim's way
        expect(bankShape(HALL, bankAt('stage-wash-top', 20, 20, 270))!.lamps).toHaveLength(8); // a grid: two rows
        const small = { walls: [{ id: '1', name: 'w', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }, { id: '2', name: 'w', a: { x: 3, y: 0 }, b: { x: 3, y: 5 } }] };
        expect(bankWidthM(small)).toBe(1.8);
        expect(bankShape(HALL, { x: 1, y: 1, aimDeg: 0, preset: 'stage-spot' })).toBeNull();
    });
    it('one dot = one light id: added once, moving it moves the whole bar, the AD moves / aims / warms / swaps it', async () => {
        const saved = addLibraryLight('scene-1', 'stage-wash-front', { at: 'the back' });
        const banks = plan().lights!.filter((l) => l.preset === 'stage-wash-front');
        expect(banks).toHaveLength(1);
        expect(saved.id).toBe('light-stage-wash-front');
        expect(spreadOfLight(saved)).toBe('beam');
        const before = bankShape(plan(), saved)!;
        checked(await ad(moveCoverageLight, { light: 'stage wash, front', at: 'by the conductor' }));
        const moved = plan().lights!.find((l) => l.id === saved.id)!;
        expect(plan().lights!.filter((l) => l.preset === 'stage-wash-front')).toHaveLength(1);
        const after = bankShape(plan(), moved)!;
        const dx = moved.x - saved.x, dy = moved.y - saved.y;
        expect(Math.hypot(dx, dy)).toBeGreaterThan(1);
        after.lamps.forEach((q, i) => { expect(q.x).toBeCloseTo(before.lamps[i].x + dx, 2); expect(q.y).toBeCloseTo(before.lamps[i].y + dy, 2); });
        checked(await ad(aimCoverageLight, { light: 'stage wash, front', at: 'the horn section' }));
        checked(await ad(setCoverageLight, { light: 'stage wash, front', warmth: 'warm' }));
        expect(plan().lights!.find((l) => l.id === saved.id)!.warmth).toBe('warm');
        checked(await ad(swapCoverageLight, { light: 'stage wash, front', for: 'backlight' }));
        expect(plan().lights!.filter((l) => l.preset === 'stage-backlight')).toHaveLength(1);
    });
    it('the AD "add stage lights / a lighting rig" = the button: the same saved light', async () => {
        const r = await ad(addLibraryLightTool, { light: 'lighting rig', at: 'the back' });
        // addLibraryLight is self-checked (ad-change-check SELF_CHECKED): it reads the saved light back itself
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/^The stage wash, front is on the floor plan/);
        const byAd = plan().lights!.find((x) => x.id === 'light-stage-wash-front')!;
        useProjectStore.setState({ project: fixture() });
        addLibraryLight('scene-1', 'stage-wash-front', { at: 'the back' });
        expect(plan().lights!.find((x) => x.id === 'light-stage-wash-front')).toEqual(byAd);
    });
    it('the diagram draws a bar of small lamps and ONE wide beam (no spot cone), one drag dot', () => {
        addLibraryLight('scene-1', 'stage-wash-front', { at: 'the back' });
        const noop = () => {};
        const h = renderToStaticMarkup(<BlockingDiagram coverage={cov()} start={null} shot={null} modelGets={null} chainChoices={[]}
            fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop} onClearMove={noop} onChain={noop}
            onSetActorMove={noop} onPlaceLight={noop} onAddLibraryLight={noop} {...({} as Record<string, never>)} />);
        const g = h.slice(h.indexOf('data-light="light-stage-wash-front"'));
        const one = g.slice(0, g.indexOf('data-light-drag='));
        expect(one).toContain('data-light-bank="light-stage-wash-front"');
        expect(one.match(/data-bank-lamp=""/g)).toHaveLength(6);
        expect(one.match(/data-light-bank-beam=""/g)).toHaveLength(1);
        expect(one).not.toContain('data-light-cone');
        expect(h.match(/data-light-drag="light-stage-wash-front"/g)).toHaveLength(1);
        expect(h.match(/data-light-aim="light-stage-wash-front"/g)).toHaveLength(1);
    });
});

describe('the words (lightWords, the same path as every light)', () => {
    // the camera at the back of the hall looking at the stage; the conductor at (20, 13.5)
    const w = (preset: string, x: number, y: number, aimDeg: number, extra = {}, mm: number | null = 24) =>
        lightWords(bankAt(preset, x, y, aimDeg, extra), CAM, { plan: HALL, mm, people: PEOPLE });
    it('front, top, back, coloured: the designed sentences, who it falls on', () => {
        expect(w('stage-wash-front', 20, 16, 270)).toBe(
            'a bank of stage lights hung high on the overhead grid, angled down onto conductor from the front, the lamps in the centre of the frame, even hard light, faint beams in the air');
        expect(w('stage-wash-top', 20, 13.5, 270)).toMatch(/^a grid of stage lights straight overhead, .*even hard top light falling straight down onto conductor, faint beams in the air$/);
        expect(w('stage-backlight', 20, 11.5, 90)).toMatch(/^a row of stage lights hung high behind conductor, .*hard rim light on the edges, beams visible in the haze$/);
        expect(w('stage-wash-colour', 20, 16, 270)).toMatch(/^a bank of coloured stage lights hung high on the overhead grid, washing conductor in blue light from the front.*, faint blue beams in the air$/);
        expect(w('stage-wash-colour', 20, 16, 270, { warmth: 'warm' })).toContain('in amber light');
        expect(w('stage-wash-front', 20, 16, 270, { warmth: 'warm' })).toContain('even hard warm light');
        expect(w('stage-wash-front', 24, 24, 270)).toContain('onto the stage');        // nobody in its beam
        expect(w('stage-wash-front', 20, 16, 270)).not.toMatch(COORDS);
    });
    it('said only when the camera sees the bar or its lit area; an off bank says nothing', () => {
        // behind the camera, aimed away: nothing of it is in the lens
        expect(w('stage-wash-front', 20, 33, 90)).toBe('');
        // no lens checked (old callers): always said
        expect(w('stage-wash-front', 20, 33, 90, {}, null)).toMatch(/^a bank of stage lights/);
        addLibraryLight('scene-1', 'stage-backlight', { at: 'the back' });
        expect(plan().lights!.filter((l) => l.preset === 'stage-backlight')).toHaveLength(1);
    });
});
