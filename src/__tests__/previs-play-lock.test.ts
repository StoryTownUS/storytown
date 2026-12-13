/* previs-2-play lock (owner GO 2026-11-30) — LOCKS.md row "Play the shot in the 3D room".
   1 previsFrameAt (lib/set3d/previs.ts) = THE pose of everything at time t: t = 0 is the shot's START (camera = the shot
     background's start camera, everyone at their start spot + facing), t = length its END (the end camera, walkers on
     their end spot + end facing); same input = same output; a walker moves steadily along the drawn path; a static shot
     holds; a walk clip's speed is clamped 0.6–1.6; no length = 5 s.
   2 Play writes NOTHING (project + undo untouched).
   3 one action, two doors: ▶ / Space / "Play the scene" and the AD's playShotInRoom / playSceneInRoom are the SAME
     functions, and they report only once the viewer IS playing. */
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
import * as THREE from 'three';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useSetViewer } from '@/stores/set-viewer-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { rectSides, type SceneCoverage } from '@/lib/coverage';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import { setCameraFor, worldPointOfPlan, yawOfPlanFacing } from '@/lib/coverage/set-view';
import { readShotBackgroundCrop } from '@/components/coverage/background-crop-actions';
import {
    CLIP_RATE_MAX, CLIP_RATE_MIN, PREVIS_DEFAULT_LENGTH_S, TRAVEL_SPEED_AT_M, TRAVEL_SPEED_MPS, clipRateOf, previsFrameAt, previsLengthOf,
} from '@/lib/set3d/previs';
import { playSceneInRoom, playShotInRoom, previsContextOf, previsLengthWords } from '@/components/coverage/previs-play-actions';
import { __resetCoverageUndo, hasCoverageUndo } from '@/lib/undo/coverage-undo';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { rigFromBytes } from '@/lib/set3d/mannequin';
import { MOTION_LIBRARIES, movementOf } from '@/lib/set3d/movements';

const WORLD = 'bible-world:proj-p:loc-hall:splat-500k:w1';
const SET = { status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: { w: 8, d: 20, h: 3.3, camX: 3, camY: 15 } } as LocationSet3D;

function fixture(lengthA: number | undefined = 4): Project {
    const p = createProject('Previs');
    p.id = 'proj-p';
    const s = createScene('INT. CONCERT HALL - NIGHT', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [
        { id: 'loc-hall', name: 'INT. CONCERT HALL', type: 'location', media: { worldRef: WORLD }, set3d: SET },
        { id: 'char-maya', name: 'Maya', type: 'character', age: '30', gender: 'female' },
        { id: 'char-deke', name: 'Deke', type: 'character', age: '40', gender: 'male' },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Push in on Maya', { id: 'shot-a', shotFraming: 'MS', focalLength: '35mm', locationId: 'loc-hall', ...(lengthA ? { durationSeconds: lengthA } : {}) } as never),
        createShotRow('scene-1', 1, 'Wide of the hall', { id: 'shot-b', shotFraming: 'WS', focalLength: '24mm', locationId: 'loc-hall' }),
    ];
    if (!lengthA) p.shotRows[0].durationSeconds = 0;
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
        // 1A: the camera pushes in 3 m; Maya walks 4 m east on a curve and ends facing North; Deke stays put
        cameraMoves: { l1: { start: { x: 3, y: 15, aim: { x: 3, y: 5 } }, end: { x: 3, y: 12, aim: { x: 3, y: 5 } }, path: 'straight', term: 'push-in' } },
        actorMoves: { l1: { 'char-maya': { x: 6, y: 9, facingDeg: 270, path: 'curve' } } },
    } as SceneCoverage;
    p.coverage = { 'scene-1': cov };
    return p;
}
const setProject = (p: Project) => useProjectStore.setState({ project: p } as never);
const cov = () => useProjectStore.getState().project!.coverage!['scene-1'];
const near = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);

beforeEach(() => {
    setProject(fixture());
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Previs', lines: [
            { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' }, { id: 'a', type: 'action', text: 'Maya crosses the stage.' }, { id: 'b', type: 'action', text: 'The hall waits.' },
        ], lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    useSetViewer.getState().close();
    __resetCoverageUndo();
});

