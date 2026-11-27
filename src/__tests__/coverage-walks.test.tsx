/* Coverage cov-walks — curved walks + the walk's way RECORDED (owner 2026-10-29).
   Owner ruling (10-29): walk WORDS stay place-names ("walks from the podium to the piano") — NO frame left/right
   words (that is the model's side, later). KEEP: straight / curve (arc) / zigzag walk paths, E→W said by places,
   the walk recorded in the data, drawn on the diagram, the AD door. The app records the math; words stay places.
   1. The math knows which way a walk crosses each camera's frame (opposite cameras = opposite ways) — math only.
   2. Walks get the camera's path shapes; the shape is saved; the words name it ("arcs from the East side …").
   3. AD door = the same function, the same words as the diagram; "left to right during 1D" lands on the plan
      from 1D's camera. One Ctrl+Z.
   4. The diagram draws the curve + its arrowhead. Never a number in the words. */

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
const saved = new Map<string, string>();
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async (p: { id: string }) => { saved.set(p.id, JSON.stringify(p)); },
        loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
        deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    walkWords, shotFrameWords, walkDirection, walkEndToward, parseWalkWay, parseWalkShape, placeOnPlan, setActorMoveOp,
    type CameraPose, type CameraSetup, type SceneCoverage,
} from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { readSceneCoverage } from '@/components/coverage/coverage-actions';
import { modelGetsOf, setShotActorMove, shotStartOf } from '@/components/coverage/dance-actions';
import { moveCharacterDuringShot } from '@/lib/assistant-director/ad-coverage-tools';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const IDS = LINES.map((l) => l.id);
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

const PODIUM = { id: 'piece-podium', name: 'podium', x: 20, y: 13.5 };
const PIANO = { id: 'piece-piano', name: 'piano', x: 30, y: 13 };
/** 1D = the REVERSE of 1A: from the back of the hall looking toward the front. */
const SETUP_1D: CameraSetup = {
    id: 's1d', label: '1D', framing: 'WS', lens: '24mm', x: 20, y: 2, aim: { x: 20, y: 30 },
    subjectIds: ['conductor'], lineIds: ['l4'], order: 4,
};
const POSE_1A: CameraPose = { x: SETUP_1A.x, y: SETUP_1A.y, aim: { ...SETUP_1A.aim } };
const POSE_1D: CameraPose = { x: SETUP_1D.x, y: SETUP_1D.y, aim: { ...SETUP_1D.aim } };

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL, pieces: [PODIUM, PIANO] },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C, SETUP_1D].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-2' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-3' },
            { id: 'l4', sceneId: 'scene-1', setupId: 's1d', size: 'WS', start: at('d1'), end: at('d1'), status: 'approved', shotId: 'shot-4' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}

function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor'];
    p.scenes = [s1];
    p.shotRows = [
        createShotRow('scene-1', 0, 'The hall', { id: 'shot-1', shotFraming: 'WS', focalLength: '24mm' }),
        createShotRow('scene-1', 1, 'The conductor', { id: 'shot-2', shotFraming: 'MS', focalLength: '50mm' }),
        createShotRow('scene-1', 2, 'The horns', { id: 'shot-3', shotFraming: 'CU', focalLength: '85mm' }),
        createShotRow('scene-1', 3, 'The hall reversed', { id: 'shot-4', shotFraming: 'WS', focalLength: '24mm' }),
    ];
    p.bibleEntities = [{ id: 'conductor', name: 'Conductor', type: 'character' } as never];
    p.coverage = { 'scene-1': coverage() };
    return p;
}

beforeEach(() => {
    saved.clear();
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});

const cov = () => readSceneCoverage('scene-1')!;
/** "(4,3)", "4, 3 m", "x 4" — any spot said as numbers. */
const COORDS = /\(?-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\)?|\d+(\.\d+)?\s*m\b|metre/;
/** Owner 10-29: no frame left/right words in a walk. */
const FRAME_WAY = /left to right|right to left|frame|toward the camera|away from the camera/;
const noop = () => {};

function diagram(lineId: string) {
    return renderToStaticMarkup(<BlockingDiagram coverage={cov()} start={shotStartOf('scene-1', lineId)} shot={null} modelGets={null}
        chainChoices={[]} fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop}
        onClearMove={noop} onChain={noop} onSetActorMove={noop} />);
}
const walksLine = (h: string) => (h.match(/data-blocking-walks="">([\s\S]*?)<\/div>/)?.[1] ?? '').replace(/<[^>]+>/g, '');

