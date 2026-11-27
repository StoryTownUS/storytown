/* Coverage STEP 5 — camera handling + moves with DIRECTION (cards/step5-camera-moves.md, COVERAGE-PLAN §1c, §4.2–4.4).
   1 · drag math: the camera follows the pointer 1:1 (no jump on the first move), the aim dot turns AROUND the camera
       (the aim keeps its distance), a click is not a drag.
   2/6 · every move term knows its direction (derived from start → end), says it, flips it (words + arrow), Ctrl+Z.
   3 · actor moves still work beside camera moves (STEP 4's door).
   4 · the AD: "push in from where it is now" starts on the camera's current spot, no question asked.
   5 · Model gets: size + who + move with direction + lens.
   7 · the path shape shows for EVERY move (Simple shows it; Advanced changes it). */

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
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    grabCamera, dragCamera, dragMoved, moveDirection, moveWords, flipMove, pathArrow, moveForTerm, frameSizeLead,
    parseMoveWithDirection, MOVE_TERMS, type CameraPose, type MoveTerm, type SceneCoverage,
} from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';
import { __resetCoverageUndo, undoCoverage, redoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { openSceneCoverage, readSceneCoverage } from '@/components/coverage/coverage-actions';
import { setShotCamera } from '@/components/coverage/camera-actions';
import { flipShotCameraMove, modelGetsOf, setShotActorMove, shotStartOf, setShotCameraMove } from '@/components/coverage/dance-actions';
import { moveCameraDuringShot, flipCameraMove } from '@/lib/assistant-director/ad-coverage-tools';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('d1'), status: 'approved' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-2' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
    };
}
function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    s1.characterIds = ['conductor'];
    p.scenes = [s1];
    p.shotRows = [createShotRow('scene-1', 0, 'The conductor', { id: 'shot-2', shotFraming: 'MS', shotComposition: 'single', movement: 'static', focalLength: '50mm' })];
    p.bibleEntities = [{ id: 'conductor', name: 'Conductor', type: 'character' } as never];
    p.coverage = { 'scene-1': coverage() };
    return p;
}
beforeEach(() => {
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    openSceneCoverage('scene-1');
    __resetCoverageUndo();
    __resetUndoOrder();
    __resetADSteps();
});
const cov = () => readSceneCoverage('scene-1')!;
const row = () => useProjectStore.getState().project!.shotRows.find((r) => r.id === 'shot-2')!;

// a camera looking UP the plan at the conductor: its right = +x, its left = −x
const S: CameraPose = { x: 20, y: 25, aim: { x: 20, y: 13.5 } };

describe('1 · drag math — 1:1, no jump, the aim turns around the camera', () => {
    it('body: grabbed off-centre, the first move does not jump; then it follows the pointer 1:1, aim slides with it', () => {
        const g = grabCamera('body', { x: 20.2, y: 25.1 }, S);
        expect(dragCamera(g, S, { x: 20.2, y: 25.1 })).toEqual(S);
        expect(dragCamera(g, S, { x: 22.2, y: 24.1 })).toEqual({ x: 22, y: 24, aim: { x: 22, y: 12.5 } });
    });
    it('body: stays in the room', () => {
        const g = grabCamera('body', { x: 20, y: 25 }, S);
        const p = dragCamera(g, S, { x: -9, y: -9 }, HALL);
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeGreaterThanOrEqual(0);
    });
    it('aim: the dot turns around the camera; the aim keeps its distance (what it looks at stays far)', () => {
        const g = grabCamera('aim', { x: 20, y: 24.1 }, S);
        expect(dragCamera(g, S, { x: 20, y: 24.1 })).toEqual(S);       // no jump on the first move
        const p = dragCamera(g, S, { x: 21, y: 25 });                    // pointer to the camera's right
        expect(p.x).toBe(20); expect(p.y).toBe(25);
        expect(p.aim).toEqual({ x: 31.5, y: 25 });
        expect(dragCamera(g, S, { x: 20, y: 25 })).toEqual(S);           // pointer on the camera: no turn
    });
    it('a click is not a drag (no save, no undo step)', () => {
        const g = grabCamera('end', { x: 20, y: 18 }, S);
        expect(dragMoved(g, { x: 20.01, y: 18 })).toBe(false);
        expect(dragMoved(g, { x: 20.5, y: 18 })).toBe(true);
    });
});

