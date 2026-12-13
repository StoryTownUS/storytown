/* previs-2c-steps lock (owner GO 2026-11-30) — LOCKS.md row "Actions add up over time (steps + camera keys)".
   1 an OLD shot (no step list, no camera keys) plays IDENTICALLY to before 2c (a frozen copy of the old previs.ts).
   2 steps play in time: sit → at 2 s stand up → walk; each step starts where the last ended; the Stand up / Sit down
     bridge clips are put in by themselves; clips crossfade 0.25 s; a walk too short for its time still arrives + warns.
   3 the actions: at 0 s = step 1 (old data keeps its shape), drag = ONE undo step, remove (step 1 refuses), the final
     spot is the 2D's walk end (continuity).
   4 camera: START → middle key → END passes THROUGH the key at its second; start / end unchanged.
   5 the AD's addPersonStep / removePersonStep / addCameraKey / removeCameraKey call the SAME functions; the room and the
     lanes do too. */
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
    getRepository: () => ({ saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {}, listProjectIds: async () => [], listProjects: async () => [] }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import { readFileSync } from 'fs';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useSetViewer } from '@/stores/set-viewer-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { rectSides, type SceneCoverage } from '@/lib/coverage';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import { setCameraFor, worldPointOfPlan } from '@/lib/coverage/set-view';
import { previsFrameAt, type PrevisFrame } from '@/lib/set3d/previs';
import { previsFrameAt as previsFrameBefore2c } from './fixtures/previs-before-2c';
import { CLIP_LENGTH_S, SIT_ENTER_ID, SIT_EXIT_ID, SIT_IDLE_ID, STEP_FADE_S, WALKS_FAST_WORDS } from '@/lib/set3d/steps';
import { previsContextOf } from '@/components/coverage/previs-play-actions';
import {
    addCameraKeyAt, addPersonStep, changePersonStep, movePersonStep, personStepsInShot, removeCameraKey, removePersonStep, shotStepLanes,
} from '@/components/coverage/step-actions';
import { setShotActorMove, setShotPersonAction } from '@/components/coverage/dance-actions';
import { __resetCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { rigFromBytes } from '@/lib/set3d/mannequin';
import { MOTION_LIBRARIES, movementOf, STAND_MOVEMENT_ID, WALK_MOVEMENT_ID } from '@/lib/set3d/movements';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS, confirmChange } from '@/lib/assistant-director/ad-change-check';

const WORLD = 'bible-world:proj-p:loc-hall:splat-500k:w1';
const SET = { status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: { w: 8, d: 20, h: 3.3, camX: 3, camY: 15 } } as LocationSet3D;

/** previs-play-lock's fixture: 1A (l1) pushes in, Maya walks a curve; 1B (l2) is still. 1A is 8 s long here. */
function fixture(): Project {
    const p = createProject('Steps');
    p.id = 'proj-p';
    const s = createScene('INT. CONCERT HALL - NIGHT', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [
        { id: 'loc-hall', name: 'INT. CONCERT HALL', type: 'location', media: { worldRef: WORLD }, set3d: SET },
        { id: 'char-maya', name: 'Maya', type: 'character', age: '30', gender: 'female' },
        { id: 'char-deke', name: 'Deke', type: 'character', age: '40', gender: 'male' },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Push in on Maya', { id: 'shot-a', shotFraming: 'MS', focalLength: '35mm', locationId: 'loc-hall', durationSeconds: 8 } as never),
        createShotRow('scene-1', 1, 'Wide of the hall', { id: 'shot-b', shotFraming: 'WS', focalLength: '24mm', locationId: 'loc-hall' }),
    ];
    p.shotRows[1].durationSeconds = 0;
    const cov: SceneCoverage = {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 20 }, 'interior'), actors: [], roomId: 'set:loc-hall' },
        setups: [
            { id: 's1', label: '', x: 3, y: 15, aim: { x: 3, y: 5 }, subjectIds: [], lineIds: ['l1'], order: 1 },
            { id: 's2', label: '', x: 6, y: 18, aim: { x: 4, y: 8 }, subjectIds: [], lineIds: ['l2'], order: 2 },
        ],
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-a', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's2', shotId: 'shot-b', start: { lineId: 'b', sentenceIndex: 0 }, end: { lineId: 'b', sentenceIndex: 0 }, status: 'approved' },
        ],
        actorPositions: {
            'char-maya': { id: 'char-maya', name: 'Maya', x: 2, y: 9, facingDeg: 90 },
            'char-deke': { id: 'char-deke', name: 'Deke', x: 6, y: 6, facingDeg: 180 },
        },
        cameraMoves: { l1: { start: { x: 3, y: 15, aim: { x: 3, y: 5 } }, end: { x: 3, y: 12, aim: { x: 3, y: 5 } }, path: 'straight', term: 'push-in' } },
        actorMoves: { l1: { 'char-maya': { x: 6, y: 9, facingDeg: 270, path: 'curve' } } },
    } as SceneCoverage;
    p.coverage = { 'scene-1': cov };
    return p;
}
const cov = () => useProjectStore.getState().project!.coverage!['scene-1'];
const near = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);
const deke = (f: PrevisFrame) => f.people.find((x) => x.id === 'char-deke')!;
const frame = (t: number, line = 'l1') => { const { cov: c, ctx } = previsContextOf('scene-1', line); return previsFrameAt(c, line, t, ctx); };
const world = (p: { x: number; y: number }) => worldPointOfPlan(p, cov().floorPlan, SET, 'loc-hall');

