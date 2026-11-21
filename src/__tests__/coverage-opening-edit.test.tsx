/* Job 17a — Floor plan: move / resize doors and windows, Shift/Ctrl multi-select.
   (a) snapping near the East wall → East, `at` kept inside the wall
   (b) resizing keeps the other end put and respects the minimum width
   (c) placeOpening changes only that id, as ONE undo step
   (d) an unknown id throws a plain sentence
   (e) placeFloorPlanThings with 2 pieces: one undo restores both
   (f) the panel: openings carry data-opening WITHOUT pointer-events:none when editable; pieces in true metres
   (g) the AD door: moveDoorOrWindow moves a door by name; readFloorPlan shows the new side */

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
        saveProject: async () => {}, loadProject: async () => null,
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    rectSides, openingEnds, snapOpeningToWall, resizeOpening, moveGroup, openingWords, slotOfCompass,
    MIN_DOOR_W, MIN_WINDOW_W, OPENING_CORNER_GAP_M, type SceneCoverage, type RoomOpening,
} from '@/lib/coverage';
import { pieceRect } from '@/lib/coverage/piece-rect';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { readSceneCoverage } from '@/components/coverage/coverage-actions';
import { placeOpening, placeFloorPlanThings } from '@/components/coverage/dance-actions';
import { moveDoorOrWindow, readFloorPlan } from '@/lib/assistant-director/ad-coverage-tools';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';

const BOX = { minX: 0, minY: 0, maxX: 8, maxY: 6 };
const DOOR: RoomOpening = { id: 'door-front', kind: 'door', side: 'North', at: 2.4, w: 0.9, name: 'front door' };
const WINDOW: RoomOpening = { id: 'win-east', kind: 'window', side: 'East', at: 3, w: 1.2, name: 'east window' };

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KITCHEN - DAY' },
    { id: 'a1', type: 'action', text: 'Maya pours coffee.' },
];

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: {
            id: 'kitchen', walls: rectSides(BOX, 'interior'), actors: [],
            openings: [{ ...DOOR }, { ...WINDOW }],
            pieces: [
                { id: 'piece-table', name: 'table', x: 4, y: 3, w: 2, d: 1 },
                { id: 'piece-sofa', name: 'sofa', x: 2, y: 4.5, w: 1.8, d: 0.9, rot: 90 },
            ],
        },
        setups: [], lines: [], actorPositions: {},
    };
}