/** term → [direction, words] fresh, then flipped. */
const WANT: Partial<Record<MoveTerm, [string, string, string, string]>> = {
    'pan': ['right', 'pans right', 'left', 'pans left'],
    'tilt': ['up', 'tilts up', 'down', 'tilts down'],
    'push-in': ['in', 'pushes in toward the conductor', 'out', 'pulls back from the conductor'],
    'pull-out': ['out', 'pulls back from the conductor', 'in', 'pushes in toward the conductor'],
    'dolly-left': ['left', 'dollies right to left', 'right', 'dollies left to right'],
    'dolly-right': ['right', 'dollies left to right', 'left', 'dollies right to left'],
    'track': ['right', 'tracks left to right with the conductor', 'left', 'tracks right to left with the conductor'],
    'crane-up': ['up', 'cranes up', 'down', 'cranes down'],
    'crane-down': ['down', 'cranes down', 'up', 'cranes up'],
    'arc': ['clockwise', 'arcs clockwise around the conductor', 'counter-clockwise', 'arcs counter-clockwise around the conductor'],
};

describe('2 / 6 · every move knows its direction, says it, and flips', () => {
    it('every moving term is covered; Static / Handheld / Zoom have no move to flip', () => {
        const moving = MOVE_TERMS.filter((t) => t.kind !== 'still').map((t) => t.id).sort();
        expect(Object.keys(WANT).sort()).toEqual(moving);
        for (const t of ['static', 'handheld', 'zoom'] as MoveTerm[]) expect(moveForTerm(t, S, HALL)).toBeNull();
    });
    for (const [term, [d0, w0, d1, w1]] of Object.entries(WANT) as [MoveTerm, [string, string, string, string]][]) {
        it(`${term}: ${w0} ⇄ ${w1}`, () => {
            const m = moveForTerm(term, S, HALL)!;
            const full = { start: m.start!, end: m.end, path: m.path, term: m.term, vertical: m.vertical };
            expect(moveDirection(full)).toBe(d0);
            expect(moveWords(full, undefined, 'the conductor')).toBe(w0);
            const f = flipMove(full, HALL);
            const ff = { start: full.start, end: f.end, path: f.path, term: f.term, vertical: f.vertical };
            expect(moveDirection(ff)).toBe(d1);
            expect(moveWords(ff, undefined, 'the conductor')).toBe(w1);
            // the start never moves on a flip (continuity)
            expect((f as { start?: unknown }).start).toBeUndefined();
            // the arrow turns with it (tilt: no plan arrow; crane: the up/down is the mark, the plan path stays)
            const a0 = pathArrow(full), a1 = pathArrow(ff);
            if (term === 'tilt') { expect(a0).toBeNull(); expect(a1).toBeNull(); }
            else if (!term.startsWith('crane')) expect(a0 && a1 && (a0.tip.x !== a1.tip.x || a0.tip.y !== a1.tip.y || Math.abs(a0.deg - a1.deg) > 1)).toBeTruthy();
            // flip twice = back where it was
            const back = flipMove({ ...ff }, HALL);
            expect(moveWords({ start: full.start, end: back.end, path: back.path, term: back.term, vertical: back.vertical }, undefined, 'the conductor')).toBe(w0);
        });
    }
    it('said with a direction ("pan left", "arc counter-clockwise", "dolly left to right") → term + direction', () => {
        expect(parseMoveWithDirection('pan left')).toEqual({ term: 'pan', direction: 'left' });
        expect(parseMoveWithDirection('Dolly left')).toEqual({ term: 'dolly-left', direction: null });
        expect(parseMoveWithDirection('dolly left to right')).toEqual({ term: 'dolly-right', direction: null });
        expect(parseMoveWithDirection('arc counter-clockwise')).toEqual({ term: 'arc', direction: 'counter-clockwise' });
        expect(parseMoveWithDirection('orbit anticlockwise')).toEqual({ term: 'arc', direction: 'counter-clockwise' });
        expect(parseMoveWithDirection('tilt down')).toEqual({ term: 'tilt', direction: 'down' });
        expect(parseMoveWithDirection('push in')).toEqual({ term: 'push-in', direction: null });
        expect(parseMoveWithDirection('wobble')).toBeNull();
    });
    it('a circle arc is drawn around what it looks at, the way it goes (clockwise vs counter-clockwise)', () => {
        const m = moveForTerm('arc', S, HALL)!;
        const full = { start: m.start!, end: m.end, path: m.path };
        expect(moveDirection(full)).toBe('clockwise');
        const f = flipMove(full, HALL);
        expect(moveDirection({ ...full, end: f.end })).toBe('counter-clockwise');
    });
});