beforeEach(() => {
    useProjectStore.setState({ project: fixture() } as never);
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Steps', lines: [
            { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' }, { id: 'a', type: 'action', text: 'Maya crosses the stage.' }, { id: 'b', type: 'action', text: 'The hall waits.' },
        ], lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    useSetViewer.getState().close();
    __resetCoverageUndo();
});

describe('1 · an old shot plays identically', () => {
    it('no step list, no camera keys: every frame = the pre-2c previsFrameAt (camera + every person), walker, sitter and still shot', () => {
        const variants: Array<(c: SceneCoverage) => void> = [
            () => {},
            (c) => { c.actorActions = { l1: { 'char-maya': 'ual:Idle_Talking_Loop', 'char-deke': 'ual:Sitting_Enter' } }; },
            (c) => { c.actorMoves!.l1['char-maya'] = { x: 7.5, y: 0.5, facingDeg: 0 }; c.actorMoves!.l1['char-deke'] = { x: 6.02, y: 6, facingDeg: 0, path: 'zigzag' }; },
        ];
        for (const v of variants) for (const line of ['l1', 'l2']) {
            const { cov: c0, ctx } = previsContextOf('scene-1', line);
            const c = structuredClone(c0); v(c);
            for (let t = 0; t <= 8.0001; t += 0.1) {
                const now = previsFrameAt(c, line, t, ctx), was = previsFrameBefore2c(c, line, t, ctx);
                expect(now.camera).toEqual(was.camera);
                expect(now.people.map(({ stepId: _s, fast: _f, ...p }) => p)).toEqual(was.people);
                expect(now.people.every((p) => !p.fade)).toBe(true);
            }
        }
    });
});

