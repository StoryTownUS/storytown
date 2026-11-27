/* Coverage C16: the Blocking split — the dance, shot by shot.
   - pure: a shot's START state (actors where every earlier finished move left them; cameras of every shot
     sharing this stretch, the selected one bright), camera move START → END + path, chains link,
     frame words with no compass words ("Model gets:")
   - schema: camera / actor moves, lights and pieces round-trip save → load (the store's real path)
   - undo: move / aim / camera move / menu change = ONE Ctrl+Z step each
   - AD door: "make 1C push in from the front row to the podium" → the move is saved (the diagram's
     arrow) and Ctrl+Z removes it — the SAME dance-actions function the diagram calls */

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

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    shotStartState, cameraMoveOf, setCameraMoveOp, chainCameraMoveOp, clearCameraMoveOp, setActorMoveOp,
    moveWords, lightWords, timeOrder, placeOnPlan, removeLine, type SceneCoverage,
} from '@/lib/coverage';
import { HALL, SETUP_1A, SETUP_1B, SETUP_1C } from './coverage-fixture';
import { __resetCoverageUndo, undoCoverage, redoCoverage } from '@/lib/undo/coverage-undo';
import { __resetUndoOrder } from '@/lib/undo/undo-order';
import { __resetADSteps } from '@/lib/undo/ad-step-undo';
import { aimCamera, moveCamera, readSceneCoverage } from '@/components/coverage/coverage-actions';
import { setShotCamera } from '@/components/coverage/camera-actions';
import {
    setShotCameraMove, chainShotCameraMove, setShotActorMove, placeLight, placePiece, modelGetsOf, shotStartOf,
} from '@/components/coverage/dance-actions';
import { moveCameraDuringShot, chainCameraMoves, placeFloorPlanThing } from '@/lib/assistant-director/ad-coverage-tools';

const LINES: ScreenplayLine[] = [
    { id: 'h1', type: 'scene-heading', text: 'INT. KLOTHO HALL - NIGHT' },
    { id: 'a1', type: 'action', text: 'The conductor raises the baton.' },
    { id: 'a2', type: 'action', text: 'The horns rise.' },
    { id: 'c1', type: 'character', text: 'CONDUCTOR' },
    { id: 'd1', type: 'dialogue', text: 'Again.' },
];
const IDS = LINES.map((l) => l.id);
const at = (lineId: string) => ({ lineId, sentenceIndex: 0 });

function coverage(): SceneCoverage {
    return {
        sceneId: 'scene-1',
        floorPlan: { ...HALL, pieces: [{ id: 'piece-podium', name: 'podium', x: 20, y: 12 }] },
        setups: [SETUP_1A, SETUP_1B, SETUP_1C].map((s) => ({ ...s })),
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1a', size: 'WS', start: at('a1'), end: at('d1'), status: 'approved', shotId: 'shot-1' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's1b', size: 'MS', start: at('a1'), end: at('a1'), status: 'approved', shotId: 'shot-2' },
            { id: 'l3', sceneId: 'scene-1', setupId: 's1c', size: 'CU', start: at('a2'), end: at('a2'), status: 'approved', shotId: 'shot-3' },
        ],
        actorPositions: Object.fromEntries(HALL.actors.map((a) => [a.id, { ...a }])),
        groupAreas: { 'grp-front': { points: [{ x: 10, y: 20 }, { x: 30, y: 20 }, { x: 30, y: 22 }, { x: 10, y: 22 }] } as never },
    };
}