describe('6 · the flip door: one function for the button and the AD, ONE Ctrl+Z', () => {
    it('Dolly left → flip → Dolly right (the shot keeps "dolly"); undo → left again; redo → right', () => {
        setShotCamera('shot-2', { move: 'Dolly left' });
        __resetCoverageUndo();
        const r = flipShotCameraMove('scene-1', 'l2');
        expect(r.direction).toBe('right');
        expect(cov().cameraMoves!.l2.term).toBe('dolly-right');
        expect(row().movement).toBe('dolly');
        expect(modelGetsOf('scene-1', 'l2')).toContain('dollies left to right');
        expect(undoCoverage().ok).toBe(true);
        expect(cov().cameraMoves!.l2.term).toBe('dolly-left');
        expect(modelGetsOf('scene-1', 'l2')).toContain('dollies right to left');
        expect(redoCoverage().ok).toBe(true);
        expect(cov().cameraMoves!.l2.term).toBe('dolly-right');
    });
    it('Push in → flip → Pull out: the shot list\'s move word follows (one value); undo puts both back', () => {
        setShotCamera('shot-2', { move: 'push in' });
        __resetCoverageUndo();
        flipShotCameraMove('scene-1', 'l2');
        expect(cov().cameraMoves!.l2.term).toBe('pull-out');
        expect(row().movement).toBe('pull-out');
        expect(undoCoverage().ok).toBe(true);
        expect(cov().cameraMoves!.l2.term).toBe('push-in');
        expect(row().movement).toBe('push-in');
    });
    it('a still camera has nothing to flip — said loud', async () => {
        expect(() => flipShotCameraMove('scene-1', 'l2')).toThrow(/holds still/);
        const r = await flipCameraMove.run({ scene: '1', shot: '1A' });
        expect(r.ok).toBe(false);
    });
    it('the AD flip = the same function', async () => {
        setShotCamera('shot-2', { move: 'orbit' });
        const before = moveDirection(cov().cameraMoves!.l2 as never);
        const r = await flipCameraMove.run({ scene: '1', shot: '1A' });
        expect(r.ok, r.message).toBe(true);
        expect(r.message).toMatch(/arcs (counter-)?clockwise/);
        expect(r.message).not.toMatch(/\d+(\.\d+)?\s*(m|metres)\b/);
        expect(cov().cameraMoves!.l2.term).toBe('arc');
        expect(before).not.toBe(r.data?.direction);
    });
});

describe('4 · the AD: "push in from where it is now" starts on the camera\'s current spot', () => {
    it('no place needed: the move starts where 1A\'s camera stands now, no question asked', async () => {
        const r = await moveCameraDuringShot.run({ scene: '1', shot: '1A', move: 'push in', from: 'where it is now' });
        expect(r.ok, r.message).toBe(true);
        const m = cov().cameraMoves!.l2;
        expect(m.start).toEqual({ x: SETUP_1B.x, y: SETUP_1B.y, aim: SETUP_1B.aim });
        expect(m.term).toBe('push-in');
        expect(row().movement).toBe('push-in');
        expect(r.message).toContain('pushes in');
    });
    it('with no `from` at all, the same', async () => {
        const r = await moveCameraDuringShot.run({ scene: '1', shot: '1A', move: 'dolly left' });
        expect(r.ok, r.message).toBe(true);
        expect(cov().cameraMoves!.l2.start).toEqual({ x: SETUP_1B.x, y: SETUP_1B.y, aim: SETUP_1B.aim });
        expect(r.message).toContain('dollies right to left');
    });
    it('"pan left" turns the right way (a direction word = the flip, the same function as the button)', async () => {
        const r = await moveCameraDuringShot.run({ scene: '1', shot: '1A', move: 'pan left' });
        expect(r.ok, r.message).toBe(true);
        expect(cov().cameraMoves!.l2.term).toBe('pan');
        expect(r.message).toContain('pans left');
    });
    it('after a move, "push in from where it is now" starts where the camera now starts (its move\'s start)', async () => {
        setShotCameraMove('scene-1', 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 24, y: 25, aim: { x: 24, y: 13.5 } }, path: 'straight', term: 'dolly-right' });
        const r = await moveCameraDuringShot.run({ scene: '1', shot: '1A', move: 'push in', from: 'where it is now' });
        expect(r.ok, r.message).toBe(true);
        expect(cov().cameraMoves!.l2.start).toEqual({ x: 20, y: 25, aim: { x: 20, y: 13.5 } });
    });
    it('an unknown move is a loud error', async () => {
        const r = await moveCameraDuringShot.run({ scene: '1', shot: '1A', move: 'wobble' });
        expect(r.ok).toBe(false);
    });
});