describe('1 · previsFrameAt', () => {
    it('t = 0 is the START state: the shot background\'s start camera, everyone at their start spot + facing', () => {
        const { cov: c, ctx } = previsContextOf('scene-1', 'l1');
        const f = previsFrameAt(c, 'l1', 0, ctx);
        const v = readShotBackgroundCrop('scene-1', 'l1', 'start');
        const cam = setCameraFor(v.crop, c.floorPlan, SET, 'loc-hall');
        expect(near(f.camera.pos, cam.position)).toBe(true);
        expect(near(f.camera.aim, cam.look)).toBe(true);
        expect(f.camera.lensMm).toBe(35);
        for (const id of ['char-maya', 'char-deke']) {
            const a = c.actorPositions[id];
            const p = f.people.find((x) => x.id === id)!;
            expect(near([p.pos.x, p.pos.z], Object.values(worldPointOfPlan(a, c.floorPlan, SET, 'loc-hall')))).toBe(true);
            expect(p.facing).toBeCloseTo(yawOfPlanFacing(a.facingDeg), 6);
            expect(p.clipTimeS).toBe(0);
        }
    });
    it('t = length is the END state: the end camera, the walker on her end spot + end facing; Deke where he was', () => {
        const { cov: c, ctx } = previsContextOf('scene-1', 'l1');
        const f = previsFrameAt(c, 'l1', 4, ctx);
        const cam = setCameraFor(readShotBackgroundCrop('scene-1', 'l1', 'end').crop, c.floorPlan, SET, 'loc-hall');
        expect(near(f.camera.pos, cam.position)).toBe(true);
        expect(near(f.camera.aim, cam.look)).toBe(true);
        const maya = f.people.find((x) => x.id === 'char-maya')!;
        expect(near([maya.pos.x, maya.pos.z], Object.values(worldPointOfPlan({ x: 6, y: 9 }, c.floorPlan, SET, 'loc-hall')))).toBe(true);
        expect(maya.facing).toBeCloseTo(yawOfPlanFacing(270), 6);
        const deke = f.people.find((x) => x.id === 'char-deke')!;
        expect(near([deke.pos.x, deke.pos.z], Object.values(worldPointOfPlan({ x: 6, y: 6 }, c.floorPlan, SET, 'loc-hall')))).toBe(true);
        expect(deke.facing).toBeCloseTo(yawOfPlanFacing(180), 6);
        // past the end = the end (clamped)
        expect(previsFrameAt(c, 'l1', 99, ctx)).toEqual(f);
    });
    it('deterministic: same input, same output, every time', () => {
        const { cov: c, ctx } = previsContextOf('scene-1', 'l1');
        for (const t of [0, 0.3, 1.234, 2, 3.9, 4]) expect(previsFrameAt(c, 'l1', t, ctx)).toEqual(previsFrameAt(structuredClone(c), 'l1', t, structuredClone(ctx)));
    });
    it('a walker moves steadily along the drawn curve (never back), faces along it mid-walk, and Deke stays put', () => {
        const { cov: c, ctx } = previsContextOf('scene-1', 'l1');
        const end = worldPointOfPlan({ x: 6, y: 9 }, c.floorPlan, SET, 'loc-hall');
        let was = Infinity, travelled = 0, prev: { x: number; z: number } | null = null;
        for (let i = 0; i <= 80; i++) {
            const f = previsFrameAt(c, 'l1', (4 * i) / 80, ctx);
            const m = f.people.find((x) => x.id === 'char-maya')!;
            const d = Math.hypot(m.pos.x - end.x, m.pos.z - end.z);
            expect(d).toBeLessThanOrEqual(was + 1e-9);
            was = d;
            if (prev) travelled += Math.hypot(m.pos.x - prev.x, m.pos.z - prev.z);
            prev = m.pos;
            const deke = f.people.find((x) => x.id === 'char-deke')!;
            expect(deke.walking).toBe(false);
        }
        // a curve is longer than the straight 4 m (the 2D's bend is kept), and the walk is steady: half time ≈ half way
        expect(travelled).toBeGreaterThan(4.1);
        const half = previsFrameAt(c, 'l1', 2, ctx).people.find((x) => x.id === 'char-maya')!;
        expect(half.walking).toBe(true);
        expect(half.movementId).toBe('ual:Walk_Loop');
        // mid-walk she faces where she goes (the curve's tangent at its middle points East → yaw 90)
        expect(Math.abs(half.facing - 90)).toBeLessThan(3); // the curve is drawn as 32 straight bits
    });
    it('walk clip speed = ground speed ÷ the clip\'s own speed, clamped 0.6–1.6; clip time = t × rate', () => {
        expect(clipRateOf(100, 'ual:Walk_Loop')).toBe(CLIP_RATE_MAX);
        expect(clipRateOf(0.01, 'ual:Walk_Loop')).toBe(CLIP_RATE_MIN);
        expect(clipRateOf(0.98, 'ual:Walk_Loop', TRAVEL_SPEED_AT_M)).toBeCloseTo(1, 6);
        expect(clipRateOf(5, 'ual:Idle_Loop')).toBe(1); // a clip that doesn't travel keeps its own speed
        const { cov: c, ctx } = previsContextOf('scene-1', 'l1');
        const m = previsFrameAt(c, 'l1', 1, ctx).people.find((x) => x.id === 'char-maya')!;
        expect(m.clipRate).toBeGreaterThanOrEqual(CLIP_RATE_MIN);
        expect(m.clipRate).toBeLessThanOrEqual(CLIP_RATE_MAX);
        expect(m.clipTimeS).toBeCloseTo(1 * m.clipRate, 9);
        // a 40 m dash in 4 s is clamped, and she STILL ends on her spot on time
        const far = structuredClone(c); far.actorMoves!.l1['char-maya'] = { x: 7.5, y: 0.5, facingDeg: 0 };
        const fast = previsFrameAt(far, 'l1', 2, ctx).people.find((x) => x.id === 'char-maya')!;
        expect(fast.clipRate).toBe(CLIP_RATE_MAX);
        const there = previsFrameAt(far, 'l1', 4, ctx).people.find((x) => x.id === 'char-maya')!;
        expect(near([there.pos.x, there.pos.z], Object.values(worldPointOfPlan({ x: 7.5, y: 0.5 }, far.floorPlan, SET, 'loc-hall')))).toBe(true);
    });
    it('a walker whose Action doesn\'t travel walks; Sit down plays from 0 and is not sped up', () => {
        const { cov: c, ctx } = previsContextOf('scene-1', 'l1');
        const talk = structuredClone(c); talk.actorActions = { l1: { 'char-maya': 'ual:Idle_Talking_Loop', 'char-deke': 'ual:Sitting_Enter' } };
        const f = previsFrameAt(talk, 'l1', 1.5, ctx);
        expect(f.people.find((x) => x.id === 'char-maya')!.movementId).toBe('ual:Walk_Loop');
        const deke = f.people.find((x) => x.id === 'char-deke')!;
        expect(deke.movementId).toBe('ual:Sitting_Enter');
        expect(movementOf(deke.movementId)!.loops).toBe(false); // the room's mixer plays it once and holds
        expect(deke.clipTimeS).toBe(1.5);
        expect(deke.clipRate).toBe(1);
    });
    it('a static shot holds the camera still the whole time', () => {
        const { cov: c, ctx } = previsContextOf('scene-1', 'l2');
        const a = previsFrameAt(c, 'l2', 0, ctx).camera;
        for (const t of [0.5, 1, 2.5, 5]) expect(previsFrameAt(c, 'l2', t, ctx).camera).toEqual(a);
    });
    it('no length on the shot row = 5 s, and the bar says so', () => {
        const { ctx } = previsContextOf('scene-1', 'l2');
        expect(previsLengthOf(ctx)).toEqual({ seconds: PREVIS_DEFAULT_LENGTH_S, set: false });
        expect(previsLengthWords(ctx)).toBe('5 s (no length set)');
        const a = previsContextOf('scene-1', 'l1').ctx;
        expect(previsLengthOf(a)).toEqual({ seconds: 4, set: true });
        expect(previsLengthWords(a)).toBe('4.0 s');
        expect(previsFrameAt(cov(), 'l2', 99, ctx).lengthS).toBe(5);
    });
    it('each walk clip\'s own speed is what the movement file really does (measured again from the .glb, within 10%)', async () => {
        const b = readFileSync('public/motion/quaternius-ual-standard.glb');
        const rig = await rigFromBytes(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, MOTION_LIBRARIES[0]);
        expect(rig.heightM).toBeCloseTo(TRAVEL_SPEED_AT_M, 1);
        for (const [id, mps] of Object.entries(TRAVEL_SPEED_MPS)) {
            const clip = rig.clips.get(movementOf(id)!.clip)!;
            const body = rig.clone(rig.scene);
            const mixer = new THREE.AnimationMixer(body);
            mixer.clipAction(clip).play();
            mixer.update(0);
            const L = body.getObjectByName('DEF-footL')!, R = body.getObjectByName('DEF-footR')!;
            const N = 240, dt = clip.duration / N, speeds: number[] = [];
            let prev: { low: string; z: number } | null = null;
            for (let i = 0; i <= N; i++) {
                body.updateMatrixWorld(true);
                const l = L.getWorldPosition(new THREE.Vector3()), r = R.getWorldPosition(new THREE.Vector3());
                const low = l.y < r.y ? 'l' : 'r', z = low === 'l' ? l.z : r.z;
                if (prev?.low === low) speeds.push(Math.abs(z - prev.z) / dt);
                prev = { low, z };
                mixer.update(dt);
            }
            speeds.sort((x, y) => x - y);
            expect(Math.abs(speeds[Math.floor(speeds.length / 2)] - mps) / mps).toBeLessThan(0.1);
        }
    });
});