function fixture(): Project {
    const p = createProject('Hall');
    const s1 = createScene('INT. KLOTHO HALL - NIGHT', 0); s1.id = 'scene-1';
    p.scenes = [s1];
    // STEP 1: the shot list names the shots (1A/1B/1C by order) and holds their sizes + lens
    p.shotRows = [
        createShotRow('scene-1', 1, 'The conductor', { id: 'shot-2', shotFraming: 'MS', shotComposition: 'single', movement: 'static', focalLength: '50mm' }),
        createShotRow('scene-1', 0, 'The hall', { id: 'shot-1', shotFraming: 'WS', focalLength: '24mm' }),
        createShotRow('scene-1', 2, 'The horns', { id: 'shot-3', shotFraming: 'CU', focalLength: '85mm' }),
    ];
    p.bibleEntities = [{ id: 'grp-front', name: 'Front row', type: 'character' } as never];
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
const COMPASS = /\b(north|south|east|west)\b/i;

describe('pure: the start state of a shot (the dance, shot by shot)', () => {
    it('time order = the script; shots that start together: the shorter one first', () => {
        expect(timeOrder(coverage(), IDS)).toEqual(['l2', 'l1', 'l3']);
    });
    it('actors stand where every EARLIER finished move left them; this shot\'s own move is the arrow', () => {
        let c = setActorMoveOp(coverage(), 'l2', 'conductor', { x: 25, y: 13.5, facingDeg: 0 });
        // shot l2 (a1): the conductor starts at the scene spot and walks to 25
        const s2 = shotStartState(c, 'l2', IDS);
        const cond2 = s2.actors.find((a) => a.id === 'conductor')!;
        expect(cond2.start).toEqual({ x: 20, y: 13.5, facingDeg: -90 });
        expect(cond2.end).toEqual({ x: 25, y: 13.5, facingDeg: 0 });
        // shot l3 (a2) starts after l2 ended → he is already at 25, and does not move
        const cond3 = shotStartState(c, 'l3', IDS).actors.find((a) => a.id === 'conductor')!;
        expect(cond3.start).toEqual({ x: 25, y: 13.5, facingDeg: 0 });
        expect(cond3.end).toBeUndefined();
        // shot l1 starts at the same moment as l2 → his move is not finished yet
        expect(shotStartState(c, 'l1', IDS).actors.find((a) => a.id === 'conductor')!.start.x).toBe(20);
        // the horns never moved
        expect(shotStartState(c, 'l3', IDS).actors.find((a) => a.id === 'horns')!.start).toEqual({ x: 13, y: 4.5, facingDeg: 90 });
        c = setActorMoveOp(c, 'l2', 'conductor', null);
        expect(c.actorMoves).toEqual({});
    });
    it('cameras: every shot sharing this stretch is drawn, the selected one bright', () => {
        const st = shotStartState(coverage(), 'l3', IDS);
        expect(st.cameras.map((c) => [c.label, c.selected])).toEqual([['1C', true], ['1A', false]]);
        expect(st.cameras[0].start).toEqual({ x: 16.5, y: 11, aim: { x: 13, y: 4.5 } });
        expect(shotStartState(coverage(), 'l2', IDS).cameras.map((c) => c.label)).toEqual(['1B', '1A']);
    });
    it('a camera move is START → END + a path; a turn stays on its spot', () => {
        const c = setCameraMoveOp(coverage(), 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 16, aim: { x: 20, y: 13.5 } }, path: 'straight' });
        const cam = shotStartState(c, 'l2', IDS).cameras[0];
        expect(cam.start).toEqual({ x: 20, y: 25, aim: { x: 20, y: 13.5 } });
        expect(cam.end).toEqual({ x: 20, y: 16, aim: { x: 20, y: 13.5 } });
        expect(cam.path).toBe('straight');
        const t = setCameraMoveOp(coverage(), 'l3', { end: { x: 30, y: 30, aim: { x: 20, y: 13.5 } }, path: 'turn' });
        expect(cameraMoveOf(t, 'l3')!.end).toEqual({ x: 16.5, y: 11, aim: { x: 20, y: 13.5 } });
        expect(() => setCameraMoveOp(coverage(), 'l2', { end: { x: 99, y: 1, aim: { x: 0, y: 0 } }, path: 'straight' })).toThrow(/outside the room/);
        expect(() => setCameraMoveOp(coverage(), 'l2', { end: { x: 5, y: 5, aim: { x: 0, y: 0 } }, path: 'spiral' as never })).toThrow(/path shape/);
    });
    it('chained moves link: the next shot starts where this one ends (and stays linked when the first changes)', () => {
        let c = setCameraMoveOp(coverage(), 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 18, aim: { x: 20, y: 13.5 } }, path: 'straight' });
        c = chainCameraMoveOp(c, 'l2', 'l3');
        expect(c.cameraMoves!.l3.chainFrom).toBe('l2');
        expect(c.cameraMoves!.l3.start).toBeUndefined();
        expect(cameraMoveOf(c, 'l3')!.start).toEqual({ x: 20, y: 18, aim: { x: 20, y: 13.5 } });
        c = setCameraMoveOp(c, 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 22, y: 17, aim: { x: 20, y: 13.5 } }, path: 'curve' });
        expect(cameraMoveOf(c, 'l3')!.start).toEqual({ x: 22, y: 17, aim: { x: 20, y: 13.5 } });
        expect(shotStartState(c, 'l3', IDS).cameras[0].start).toEqual({ x: 22, y: 17, aim: { x: 20, y: 13.5 } });
        // a loop is refused
        expect(() => chainCameraMoveOp(c, 'l3', 'l2')).toThrow(/chain back/);
        // H-RUN-29 (owner 2026-11-13): the first move goes away → it HOLDS at its start and l3 stays linked to it
        const cleared = clearCameraMoveOp(c, 'l2');
        expect(cleared.cameraMoves!.l3).toEqual(c.cameraMoves!.l3);
        expect(cameraMoveOf(cleared, 'l2')).toMatchObject({ start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 25, aim: { x: 20, y: 13.5 } } });
        // a removed shot takes its moves with it
        expect(removeLine(c, 'l2').cameraMoves!.l2).toBeUndefined();
        expect(cameraMoveOf(removeLine(c, 'l2'), 'l3')!.start).toEqual({ x: 22, y: 17, aim: { x: 20, y: 13.5 } });
    });
    it('frame words only — never a compass word', () => {
        const s = { x: 20, y: 25, aim: { x: 20, y: 13.5 } };
        expect(moveWords({ start: s, end: { x: 20, y: 16, aim: s.aim }, path: 'straight' }, 'the conductor')).toBe('pushes in on the conductor');
        expect(moveWords({ start: s, end: { x: 20, y: 30, aim: s.aim }, path: 'straight' })).toBe('pulls back');
        expect(moveWords({ start: s, end: { x: 24, y: 25, aim: { x: 24, y: 13.5 } }, path: 'straight' })).toBe('tracks right');
        expect(moveWords({ start: s, end: { x: 20, y: 25, aim: { x: 10, y: 25 } }, path: 'turn' })).toBe('pans left');
        expect(moveWords({ start: s, end: s, path: 'circle' }, 'the conductor')).toBe('circles around the conductor');
        const stage = { id: 'L', name: 'stage lights', x: 20, y: 1, aimDeg: 90, warmth: 'warm' as const };
        expect(lightWords(stage, s)).toBe('warm stage lights shine from behind');
        expect(lightWords({ ...stage, x: 35, y: 25 }, s)).toBe('warm stage lights shine from frame-right');
        expect(lightWords({ ...stage, above: true }, s)).toBe('warm stage lights shine from above');
        for (const w of [lightWords(stage, s), moveWords({ start: s, end: { x: 3, y: 3, aim: s.aim }, path: 'zigzag' })]) expect(w).not.toMatch(COMPASS);
    });
    it('places in words: a group, a piece, a character; an unknown place says what it knows', () => {
        const c = { ...coverage() };
        expect(placeOnPlan(c, 'the front row', { 'grp-front': 'Front row' }).point).toEqual({ x: 20, y: 21 });
        expect(placeOnPlan(c, 'podium').point).toEqual({ x: 20, y: 12 });
        expect(placeOnPlan(c, 'the conductor').actorId).toBe('conductor');
        expect(() => placeOnPlan(c, 'the moon')).toThrow(/Places: conductor, horn section, the podium/);
    });
});