describe('1 · the math records which way a walk crosses each camera\'s frame (words stay places)', () => {
    it('the same walk from two opposite cameras goes the opposite way — in the math', () => {
        expect(walkDirection(POSE_1A, PODIUM, PIANO)).toBe('left-to-right');
        expect(walkDirection(POSE_1D, PODIUM, PIANO)).toBe('right-to-left');
        const front = { x: 20, y: 25 };
        expect(walkDirection(POSE_1A, PODIUM, front)).toBe('toward');
        expect(walkDirection(POSE_1D, PODIUM, front)).toBe('away');
        expect(walkDirection(POSE_1A, PODIUM, { x: 20.05, y: 13.45 })).toBeNull();   // a shuffle has no way
    });
    it('the words are places only, whatever the camera', () => {
        expect(walkWords(coverage(), PODIUM, PIANO, 'conductor')).toBe('walks from the podium to the piano');
        const c = setActorMoveOp(setActorMoveOp(coverage(), 'l1', 'conductor', { x: 30, y: 13, facingDeg: 0 }), 'l4', 'conductor', { x: 20, y: 13.5, facingDeg: 180 });
        const w1 = shotFrameWords(c, 'l1', IDS, { framing: 'WS', lensMm: 24 });
        const w4 = shotFrameWords(c, 'l4', IDS, { framing: 'WS', lensMm: 24 });
        expect(w1).toMatch(/The conductor walks from the podium to the piano\./);
        expect(w4).toMatch(/The conductor walks from the piano to the podium\./);
        expect(shotFrameWords(c, 'l1', IDS, { framing: 'WS', lensMm: 24, still: 'end' })).toMatch(/The conductor has walked from the podium to the piano\./);
        for (const w of [w1, w4]) expect(w).not.toMatch(/walks[^.]*(left to right|right to left|toward the camera|away from the camera)/);
    });
});

describe('2 · curved and zigzag walks (the camera\'s path shapes, one copy of the math)', () => {
    const EAST = { x: 39, y: 17 }, WEST = { x: 1, y: 17 };
    it('"arcs from the East side to the West side"; zigzags', () => {
        const c = coverage();
        expect(walkWords(c, EAST, WEST, 'conductor', { path: 'curve' })).toBe('arcs from the East side to the West side');
        expect(walkWords(c, PODIUM, PIANO, 'conductor', { path: 'zigzag' })).toBe('zigzags from the podium to the piano');
    });
    it('a walk keeps its shape when saved (straight is not saved); a bad shape is refused loudly', () => {
        const c = setActorMoveOp(coverage(), 'l1', 'conductor', { x: 1, y: 17, facingDeg: 180, path: 'curve' });
        expect(c.actorMoves?.l1?.conductor).toEqual({ x: 1, y: 17, facingDeg: 180, path: 'curve' });
        expect(setActorMoveOp(coverage(), 'l1', 'conductor', { x: 1, y: 17, facingDeg: 180, path: 'straight' }).actorMoves?.l1?.conductor).toEqual({ x: 1, y: 17, facingDeg: 180 });
        expect(() => setActorMoveOp(coverage(), 'l1', 'conductor', { x: 1, y: 17, facingDeg: 180, path: 'circle' as never })).toThrow(/straight, curve or zigzag/);
    });
    it('the next shot starts at the walk\'s END spot — the shape is not carried as a start', () => {
        setShotActorMove('scene-1', 'l1', 'conductor', { x: 30, y: 13, facingDeg: 0, path: 'curve' });
        const st = shotStartOf('scene-1', 'l4');
        const c = st.actors.find((a) => a.id === 'conductor')!;
        expect(c.start).toEqual({ x: 30, y: 13, facingDeg: 0 });
    });
    it('words → math: frame ways, shapes and compass sides', () => {
        expect(parseWalkWay('left to right')).toBe('left-to-right');
        expect(parseWalkWay('from right to left')).toBe('right-to-left');
        expect(parseWalkWay('toward the camera')).toBe('toward');
        expect(parseWalkWay('away from camera')).toBe('away');
        expect(parseWalkWay('the piano')).toBeNull();
        expect(parseWalkShape('in an arc')).toBe('curve');
        expect(parseWalkShape('arcs')).toBe('curve');
        expect(parseWalkShape('zig-zag')).toBe('zigzag');
        expect(parseWalkShape('straight')).toBe('straight');
        expect(() => parseWalkShape('loop the loop')).toThrow(/straight, curve \(arc\) or zigzag/);
        expect(placeOnPlan(coverage(), 'east')).toEqual({ point: EAST, name: 'the East side' });
        expect(placeOnPlan(coverage(), 'the West side').name).toBe('the West side');
        // "left to right" from 1A goes East; from the reverse (1D) it goes West — the plan spot is saved
        const e1 = walkEndToward(POSE_1A, PODIUM, 'left-to-right', coverage().floorPlan);
        const e4 = walkEndToward(POSE_1D, PODIUM, 'left-to-right', coverage().floorPlan);
        expect(e1.x).toBeGreaterThan(PODIUM.x);
        expect(e4.x).toBeLessThan(PODIUM.x);
        expect(walkDirection(POSE_1A, PODIUM, e1)).toBe('left-to-right');
        expect(walkDirection(POSE_1D, PODIUM, e4)).toBe('left-to-right');
        expect(() => walkEndToward(POSE_1A, { x: 39.8, y: 17 }, 'left-to-right', coverage().floorPlan)).toThrow(/no room/i);
    });
});