describe('2 · steps play in time', () => {
    it('"Deke sits, at 2 s stands up, then walks to the door": three steps; each starts where the last ended', () => {
        addPersonStep('scene-1', 'l1', 'char-deke', 0, { movementId: SIT_IDLE_ID });
        addPersonStep('scene-1', 'l1', 'char-deke', 2, { movementId: SIT_EXIT_ID });
        addPersonStep('scene-1', 'l1', 'char-deke', 3.5, { walkTo: { x: 6, y: 1 } });
        const { steps } = personStepsInShot('scene-1', 'l1', 'char-deke');
        expect(steps.map((s) => [s.atS, s.movementId, !!s.walkTo])).toEqual([[0, SIT_IDLE_ID, false], [2, SIT_EXIT_ID, false], [3.5, WALK_MOVEMENT_ID, true]]);
        const start = world({ x: 6, y: 6 }), door = world({ x: 6, y: 1 });
        for (const t of [0, 1, 1.99]) { const d = deke(frame(t)); expect(d.movementId).toBe(SIT_IDLE_ID); expect(near([d.pos.x, d.pos.z], [start.x, start.z])).toBe(true); }
        const up = deke(frame(2.5));
        expect(up.movementId).toBe(SIT_EXIT_ID);
        expect(up.clipTimeS).toBeCloseTo(0.5, 9);
        expect(near([up.pos.x, up.pos.z], [start.x, start.z])).toBe(true);
        let was = Infinity;
        for (let t = 3.5; t <= 8; t += 0.25) {
            const d = deke(frame(t)), gap = Math.hypot(d.pos.x - door.x, d.pos.z - door.z);
            expect(gap).toBeLessThanOrEqual(was + 1e-9);
            was = gap;
        }
        const mid = deke(frame(5.5));
        expect(mid.walking).toBe(true);
        expect(mid.movementId).toBe(WALK_MOVEMENT_ID);
        expect(near([deke(frame(8)).pos.x, deke(frame(8)).pos.z], [door.x, door.z])).toBe(true);
        // continuity + the 2D: their final spot IS the shot's walk end
        expect(cov().actorMoves!.l1['char-deke']).toMatchObject({ x: 6, y: 1 });
        // deterministic
        expect(frame(5.123)).toEqual(frame(5.123));
    });
    it('bridges: seated → a walk puts Stand up in first; standing → Sitting puts Sit down in first; clips crossfade 0.25 s', () => {
        addPersonStep('scene-1', 'l1', 'char-deke', 0, { movementId: SIT_IDLE_ID });
        addPersonStep('scene-1', 'l1', 'char-deke', 2, { walkTo: { x: 6, y: 2 } });
        const exitS = CLIP_LENGTH_S[SIT_EXIT_ID];
        const b = deke(frame(2.1));
        expect(b.movementId).toBe(SIT_EXIT_ID);
        expect(b.walking).toBe(false);
        expect(b.fade).toMatchObject({ movementId: SIT_IDLE_ID });
        expect(b.fade!.weight).toBeCloseTo(1 - 0.1 / STEP_FADE_S, 5);
        expect(deke(frame(2.3)).fade).toBeUndefined();
        expect(deke(frame(2 + exitS + 0.1)).walking).toBe(true);
        expect(deke(frame(2 + exitS + 0.1)).fade).toMatchObject({ movementId: SIT_EXIT_ID });
        expect(deke(frame(2 + exitS + STEP_FADE_S + 0.05)).fade).toBeUndefined();
        // Maya stands (her walk is step 1), at 6 s she sits: Sit down first, then Sitting
        addPersonStep('scene-1', 'l1', 'char-maya', 6, { movementId: SIT_IDLE_ID });
        const m = (t: number) => frame(t).people.find((x) => x.id === 'char-maya')!;
        expect(m(6.5).movementId).toBe(SIT_ENTER_ID);
        expect(m(6 + CLIP_LENGTH_S[SIT_ENTER_ID] + 0.1).movementId).toBe(SIT_IDLE_ID);
        // her walk now ends at 6 s (step 1 ends where step 2 starts) — on her end spot
        const end = world({ x: 6, y: 9 });
        expect(near([m(6).pos.x, m(6).pos.z], [end.x, end.z])).toBe(true);
    });
    it('a walk too short for its time: they still arrive, and the row says "Walks fast — give it more time"', () => {
        addPersonStep('scene-1', 'l1', 'char-deke', 7, { walkTo: { x: 6, y: 18 } });
        const r = personStepsInShot('scene-1', 'l1', 'char-deke');
        expect(r.fast).toEqual([r.steps[1].id]);
        expect(WALKS_FAST_WORDS).toBe('Walks fast — give it more time');
        const there = world({ x: 6, y: 18 }), d = deke(frame(8));
        expect(near([d.pos.x, d.pos.z], [there.x, there.z])).toBe(true);
    });
    it('the bridge clip lengths are what the movement file really has (measured again from the .glb)', async () => {
        const b = readFileSync('public/motion/quaternius-ual-standard.glb');
        const rig = await rigFromBytes(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, MOTION_LIBRARIES[0]);
        for (const [id, s] of Object.entries(CLIP_LENGTH_S)) expect(rig.clips.get(movementOf(id)!.clip)!.duration).toBeCloseTo(s, 2);
    });
});