describe('2 · Play writes nothing', () => {
    it('reading the shot, every frame and a Play request leave the project and the undo list exactly as they were', () => {
        const before = useProjectStore.getState().project!;
        const json = JSON.stringify(before);
        const { cov: c, ctx } = previsContextOf('scene-1', 'l1');
        for (let t = 0; t <= 4; t += 0.1) previsFrameAt(c, 'l1', t, ctx);
        useSetViewer.getState().requestPlay({ sceneId: 'scene-1', lineIds: ['l1', 'l2'] });
        useSetViewer.getState().setPlaying('l1');
        useSetViewer.getState().setPlaying(null);
        expect(useProjectStore.getState().project).toBe(before);
        expect(JSON.stringify(useProjectStore.getState().project)).toBe(json);
        expect(hasCoverageUndo()).toBe(false);
        const src = readFileSync('src/components/coverage/previs-play-actions.ts', 'utf8');
        expect(src).not.toMatch(/coverageStep|setState\(|updateProject|setShot|moveActor|putMedia/);
    });
});

describe('3 · one action, two doors; honest', () => {
    it('playShotInRoom reports only once the viewer IS playing the shot (and fails with the viewer\'s words)', async () => {
        let done = false;
        const p = playShotInRoom('1A').then((r) => { done = true; return r; });
        await Promise.resolve();
        expect(useSetViewer.getState().shot).toEqual({ sceneId: 'scene-1', lineId: 'l1' });
        expect(useSetViewer.getState().play).toMatchObject({ sceneId: 'scene-1', lineIds: ['l1'] });
        await new Promise((r) => setTimeout(r, 5));
        expect(done).toBe(false);
        useSetViewer.getState().setPlaying('l1');
        const r = await p;
        expect(r.words).toMatch(/^1A is playing in the 3D room — 4\.0 s/);
        const q = playShotInRoom('1A');
        useSetViewer.getState().setPlaying(null, 'Nothing of the room was drawn.');
        await expect(q).rejects.toThrow('Nothing of the room was drawn.');
    });
    it('playSceneInRoom plays every shot with a camera in shot-list order', async () => {
        const p = playSceneInRoom('scene-1');
        await Promise.resolve();
        expect(useSetViewer.getState().play).toMatchObject({ lineIds: ['l1', 'l2'] });
        useSetViewer.getState().setPlaying('l1');
        expect((await p).words).toMatch(/2 shots \(1A, 1B\), 9\.0 s, cut to cut/);
    });
    it('the AD tools call the SAME functions, are appended last and LOOK_ONLY; the room\'s ▶ / Space / Play the scene call them too', () => {
        const keys = AD_TOOLS.map((t) => t.key);
        expect(keys.slice(-12, -10)).toEqual(['playShotInRoom', 'playSceneInRoom']); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2b +1 2026-11-30 (setShotCameraInRoom)
        for (const k of ['playShotInRoom', 'playSceneInRoom']) expect(LOOK_ONLY_TOOLS.has(k)).toBe(true);
        const ad = readFileSync('src/lib/assistant-director/ad-set-viewer-tools.ts', 'utf8');
        expect(ad).toMatch(/\{ playShotInRoom: play \} = await import\('@\/components\/coverage\/previs-play-actions'\)/);
        expect(ad).toMatch(/\{ playSceneInRoom: play \}\] = await Promise\.all/);
        const viewer = readFileSync('src/components/bible/SetViewer.tsx', 'utf8');
        expect(viewer).toMatch(/playShotInRoom\(row\.shotId\)/);
        expect(viewer).toMatch(/playSceneInRoom\(sh\.sceneId\)/);
        expect(viewer).toMatch(/previsFrameAt\(previs\.cov, sh\.lineId, s\.t, previs\.ctx\)/);
        expect(viewer).toMatch(/e\.code === 'Space'/);
        expect(viewer).toMatch(/data-set-key-play/);
        expect(viewer).toMatch(/data-set-key-home/);
    });
});