describe('5 · Model gets: size + who + move with its direction + lens', () => {
    it('Medium shot … on the conductor … dollies right to left … 50mm lens', () => {
        setShotCamera('shot-2', { move: 'Dolly left' });
        const w = modelGetsOf('scene-1', 'l2');
        // t_bf38c5aa: 1B's 50mm stands 6.7 m from the conductor → a Wide (the size follows lens + distance)
        expect(w.startsWith(frameSizeLead('WS', { name: 'Conductor' }))).toBe(true);
        expect(w).toContain('the camera dollies right to left');
        expect(w).toContain('50mm normal lens');
        expect(w).toMatch(/conductor/i);
        expect(w).not.toMatch(/\b(north|south|east|west)\b/i);
    });
});

describe('3 · actor moves still work beside a camera move', () => {
    it('a camera move and a walk in the same shot: both kept, both in the words', () => {
        setShotCamera('shot-2', { move: 'push in' });
        setShotActorMove('scene-1', 'l2', 'conductor', { x: 25, y: 13.5, facingDeg: 0 });
        const st = shotStartOf('scene-1', 'l2');
        expect(st.actors.find((a) => a.id === 'conductor')!.end).toEqual({ x: 25, y: 13.5, facingDeg: 0 });
        expect(st.cameras.find((c) => c.selected)!.term).toBe('push-in');
        flipShotCameraMove('scene-1', 'l2');
        expect(cov().actorMoves!.l2.conductor).toEqual({ x: 25, y: 13.5, facingDeg: 0 });
        const w = modelGetsOf('scene-1', 'l2');
        expect(w).toContain('pulls back');
        expect(w).toMatch(/Conductor (walks|moves)/i);
    });
});

describe('7 · the diagram: arrowhead along the path, the direction in words, the shape for every move, Flip', () => {
    const render = (mode: 'simple' | 'advanced') => renderToStaticMarkup(
        <BlockingDiagram coverage={cov()} start={shotStartOf('scene-1', 'l2')} shot={row()} modelGets={null} chainChoices={[]}
            fullScreen={false} onFullScreen={() => {}} onAimCamera={() => {}} onMoveCamera={() => {}} onSetMove={() => {}}
            onClearMove={() => {}} onChain={() => {}} onSetActorMove={() => {}} onFlipMove={() => {}} mode={mode} />,
    );
    it('Simple: the move line says term + shape + direction, with a Flip button and an arrowhead', () => {
        setShotCamera('shot-2', { move: 'Dolly left' });
        const h = render('simple');
        expect(h).toContain('data-move-direction="left"');
        expect(h).toContain('data-move-arrow="l2"');
        const line = h.slice(h.indexOf('data-blocking-move='), h.indexOf('data-blocking-move=') + 2400); // the shared drop-down's button + icon markup sits in the line
        expect(line).toContain('Dolly left');
        expect(line).toContain('Straight');
        expect(line).toContain('dollies right to left');
        expect(h).toContain('data-blocking-flip=""');
    });
    it('a curved move shows its shape in Simple too', () => {
        setShotCamera('shot-2', { move: 'Dolly left' });
        const m = cov().cameraMoves!.l2;
        setShotCameraMove('scene-1', 'l2', { ...m, path: 'curve' });
        expect(render('simple')).toMatch(/data-blocking-move="[^"]*"[^>]*>[\s\S]*Curve/);
    });
    it('a tilt draws an up/down mark (no plan arrow)', () => {
        setShotCamera('shot-2', { move: 'tilt' });
        const h = render('simple');
        expect(h).toContain('data-move-direction="up"');
        expect(h).toContain('data-move-updown="up"');
    });
    it('a still camera: no move line, no Flip', () => {
        const h = render('simple');
        expect(h).not.toContain('data-blocking-flip');
    });
});