describe('3 · the actions', () => {
    it('at 0 s on an old shot = today\'s Action door (no list saved); a later step makes the list', () => {
        addPersonStep('scene-1', 'l1', 'char-deke', 0, { movementId: SIT_IDLE_ID });
        expect(cov().actorActions!.l1['char-deke']).toBe(SIT_IDLE_ID);
        expect(cov().actorSteps).toBeUndefined();
        addPersonStep('scene-1', 'l1', 'char-deke', 2, { movementId: SIT_EXIT_ID });
        expect(cov().actorSteps!.l1['char-deke']).toHaveLength(2);
        // the Action row on a list = step 1
        setShotPersonAction('scene-1', 'l1', 'char-deke', 'ual:Sitting_Talking_Loop');
        expect(cov().actorSteps!.l1['char-deke'][0].movementId).toBe('ual:Sitting_Talking_Loop');
        expect(cov().actorSteps!.l1['char-deke']).toHaveLength(2);
    });
    it('drag a step = ONE undo step (snapped 0.1 s); step 1 stays at 0', () => {
        addPersonStep('scene-1', 'l1', 'char-deke', 0, { movementId: SIT_IDLE_ID });
        const s = addPersonStep('scene-1', 'l1', 'char-deke', 2, { movementId: SIT_EXIT_ID });
        __resetCoverageUndo();
        movePersonStep('scene-1', 'l1', 'char-deke', s.id, 3.04);
        expect(cov().actorSteps!.l1['char-deke'][1].atS).toBe(3);
        undoCoverage();
        expect(cov().actorSteps!.l1['char-deke'][1].atS).toBe(2);
        expect(undoCoverage().ok).toBe(false); // nothing else was recorded
        const first = cov().actorSteps!.l1['char-deke'][0].id;
        expect(() => movePersonStep('scene-1', 'l1', 'char-deke', first, 1)).toThrow(/stays at 0 s/);
    });
    it('remove a step (one undo); step 1 can be changed, not removed; change = the box on a block', () => {
        const s = addPersonStep('scene-1', 'l1', 'char-deke', 2, { movementId: SIT_IDLE_ID });
        changePersonStep('scene-1', 'l1', 'char-deke', s.id, { movementId: 'ual:Sitting_Talking_Loop' });
        expect(personStepsInShot('scene-1', 'l1', 'char-deke').steps[1].movementId).toBe('ual:Sitting_Talking_Loop');
        removePersonStep('scene-1', 'l1', 'char-deke', s.id);
        expect(personStepsInShot('scene-1', 'l1', 'char-deke').steps).toHaveLength(1);
        const first = personStepsInShot('scene-1', 'l1', 'char-deke').steps[0].id;
        expect(() => removePersonStep('scene-1', 'l1', 'char-deke', first)).toThrow(/change it instead/);
        changePersonStep('scene-1', 'l1', 'char-deke', first, { movementId: STAND_MOVEMENT_ID });
        expect(personStepsInShot('scene-1', 'l1', 'char-deke').steps[0].movementId).toBe(STAND_MOVEMENT_ID);
    });
    it('the 2D walk-end drag on a list moves its last walk; "stays put" drops the walks', () => {
        addPersonStep('scene-1', 'l1', 'char-deke', 3, { walkTo: { x: 6, y: 2 } });
        setShotActorMove('scene-1', 'l1', 'char-deke', { x: 5, y: 3, facingDeg: 0 });
        expect(personStepsInShot('scene-1', 'l1', 'char-deke').steps[1].walkTo).toEqual({ x: 5, y: 3 });
        expect(cov().actorMoves!.l1['char-deke']).toMatchObject({ x: 5, y: 3 });
        setShotActorMove('scene-1', 'l1', 'char-deke', null);
        expect(personStepsInShot('scene-1', 'l1', 'char-deke').steps.some((s) => s.walkTo)).toBe(false);
        expect(cov().actorMoves?.l1?.['char-deke']).toBeUndefined();
    });
});