describe('schema: moves, lights and pieces round-trip save → load', () => {
    it('camera move start/end, a chain, an actor move, a light and a piece load back as saved', async () => {
        setShotCameraMove('scene-1', 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 18, aim: { x: 20, y: 13.5 } }, path: 'curve' });
        chainShotCameraMove('scene-1', 'l2', 'l3');
        setShotActorMove('scene-1', 'l2', 'conductor', { x: 25, y: 13.5, facingDeg: 0 });
        placeLight('scene-1', { id: 'light-stage', name: 'the stage lights', x: 20, y: 1, aimDeg: 90, above: true, warmth: 'warm' });
        placePiece('scene-1', { id: 'piece-piano', name: 'piano', x: 8, y: 6 });
        const before = JSON.parse(JSON.stringify(cov()));
        const p = useProjectStore.getState().project!;
        useProjectStore.getState().saveNow();
        await new Promise((r) => setTimeout(r, 0));
        expect(saved.has(p.id)).toBe(true);
        useProjectStore.setState({ project: null });
        expect(await useProjectStore.getState().loadProjectByIdAsync(p.id)).toBe(true);
        useScreenplayStore.setState({
            document: { version: 1, conceptId: 0, title: 'Hall', lines: LINES, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
            isHydrated: true,
        });
        const back = readSceneCoverage('scene-1')!;
        expect(back.cameraMoves).toEqual(before.cameraMoves);
        expect(back.cameraMoves!.l2).toEqual({ start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 18, aim: { x: 20, y: 13.5 } }, path: 'curve' });
        expect(back.cameraMoves!.l3.chainFrom).toBe('l2');
        expect(back.actorMoves).toEqual({ l2: { conductor: { x: 25, y: 13.5, facingDeg: 0 } } });
        expect(back.floorPlan.lights).toEqual([{ id: 'light-stage', name: 'stage lights', x: 20, y: 1, aimDeg: 90, above: true, warmth: 'warm' }]);
        expect(back.floorPlan.pieces!.map((x) => x.name)).toEqual(['podium', 'piano']);
        expect(shotStartOf('scene-1', 'l3').cameras[0].start).toEqual({ x: 20, y: 18, aim: { x: 20, y: 13.5 } });
    });
    it('an old coverage (no moves, no lights) loads unchanged and draws still cameras', () => {
        const st = shotStartOf('scene-1', 'l1');
        expect(st.lights).toEqual([]);
        expect(st.cameras.every((c) => c.end === undefined)).toBe(true);
        expect(cov().cameraMoves).toBeUndefined();
    });
});