describe('3 · the AD door = the same function, the same words as the diagram', () => {
    it('"the conductor arcs from east to west during 1A": start + end + shape saved, place words, ONE undo', async () => {
        const r = await moveCharacterDuringShot.run({ scene: '1', shot: '1A', character: 'conductor', from: 'east', to: 'west', path: 'arc' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toBe('Conductor arcs from the East side to the West side during 1A.');
        expect(r.message).not.toMatch(COORDS);
        expect(cov().actorStarts?.l1?.conductor).toMatchObject({ x: 39, y: 17 });
        expect(cov().actorMoves?.l1?.conductor).toMatchObject({ x: 1, y: 17, path: 'curve' });
        expect(walksLine(diagram('l1'))).toBe('Conductor arcs from the East side to the West side');
        expect(modelGetsOf('scene-1', 'l1')).toMatch(/The conductor arcs from the East side to the West side\./);
        expect(undoCoverage().ok).toBe(true);
        expect(cov().actorStarts?.l1?.conductor).toBeUndefined();
        expect(cov().actorMoves?.l1?.conductor).toBeUndefined();
    });
    it('"walks left to right during 1D": the way becomes a spot on the plan from 1D\'s camera; the words stay places', async () => {
        const r = await moveCharacterDuringShot.run({ scene: '1', shot: '1D', character: 'conductor', way: 'left to right' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/^Conductor walks from the podium to .+ during 1D\.$/);
        expect(r.message).not.toMatch(COORDS);
        expect(r.message).not.toMatch(FRAME_WAY);
        expect(cov().actorMoves?.l4?.conductor?.x).toBeLessThan(PODIUM.x);   // West on the plan
        expect(walksLine(diagram('l4'))).toBe(r.message.replace(/ during 1D\.$/, ''));
    });
    it('a place and a way that disagree from this camera are refused loudly (nothing saved)', async () => {
        const r = await moveCharacterDuringShot.run({ scene: '1', shot: '1D', character: 'conductor', to: 'the piano', way: 'left to right' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/crosses frame right to left/);
        expect(cov().actorMoves ?? {}).toEqual({});
    });
    it('the shape picker (button) saves exactly what the AD saves', async () => {
        await moveCharacterDuringShot.run({ scene: '1', shot: '1A', character: 'conductor', to: 'the piano', path: 'zigzag' });
        const byAd = cov().actorMoves;
        expect(byAd?.l1?.conductor?.path).toBe('zigzag');
        undoCoverage();
        expect(cov().actorMoves?.l1).toBeUndefined();
        setShotActorMove('scene-1', 'l1', 'conductor', { ...byAd!.l1.conductor, path: undefined });
        setShotActorMove('scene-1', 'l1', 'conductor', { ...cov().actorMoves!.l1.conductor, path: 'zigzag' });
        expect(cov().actorMoves).toEqual(byAd);
    });
});

describe('4 · the diagram draws the curve and its arrowhead', () => {
    it('a curved walk is drawn as a curve with an arrowhead; the walk-shape picker always shows (t_0f8c7b74)', () => {
        setShotActorMove('scene-1', 'l1', 'conductor', { x: 30, y: 13, facingDeg: 0, path: 'curve' });
        const h = diagram('l1');
        const walk = h.match(/<g[^>]*data-actor-move="conductor"[^>]*>[\s\S]*?<\/g>/)?.[0] ?? '';
        expect(walk).toContain('data-walk-shape="curve"');
        expect(walk).toMatch(/<path[^>]* d="M [^"]* Q /);
        expect(walk).toMatch(/<polygon[^>]*data-walk-arrow="conductor"/);
        expect(h).toContain('aria-label="Walk shape"');
        expect(walksLine(h)).toBe('Conductor arcs from the podium to the piano');
        expect(walksLine(h)).not.toMatch(COORDS);
    });
});