function fixture(): Project {
    const p = createProject('Kitchen');
    const s1 = createScene('INT. KITCHEN - DAY', 0); s1.id = 'scene-1';
    p.scenes = [s1];
    p.shotRows = [];
    p.coverage = { 'scene-1': coverage() };
    return p;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Kitchen', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

const plan = () => readSceneCoverage('scene-1')!.floorPlan;
const opening = (id: string) => plan().openings!.find((o) => o.id === id)!;

describe('(a) snapOpeningToWall', () => {
    it('a point near the East wall lands on East, `at` measured from the North corner', () => {
        expect(snapOpeningToWall(BOX, { x: 7.7, y: 2 }, 1)).toEqual({ side: 'East', at: 2 });
    });
    it('`at` is clamped so the opening stays inside the wall, ≥ 0.05 m from the corner', () => {
        const s = snapOpeningToWall(BOX, { x: 7.9, y: 5.8 }, 1);
        expect(s.side).toBe('East');
        expect(s.at).toBeCloseTo(6 - 0.5 - OPENING_CORNER_GAP_M, 6);
        const n = snapOpeningToWall(BOX, { x: 0.1, y: -0.2 }, 0.9);
        expect(n.side).toBe('North');
        expect(n.at).toBeCloseTo(0.45 + OPENING_CORNER_GAP_M, 6);
    });
    it('South and West are measured from their own start corner (East, South)', () => {
        expect(snapOpeningToWall(BOX, { x: 6, y: 5.9 }, 1)).toEqual({ side: 'South', at: 2 });
        expect(snapOpeningToWall(BOX, { x: 0.1, y: 4 }, 1)).toEqual({ side: 'West', at: 2 });
    });
});

describe('(b) resizeOpening', () => {
    it('dragging end b keeps end a fixed (±0.01 m)', () => {
        const [a0] = openingEnds(BOX, DOOR);
        const r = resizeOpening(BOX, DOOR, 'b', { x: 3.5, y: 0.2 });
        const [a1, b1] = openingEnds(BOX, { ...DOOR, ...r });
        expect(Math.hypot(a1.x - a0.x, a1.y - a0.y)).toBeLessThan(0.01);
        expect(b1.x).toBeCloseTo(3.5, 2);
        expect(r.w).toBeCloseTo(3.5 - 1.95, 2);
    });
    it('dragging end a keeps end b fixed; a door never goes under 0.5 m, a window under 0.3 m', () => {
        const [, b0] = openingEnds(BOX, DOOR);
        const r = resizeOpening(BOX, DOOR, 'a', { x: 2.8, y: 0 });   // past the other end
        const [, b1] = openingEnds(BOX, { ...DOOR, ...r });
        expect(Math.hypot(b1.x - b0.x, b1.y - b0.y)).toBeLessThan(0.01);
        expect(r.w).toBeCloseTo(MIN_DOOR_W, 6);
        const wr = resizeOpening(BOX, WINDOW, 'b', { x: 8, y: 0 });
        expect(wr.w).toBeCloseTo(MIN_WINDOW_W, 6);
        const [wa0] = openingEnds(BOX, WINDOW), [wa1] = openingEnds(BOX, { ...WINDOW, ...wr });
        expect(Math.hypot(wa1.x - wa0.x, wa1.y - wa0.y)).toBeLessThan(0.01);
    });
    it('never past the corner', () => {
        const r = resizeOpening(BOX, DOOR, 'b', { x: 20, y: 0 });
        expect(r.at + r.w / 2).toBeCloseTo(8 - OPENING_CORNER_GAP_M, 6);
    });
});

describe('moveGroup + words', () => {
    it('moves every item by the same step, cut so all stay inside the room', () => {
        const out = moveGroup([{ id: 'a', x: 1, y: 1 }, { id: 'b', x: 7, y: 2 }], 3, 0.5, BOX);
        expect(out).toEqual([{ id: 'a', x: 2, y: 1.5 }, { id: 'b', x: 8, y: 2.5 }]);
    });
    it('names an opening plainly', () => {
        expect(openingWords({}, DOOR)).toBe('front door · North side · 0.9 m wide · 2.4 m from the West corner');
        expect(openingWords({}, WINDOW)).toBe('east window · East side · 1.2 m wide · 3 m from the North corner');
        expect(slotOfCompass({}, 'the east wall')).toBe('East');
        expect(slotOfCompass({ northDeg: 90 }, 'North')).toBe('East');
    });
});

describe('(c)(d) placeOpening — ONE undo step, by id', () => {
    it('changes only that id; one undo restores the old side, at and w', () => {
        const winBefore = { ...opening('win-east') };
        placeOpening('scene-1', { ...DOOR, side: 'East', at: 1, w: 1.2 });
        expect(opening('door-front')).toMatchObject({ side: 'East', at: 1, w: 1.2, name: 'front door' });
        expect(opening('win-east')).toEqual(winBefore);
        expect(undoCoverage().ok).toBe(true);
        expect(opening('door-front')).toMatchObject({ side: 'North', at: 2.4, w: 0.9 });
        expect(undoCoverage().ok).toBe(false);   // it was ONE step
    });
    it('an unknown id throws a plain sentence, and nothing changes', () => {
        const before = JSON.stringify(plan());
        expect(() => placeOpening('scene-1', { ...DOOR, id: 'door-nope', name: 'back door' })).toThrow('There is no door or window "back door" in this room.');
        expect(JSON.stringify(plan())).toBe(before);
    });
    it('an opening past the corner throws in plain words', () => {
        expect(() => placeOpening('scene-1', { ...DOOR, at: 7.9 })).toThrow(/does not fit there: it would run past the corner/);
        expect(opening('door-front').at).toBe(2.4);
    });
});

describe('(e) placeFloorPlanThings — a multi-select move', () => {
    it('two pieces move together; one undo restores both', () => {
        const ps = plan().pieces!;
        const moved = moveGroup(ps, 1, -0.5, BOX);
        placeFloorPlanThings('scene-1', { pieces: moved });
        expect(plan().pieces!.map((p) => [p.id, p.x, p.y])).toEqual([['piece-table', 5, 2.5], ['piece-sofa', 3, 4]]);
        expect(plan().pieces!.find((p) => p.id === 'piece-sofa')).toMatchObject({ w: 1.8, d: 0.9, rot: 90 });
        expect(undoCoverage().ok).toBe(true);
        expect(plan().pieces!.map((p) => [p.id, p.x, p.y])).toEqual([['piece-table', 4, 3], ['piece-sofa', 2, 4.5]]);
        expect(undoCoverage().ok).toBe(false);
    });
    it('all or nothing: one that does not fit leaves the room as it was', () => {
        const before = JSON.stringify(plan());
        expect(() => placeFloorPlanThings('scene-1', { pieces: [{ ...plan().pieces![0], x: 5 }], openings: [{ ...DOOR, at: 50 }] })).toThrow(/front door/);
        expect(JSON.stringify(plan())).toBe(before);
    });
});

describe('(f) FloorPlanPanel', () => {
    const render = (editable: boolean) => renderToStaticMarkup(
        <FloorPlanPanel coverage={readSceneCoverage('scene-1')!} panelSize={{ w: 400, h: 600 }}
            onSetSetting={() => {}} onRotateCompass={() => {}} onDescribeSide={() => {}}
            {...(editable ? { onPlaceOpening: () => {}, onPlacePiece: () => {}, onPlaceFloorPlanThings: () => {} } : {})} />,
    );
    const openingTag = (html: string, id: string) => html.match(new RegExp(`<g[^>]*data-opening="${id}"[^>]*>`))![0];
    it('openings are touchable when editable (no pointer-events:none), read-only otherwise', () => {
        const html = render(true);
        for (const id of ['door-front', 'win-east']) expect(openingTag(html, id)).not.toMatch(/pointer-events:\s*none/);
        const ro = render(false);
        expect(openingTag(ro, 'door-front')).toMatch(/pointer-events:\s*none/);
    });
    it('pieces draw in true metres (the 2 × 1 m table is 2 × 1 in the plan)', () => {
        const html = render(true);
        const table = pieceRect({ id: 't', name: 'table', x: 4, y: 3, w: 2, d: 1 });
        expect(table).toMatchObject({ w: 2, d: 1 });
        expect(html).toMatch(/<g data-piece="piece-table"[^>]*><rect x="3" y="2.5" width="2" height="1"/);
        // the turned sofa: 1.8 × 0.9 turned 90° = 0.9 wide, 1.8 deep
        expect(html).toMatch(/<g data-piece="piece-sofa"[^>]*><rect[^>]*width="0.9" height="1.8"/);
    });
});

describe('(g) the AD door', () => {
    it('moves the front door by name to the East wall, 1 m from the corner, 1.2 m wide; readFloorPlan shows it', async () => {
        const res = await moveDoorOrWindow.run({ scene: '1', opening: 'the front door', side: 'East wall', fromCorner: 1, width: 1.2 });
        expect(res.ok).toBe(true);
        expect(opening('door-front')).toMatchObject({ side: 'East', at: 1, w: 1.2 });
        const read = await readFloorPlan.run({ scene: '1' });
        expect(read.ok).toBe(true);
        const ops = (read.data as { openings: { id: string; kind: string; name: string; side: string; at: number; w: number }[] }).openings;
        expect(ops.find((o) => o.id === 'door-front')).toMatchObject({ kind: 'door', name: 'front door', side: 'East', at: 1, w: 1.2 });
        expect(undoCoverage().ok).toBe(true);   // the AD step = ONE undo, same action as the mouse
        expect(opening('door-front')).toMatchObject({ side: 'North', at: 2.4, w: 0.9 });
    });
    it('a name that is not there is refused in plain words', async () => {
        const res = await moveDoorOrWindow.run({ scene: '1', opening: 'garage door', side: 'East' });
        expect(res.ok).toBe(false);
        expect(res.message).toMatch(/no door or window called "garage door"/);
    });
});