describe('undo: every change on the diagram is ONE Ctrl+Z step', () => {
    it('move and aim a camera', () => {
        moveCamera('scene-1', 's1b', { x: 18, y: 9 });
        aimCamera('scene-1', 's1b', { x: 13, y: 4.5 });
        expect(cov().setups.find((s) => s.id === 's1b')!.aim).toEqual({ x: 13, y: 4.5 });
        expect(undoCoverage().ok).toBe(true);
        expect(cov().setups.find((s) => s.id === 's1b')!.x).toBe(18);
        expect(undoCoverage().ok).toBe(true);
        expect(cov().setups.find((s) => s.id === 's1b')!.x).toBe(17);
    });
    it('a camera move, a chain, an actor move', () => {
        setShotCameraMove('scene-1', 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 18, aim: { x: 20, y: 13.5 } }, path: 'straight' });
        chainShotCameraMove('scene-1', 'l2', 'l3');
        setShotActorMove('scene-1', 'l3', 'horns', { x: 14, y: 6, facingDeg: 90 });
        expect(undoCoverage().ok).toBe(true);
        expect(cov().actorMoves?.l3).toBeUndefined();
        expect(undoCoverage().ok).toBe(true);
        expect(cov().cameraMoves!.l3).toBeUndefined();
        expect(cov().cameraMoves!.l2).toBeDefined();
        expect(undoCoverage().ok).toBe(true);
        expect(cov().cameraMoves?.l2).toBeUndefined();
        expect(redoCoverage().ok).toBe(true);
        expect(cov().cameraMoves!.l2.path).toBe('straight');
    });
    it('a menu change (the same setShotCamera as the shot list pull-downs)', () => {
        setShotCamera('shot-2', { move: 'push-in' });
        expect(useProjectStore.getState().project!.shotRows[0].movement).toBe('push-in');
        expect(undoCoverage().ok).toBe(true);
        expect(useProjectStore.getState().project!.shotRows[0].movement).toBe('static');
    });
});