describe('4 · camera keys', () => {
    it('a 3-key move (START → middle key → END) passes THROUGH the middle key at its second; ends unchanged; remove = back', () => {
        const before0 = frame(0).camera, before8 = frame(8).camera;
        const k = addCameraKeyAt('scene-1', 'l1', 4, { pose: { x: 5, y: 13, aim: { x: 3, y: 5 } }, lensMm: 50, heightM: 2.2 });
        const { ctx } = previsContextOf('scene-1', 'l1');
        const want = setCameraFor({ pose: { x: 5, y: 13, aim: { x: 3, y: 5 } }, lensMm: 50, heightM: 2.2, tiltDeg: ctx.tiltDeg, aimHeightM: ctx.aimHeightM }, cov().floorPlan, SET, 'loc-hall');
        const mid = frame(4).camera;
        expect(near(mid.pos, want.position, 1e-6)).toBe(true);
        expect(near(mid.aim, want.look, 1e-6)).toBe(true);
        expect(mid.lensMm).toBe(50);
        expect(near(frame(0).camera.pos, before0.pos)).toBe(true);
        expect(near(frame(8).camera.pos, before8.pos)).toBe(true);
        // smooth: the path bends through the key (x off the straight push at 2 s and 6 s)
        expect(frame(2).camera.pos[0]).toBeGreaterThan(before0.pos[0] + 0.3);
        expect(shotStepLanes('scene-1', 'l1').cameraKeys.map((x) => x.id)).toEqual([k.id]);
        removeCameraKey('scene-1', 'l1', k.id);
        expect(frame(2).camera).toEqual(previsFrameBefore2c(cov(), 'l1', 2, ctx).camera);
        expect(() => addCameraKeyAt('scene-1', 'l1', 8, { pose: { x: 5, y: 13, aim: { x: 3, y: 5 } }, lensMm: 50, heightM: 2 })).toThrow(/between the start and the end/);
    });
});

describe('5 · the AD uses the SAME functions, and says it only after the read-back', () => {
    it('the four tools are appended last, each has a CONFIRMS read-back, and calls step-actions / addRoomCameraKey', () => {
        const keys = ['addPersonStep', 'removePersonStep', 'addCameraKey', 'removeCameraKey'];
        expect(AD_TOOLS.slice(-9, -5).map((t) => t.key)).toEqual(keys); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes)
        for (const k of keys) expect(CONFIRMS[k], k).toBeTypeOf('function');
        const src = readFileSync('src/lib/assistant-director/ad-previs-steps-tools.ts', 'utf8');
        expect(src).toMatch(/S\.addPersonStep\(sceneId, lineId, actorId, atS,/);
        expect(src).toMatch(/S\.removePersonStep\(sceneId, lineId, actorId, stepId\)/);
        expect(src).toMatch(/addRoomCameraKey\(Number\(args\.at\)/);
        expect(src).toMatch(/S\.removeCameraKey\(sceneId, lineId, keyId\)/);
        // the room's doors call the same functions
        const viewer = readFileSync('src/components/bible/SetViewer.tsx', 'utf8');
        expect(viewer).toMatch(/addPersonStep\(sh\.sceneId, sh\.lineId, d\.id, d\.atS, \{ movementId \}\)/);
        expect(viewer).toMatch(/addRoomCameraKey\(directAtRef\.current\(\)\)/);
        expect(viewer).toMatch(/movePersonStep\(shot\.sceneId, shot\.lineId, pid, sid, t\)/);
        expect(viewer).toMatch(/poseMannequin\(o, mx, p, p\.fade\)/);
    });
    it('"Deke sits, at 2 seconds stands up, then walks to the door" = three calls, each read back; then the step is removed', async () => {
        const run = async (key: string, args: Record<string, unknown>) => confirmChange(key, args, await getADTool(key)!.run(args));
        const base = { scene: 'scene-1', shot: '1A', character: 'Deke' };
        const a = await run('addPersonStep', { ...base, at: 0, action: 'sits' });
        expect(a.ok, a.message).toBe(true);
        expect(a.message).toMatch(/Checked: the saved shot has that step at 0\.0 s/);
        const b = await run('addPersonStep', { ...base, at: 2, action: 'stands up' });
        expect(b.message).toMatch(/Checked:/);
        const c = await run('addPersonStep', { ...base, at: 3.5, walkTo: '6,1' });
        expect(c.ok, c.message).toBe(true);
        expect(personStepsInShot('scene-1', 'l1', 'char-deke').steps.map((s) => [s.atS, s.movementId])).toEqual([[0, SIT_IDLE_ID], [2, SIT_EXIT_ID], [3.5, WALK_MOVEMENT_ID]]);
        const r = await run('removePersonStep', { ...base, step: '2' });
        expect(r.message).toMatch(/Checked: the step is gone/);
        const bad = await run('addPersonStep', { ...base, at: 1, action: 'juggles flaming swords upside down' });
        expect(bad.ok).toBe(false);
        expect(bad.message).toMatch(/Ask the director/);
    });
});