describe('the AD door calls the SAME dance-actions', () => {
    it('"make 1C push in from the front row to the podium" → the arrow is saved; Ctrl+Z removes it', async () => {
        const r = await moveCameraDuringShot.run({ scene: '1', shot: '1C', from: 'the front row', to: 'the podium' });
        expect(r.ok, r.message).toBe(true);
        const m = cov().cameraMoves!.l3;
        expect(m.path).toBe('straight');
        expect(m.start).toEqual({ x: 20, y: 21, aim: { x: 20, y: 12 } });
        expect(m.end).toEqual({ x: 20, y: 13.5, aim: { x: 20, y: 12 } }); // stops 1.5 m short of the podium
        const cam = shotStartOf('scene-1', 'l3').cameras.find((c) => c.selected)!;
        expect(cam.end).toEqual(m.end);
        expect(r.message).toMatch(/pushes in/);
        expect(r.message).not.toMatch(COMPASS);
        expect(undoCoverage().ok).toBe(true);
        expect(cov().cameraMoves?.l3).toBeUndefined();
    });
    it('chain + place a light through the AD; a bad place fails loudly and changes nothing', async () => {
        expect((await placeFloorPlanThing.run({ scene: '1', kind: 'light', name: 'stage lights', x: 20, y: 1, shinesToward: 'the conductor', above: true })).ok).toBe(true);
        expect(cov().floorPlan.lights![0]).toMatchObject({ name: 'stage lights', above: true, aimDeg: 90 });
        const bad = await moveCameraDuringShot.run({ scene: '1', shot: '1B', from: 'the moon', to: 'podium' });
        expect(bad.ok).toBe(false);
        expect(bad.message).toMatch(/not a place/);
        expect(cov().cameraMoves).toBeUndefined();
        await moveCameraDuringShot.run({ scene: '1', shot: '1B', from: 'front row', to: 'conductor' });
        const c = await chainCameraMoves.run({ scene: '1', from: '1B', to: '1C' });
        expect(c.ok, c.message).toBe(true);
        expect(cov().cameraMoves!.l3.chainFrom).toBe('l2');
    });
    it('"Model gets:" = plain frame words: size, move, lens, lights — no compass, never "beat"', () => {
        placeLight('scene-1', { id: 'light-stage', name: 'stage lights', x: 20, y: 1, aimDeg: 90, above: true, warmth: 'warm' });
        setShotCameraMove('scene-1', 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 16, aim: { x: 20, y: 13.5 } }, path: 'straight' });
        const words = modelGetsOf('scene-1', 'l2');
        expect(words).toMatch(/^Extreme wide/); // t_bf38c5aa: a 50mm 11.5 m back from the conductor
        expect(words).toContain('the camera pushes in toward the conductor by the podium'); // C16b: where the move goes
        expect(words).toContain('50mm');
        expect(words).toContain('Warm stage lights hang overhead in frame'); // cov-lights: the lens sees them
        expect(words).not.toMatch(COMPASS);
        expect(words).not.toMatch(/\bbeat/i);
    });
});

/* ─── the page: Blocking switch, split, full screen, right-click menu (rendered with react-dom/server) ─── */

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import CameraCard from '@/components/coverage/CameraCard';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import BlockingDiagram, { pathD } from '@/components/coverage/BlockingDiagram';

const page = (extra: Partial<React.ComponentProps<typeof CoverageWorkspace>> = {}) => renderToStaticMarkup(
    <CoverageWorkspace initialSceneId="scene-1" project={useProjectStore.getState().project}
        lines={LINES} isHydrated hoveredShotId={null} shotSpans={new Map()} {...extra} />,
);
/** What a person reads: the HTML without tags / attributes. */
const visible = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('the page: the Blocking split', () => {
    it('Blocking off = the shot list as before; the switch sits on the Directing row', () => {
        const h = page();
        expect(h).toContain('data-coverage-blocking-switch=""');
        expect(h).toMatch(/data-coverage-blocking-switch="" aria-pressed="false"/);
        expect(h).toContain('data-coverage-blocking="off"');
        expect(h).toContain('data-coverage-shots-tab');
        expect(h).not.toContain('data-blocking-diagram');
        // the exposed folds under the list are gone (who it is on / placement)
        expect(h).not.toContain('data-coverage-placements');
        expect(h).not.toContain('nobody in particular');
    });
    it('Blocking on = shot list | diagram: the picked shot\'s cameras (bright + dimmed), actors, the move arrow, lights', () => {
        setShotCameraMove('scene-1', 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 16, aim: { x: 20, y: 13.5 } }, path: 'curve' });
        setShotActorMove('scene-1', 'l2', 'conductor', { x: 25, y: 13.5, facingDeg: 0 });
        placeLight('scene-1', { id: 'light-stage', name: 'stage lights', x: 20, y: 1, aimDeg: 90, above: true });
        const h = page({ initialBlocking: true });
        expect(h).toContain('data-coverage-blocking="on"');
        expect(h).toContain('data-coverage-shots-tab');
        expect(h).toContain('data-blocking-diagram');
        expect(h).toMatch(/data-coverage-blocking-switch="" aria-pressed="true"/);
        // the first shot in time (1B) is picked: bright; 1A shares its stretch: dimmed
        expect(h).toMatch(/data-blocking-camera="s1b" data-selected="true" opacity="1"/);
        expect(h).toMatch(/data-blocking-camera="s1a" opacity="0.32"/);
        expect(h).not.toContain('data-blocking-camera="s1c"');   // 1C does not share this stretch
        expect(h).toContain('data-camera-move="l2" data-path="curve"');
        expect(h).toContain('data-actor-move="conductor"');
        expect(h).toContain('data-light="light-stage"');
        expect(h).toContain('data-piece="piece-podium"');
        expect(visible(h)).toContain('When 1B starts');
        expect(visible(h)).toContain('Full screen');
    });
    it('Full screen = the diagram large beside the script (the list steps aside; Back returns)', () => {
        const h = page({ initialBlocking: true, initialBlockingFull: true });
        expect(h).toContain('data-coverage-blocking="full"');
        expect(h).not.toContain('data-coverage-shots-tab');
        expect(h).toContain('data-full-screen="true"');
        expect(visible(h)).toContain('Back');
        expect(h).toContain('spe-page');   // the script stays on screen
    });
    it('right-click menu (t_0f8c7b74: every row, no Simple/Advanced): short words with pull-downs and "Model gets:"', () => {
        setShotCameraMove('scene-1', 'l2', { start: { x: 20, y: 25, aim: { x: 20, y: 13.5 } }, end: { x: 20, y: 16, aim: { x: 20, y: 13.5 } }, path: 'straight' });
        const h = page({ initialBlocking: true, initialBlockingMenu: true });
        expect(h).toContain('data-blocking-menu="s1b"');
        for (const row of ['lens', 'inFrame', 'angle', 'move', 'aperture']) expect(h).toContain(`data-camera-row="${row}"`);
        expect(h).not.toContain('data-camera-row="who"');   // t_4dcfdfab: no picker — a read-only "Sees:" line
        expect(h).toContain('data-camera-sees');
        expect(h).toContain('aria-label="Path shape"');      // the camera move's path shape always shows
        // t_bf38c5aa: no Size menu — the size from lens + distance (the move starts 11.5 m back on a 50mm)
        expect(h).not.toMatch(/aria-label="Size"/);
        expect(visible(h)).toContain('Size: Extreme Wide · 11.5 m from conductor');
        expect(h).toMatch(/50mm · \d+° · Extreme Wide</); // the diagram label: "1B 50mm · 40° · Extreme Wide"
        const gets = visible(h).match(/Model gets: ([^]*?)\./)?.[1] ?? '';
        expect(gets).toContain('the camera pushes in toward the conductor by the podium'); // C16b
        expect(gets).not.toMatch(COMPASS);
    });
    it('never shows the word "beat"', () => {
        const h = page({ initialBlocking: true, initialBlockingMenu: true });
        expect(visible(h)).not.toMatch(/\bbeats?\b/i);
    });
});

describe('the pieces', () => {
    it('the camera card as pull-downs (shot list rows + the diagram menu): every setting one short word', () => {
        const shot = useProjectStore.getState().project!.shotRows[0];
        const h = renderToStaticMarkup(<CameraCard shot={shot} onClose={() => {}} />);
        expect(h).toContain('data-variant="menu"');
        expect(h).not.toContain('camera-card-value');                 // no exposed rows of options
        expect((h.match(/<button[^>]*class="st-select[ "]/g) ?? []).length).toBe(5); // t_bf38c5aa: no Size menu
        expect(h).toContain('Reads as:');
    });
    it('paths are drawn START → END by shape (no middle point saved)', () => {
        const s = { x: 0, y: 0, aim: { x: 0, y: -5 } }, e = { x: 0, y: -3, aim: { x: 0, y: -5 } };
        expect(pathD({ start: s, end: e, path: 'straight' })).toBe('M 0 0 L 0 -3');
        expect(pathD({ start: s, end: e, path: 'curve' })).toMatch(/^M 0 0 Q /);
        expect(pathD({ start: s, end: e, path: 'circle' })).toMatch(/^M 0 0 A 5 5 /);
        expect(pathD({ start: s, end: e, path: 'zigzag' }).split('L').length).toBe(6);
        expect(pathD({ start: s, end: { x: 0, y: 0, aim: { x: 5, y: 0 } }, path: 'turn' })).toMatch(/ A 0.7 0.7 /);
    });
    it('the diagram without a room says so in words', () => {
        const c = { ...coverage(), floorPlan: { ...HALL, walls: [] } };
        const h = renderToStaticMarkup(<BlockingDiagram coverage={c} start={null} shot={null} modelGets={null} chainChoices={[]} fullScreen={false}
            onFullScreen={() => {}} onAimCamera={() => {}} onMoveCamera={() => {}} onSetMove={() => {}} onClearMove={() => {}} onChain={() => {}} onSetActorMove={() => {}} />);
        expect(visible(h)).toContain('no room yet');
    });
    it('Floor plan tab edits the room: pieces are listed with + Piece; lights are worked in Blocking (§1d)', () => {
        placeLight('scene-1', { id: 'light-stage', name: 'stage lights', x: 20, y: 1, aimDeg: 90 });
        const noop = () => {};
        const h = renderToStaticMarkup(<FloorPlanPanel coverage={cov()} onSetSetting={noop} onRotateCompass={noop} onDescribeSide={noop}
            onPlacePiece={noop} onRemovePiece={noop} />);
        expect(h).toContain('data-plan-piece="piece-podium"');
        expect(visible(h)).toContain('+ Piece');
        expect(h).not.toContain('data-light');
        expect(visible(h)).not.toContain('+ Light');
        const b = page({ initialBlocking: true });
        expect(b).toContain('data-blocking-light="light-stage"');
        expect(b).toContain('data-light-aim="light-stage"');
        expect(visible(b)).toContain('+ Light');
    });
});
