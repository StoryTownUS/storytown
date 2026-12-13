/* blocking-3d lock (owner 2026-11-29: "one room, three views") — LOCKS.md row "Blocking in the 3D set".
   1 maths: plan ↔ set floor both ways through set-view.ts (round trip < 1 cm), facing ↔ yaw, and Shot mode's camera IS the
     shot background's camera (setCameraFor) — the picture = what the shot will look like.
   2 "See it in the room": the plain reasons it can't open (no set / not ready / no walk-in / no room / plan not the set's
     room → "Read the room"), drawn on Blocking's Show: row.
   3 a 3D drag calls the page's moveActor with PLAN metres (Alt = the walk end via setShotActorMove); nothing saved on open.
   4 "Put the camera here" = move + aim + lens in ONE Ctrl+Z step; undo puts all three back.
   5 the AD's seeShotInRoom = the same function, appended last, LOOK_ONLY. */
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
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: async () => 'bin-1' }));
const moveActorSpy = vi.fn();
vi.mock('@/components/coverage/coverage-actions', async (importOriginal) => {
    const real = await importOriginal<typeof import('@/components/coverage/coverage-actions')>();
    return { ...real, moveActor: (...a: Parameters<typeof real.moveActor>) => { moveActorSpy(...a); return real.moveActor(...a); } };
});

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useSetViewer } from '@/stores/set-viewer-store';
import { createProject, createScene, createShotRow, type Project } from '@/lib/schema';
import { rectSides, type SceneCoverage } from '@/lib/coverage';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import {
    PLAN_NOT_SET_ROOM_WORDS, SET_NO_ROOM_WORDS, planCameraOfSetView, planFacingOfYaw, planPointFromWorld, setCameraFor, worldPointOfPlan, yawOfPlanFacing,
} from '@/lib/coverage/set-view';
import { readShotBackgroundCrop } from '@/components/coverage/background-crop-actions';
import * as B from '@/components/coverage/blocking-3d-actions';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';
import { __resetCoverageUndo, coverageUndoLabels, hasCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { readFileSync } from 'fs';

const WORLD = 'bible-world:proj-c:loc-hall:splat-500k:w1';
const ROOM = { w: 8, d: 20, h: 3.3, camX: 3, camY: 15 };
const SET = (over: Partial<LocationSet3D> = {}): LocationSet3D => ({
    status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: ROOM, ...over,
} as LocationSet3D);

function fixture(set: LocationSet3D | null = SET(), worldRef: string | null = WORLD, roomId = 'set:loc-hall'): Project {
    const p = createProject('B3D');
    p.id = 'proj-c';
    const s = createScene('INT. CONCERT HALL - NIGHT', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [{ id: 'loc-hall', name: 'INT. CONCERT HALL', type: 'location', media: { ...(worldRef ? { worldRef } : {}) }, ...(set ? { set3d: set } : {}) }] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Medium on the podium', { id: 'shot-a', shotFraming: 'MS', focalLength: '35mm', locationId: 'loc-hall' }),
        createShotRow('scene-1', 1, 'Wide of the hall', { id: 'shot-b', shotFraming: 'WS', focalLength: '24mm', locationId: 'loc-hall' }),
    ];
    const cov: SceneCoverage = {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 20 }, 'interior'), actors: [], roomId },
        setups: [
            { id: 's1', label: '', x: 3, y: 15, aim: { x: 3, y: 5 }, subjectIds: [], lineIds: ['l1'], order: 1 },
            { id: 's2', label: '', x: 6, y: 18, aim: { x: 4, y: 8 }, subjectIds: [], lineIds: ['l2'], order: 2 },
        ],
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-a', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's2', shotId: 'shot-b', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' },
        ],
        actorPositions: { 'char-maya': { id: 'char-maya', name: 'Maya', x: 3, y: 9, facingDeg: 90 } },
    } as SceneCoverage;
    p.coverage = { 'scene-1': cov };
    return p;
}
const setProject = (p: Project) => useProjectStore.setState({ project: p } as never);
const cov = () => useProjectStore.getState().project!.coverage!['scene-1'];

beforeEach(() => {
    setProject(fixture());
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'B3D', lines: [{ id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' }, { id: 'a', type: 'action', text: 'Maya steps up.' }], lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    useSetViewer.getState().close();
    moveActorSpy.mockClear();
    __resetCoverageUndo();
});

describe('1 · maths (set-view.ts only)', () => {
    it('plan → world → plan within 1 cm, also for a plan whose corner is not 0,0', () => {
        const plan = cov().floorPlan;
        const moved = { ...plan, walls: rectSides({ minX: -2.5, minY: 1.25, maxX: 5.5, maxY: 21.25 }, 'interior') };
        for (const pl of [plan, moved]) {
            for (const p of [{ x: 0.3, y: 0.4 }, { x: 3, y: 15 }, { x: 7.77, y: 19.9 }, { x: -1, y: 4.321 }]) {
                const back = planPointFromWorld(worldPointOfPlan(p, pl, SET(), 'loc-hall'), pl, SET(), 'loc-hall');
                expect(Math.hypot(back.x - p.x, back.y - p.y)).toBeLessThan(0.01);
            }
        }
        // the set camera spot (camX, camY) IS world 0,0; North (plan up) = world −z
        expect(worldPointOfPlan({ x: 3, y: 15 }, plan, SET(), 'loc-hall')).toEqual({ x: 0, z: 0 });
        expect(worldPointOfPlan({ x: 4, y: 10 }, plan, SET(), 'loc-hall')).toEqual({ x: 1, z: -5 });
        expect(() => planPointFromWorld({ x: 0, z: 0 }, { ...plan, roomId: 'room-cafe' }, SET(), 'loc-hall')).toThrow(PLAN_NOT_SET_ROOM_WORDS);
    });
    it('facing ↔ yaw: plan 0 (East) = yaw 90, plan 90 (South) = yaw 180, round trip', () => {
        expect(yawOfPlanFacing(0)).toBe(90);
        expect(yawOfPlanFacing(90)).toBe(180);
        expect(yawOfPlanFacing(270)).toBe(0);
        for (const f of [0, 15, 90, 179.5, 270, 359]) expect(planFacingOfYaw(yawOfPlanFacing(f))).toBeCloseTo(f, 6);
        const c = planCameraOfSetView({ x: 0, z: 0, yawDeg: 0 }, 4, cov().floorPlan, SET(), 'loc-hall');
        expect(c).toEqual({ at: { x: 3, y: 15 }, aim: { x: 3, y: 11 } }); // looking North = up the plan
    });
    it('Shot mode stands at the SAME camera as the shot background (setCameraFor)', () => {
        const pose = B.shotInRoomPose('scene-1', 'l1');
        const view = readShotBackgroundCrop('scene-1', 'l1', 'start');
        const cam = setCameraFor(view.crop, cov().floorPlan, SET(), 'loc-hall');
        expect(pose.position).toEqual(cam.position);
        expect(pose.lensMm).toBe(35);
        expect(pose.mode).toBe('walk');
        expect(Math.round(pose.yawDeg)).toBe(0); // the camera aims North
    });
});

describe('2 · "See it in the room" reasons', () => {
    const reason = (p: Project) => { setProject(p); return B.seeInRoomBlocker('scene-1'); };
    it('null when ready; else the plain reason, "Read the room" only where it fixes it', () => {
        expect(reason(fixture())).toBeNull();
        expect(reason(fixture(null))?.words).toMatch(/no ready 3D set yet/);
        expect(reason(fixture(SET({ status: 'building' } as never)))?.words).toMatch(/no ready 3D set yet/);
        expect(reason(fixture(SET(), null))?.words).toMatch(/no walk-in file/);
        expect(reason(fixture(SET({ room: undefined }))) ).toEqual({ words: SET_NO_ROOM_WORDS, readRoom: true });
        expect(reason(fixture(SET(), WORLD, 'room-cafe'))).toEqual({ words: PLAN_NOT_SET_ROOM_WORDS, readRoom: true });
        expect(reason(fixture(null))?.readRoom).toBe(false);
    });
    it('Blocking\'s Show: row draws the button with its reason + "Read the room"', () => {
        setProject(fixture(SET(), WORLD, 'room-cafe'));
        const h = renderToStaticMarkup(<BlockingDiagram coverage={cov()} start={null} shot={useProjectStore.getState().project!.shotRows[0]} modelGets={null} chainChoices={[]}
            fullScreen={false} onFullScreen={() => {}} onAimCamera={() => {}} onMoveCamera={() => {}} onSetMove={() => {}} onClearMove={() => {}} onChain={() => {}} onSetActorMove={() => {}} />);
        expect(h).toContain('data-see-in-room-open');
        expect(h).toContain('See it in the room');
        expect(h).toContain('data-see-in-room-read');
        expect(h).toContain("This scene&#x27;s floor plan is not the 3D set&#x27;s room");
    });
    it('a refused open throws the same words and opens nothing', () => {
        setProject(fixture(null));
        expect(() => B.seeShotInRoom('shot-a')).toThrow(/no ready 3D set yet/);
        expect(useSetViewer.getState().locationId).toBeNull();
    });
});

describe('3 · edit in 3D = edit the Blocking', () => {
    it('opening saves nothing; the viewer is in Shot mode for that shot', () => {
        const before = JSON.stringify(useProjectStore.getState().project);
        const out = B.seeShotInRoom('shot-a');
        expect(JSON.stringify(useProjectStore.getState().project)).toBe(before);
        expect(useSetViewer.getState()).toMatchObject({ locationId: 'loc-hall', shot: { sceneId: 'scene-1', lineId: 'l1' } });
        expect(out.words).toMatch(/standing at its camera \(35mm/);
        expect(hasCoverageUndo()).toBe(false);
    });
    it('people + other cameras come out on the set floor; the Show: row hides them', () => {
        const f = B.roomFigures('scene-1', 'l1');
        expect(f.people).toEqual([expect.objectContaining({ id: 'char-maya', at: { x: 0, z: -6 }, yawDeg: 180, heightM: 1.75 })]);
        expect(f.cameras.map((c) => c.lineId)).toEqual(['l2']);
        const hidden = B.roomFigures('scene-1', 'l1', ['people', 'cameras', 'labels']);
        expect(hidden).toEqual({ people: [], cameras: [], labels: false });
    });
    it('a drop on the floor calls moveActor with PLAN metres (scene first shot); Alt = the walk end', () => {
        const to = B.moveFigureInRoom('scene-1', 'l1', 'char-maya', { x: 1.5, z: -3 });
        expect(moveActorSpy).toHaveBeenCalledWith('scene-1', 'char-maya', { x: 4.5, y: 12 });
        expect(to).toEqual({ x: 4.5, y: 12 });
        expect(cov().actorPositions['char-maya']).toMatchObject({ x: 4.5, y: 12 });
        B.moveFigureInRoom('scene-1', 'l1', 'char-maya', { x: -1, z: -8 }, { end: true });
        expect(cov().actorMoves?.l1?.['char-maya']).toMatchObject({ x: 2, y: 7 });
        expect(moveActorSpy).toHaveBeenCalledTimes(1);
        expect(() => B.moveFigureInRoom('scene-1', 'l1', 'char-maya', { x: 40, z: 0 })).toThrow(/outside the room/);
    });
    it('turn in 3D = the plan facing (turnPersonInShot)', () => {
        expect(B.turnFigureInRoom('scene-1', 'l1', 'char-maya', 90)).toBe(0); // East
        expect(cov().actorPositions['char-maya'].facingDeg).toBe(0);
    });
});

describe('4 · "Put the camera here" = ONE undo step', () => {
    it('spot + aim + lens in one step; Ctrl+Z puts all three back', () => {
        const s0 = cov().setups.find((s) => s.id === 's1')!;
        const out = B.putCameraHere('scene-1', 'l1', { position: [1, 1.6, -2], yawDeg: 90, lensMm: 50 });
        const s1 = cov().setups.find((s) => s.id === 's1')!;
        expect({ x: s1.x, y: s1.y }).toEqual({ x: 4, y: 13 });
        expect(s1.aim.x).toBeCloseTo(14, 6); // looking East, the old 10 m aim distance kept
        expect(s1.aim.y).toBeCloseTo(13, 6);
        expect(useProjectStore.getState().project!.shotRows.find((r) => r.id === 'shot-a')!.focalLength).toBe('50mm');
        expect(out.words).toMatch(/Ctrl\+Z/);
        expect(coverageUndoLabels().undo).toBe('Put the camera here');
        expect(undoCoverage().ok).toBe(true);
        expect(hasCoverageUndo()).toBe(false); // it WAS one step
        const back = cov().setups.find((s) => s.id === 's1')!;
        expect({ x: back.x, y: back.y, aim: back.aim }).toEqual({ x: s0.x, y: s0.y, aim: s0.aim });
        expect(useProjectStore.getState().project!.shotRows.find((r) => r.id === 'shot-a')!.focalLength).toBe('35mm');
    });
    it('the Shot-mode lens strip = the shot\'s lens', () => {
        B.setShotLensInRoom('scene-1', 'l1', 85);
        expect(useProjectStore.getState().project!.shotRows.find((r) => r.id === 'shot-a')!.focalLength).toBe('85mm');
        expect(() => B.setShotLensInRoom('scene-1', 'l1', 33)).toThrow(/not on the lens list/);
    });
});

describe('5 · one action, two doors', () => {
    it('the AD tool runs the same seeShotInRoom, appended last, look-only', () => {
        expect(AD_TOOLS[AD_TOOLS.length - 15].key).toBe('seeShotInRoom'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); previs-1 +1 2026-11-30 (setPersonAction)
        expect(LOOK_ONLY_TOOLS.has('seeShotInRoom')).toBe(true);
        const src = readFileSync('src/lib/assistant-director/ad-set-viewer-tools.ts', 'utf8');
        expect(src).toMatch(/seeShotInRoom: open \} = await import\('@\/components\/coverage\/blocking-3d-actions'\)/);
        const viewer = readFileSync('src/components/bible/SetViewer.tsx', 'utf8');
        for (const fn of ['moveFigureInRoom', 'turnFigureInRoom', 'putCameraHere', 'setShotLensInRoom', 'useRoomViewAsBackground']) expect(viewer).toContain(`${fn}(`);
        // the 3D view never writes the coverage itself
        expect(viewer).not.toMatch(/setCoverage|updateCoverageSetup/);
        expect(readFileSync('src/components/coverage/blocking-3d-actions.ts', 'utf8')).not.toMatch(/setCoverage|updateCoverageSetup/);
    });
});

/* blocking-3d-fix (Axon live check + owner, 2026-11-29): real-size stand-ins, tags on the body, one colour per person. */
import * as THREE from 'three';
import { buildBlockingFigures, tagScreenSpot, FIGURE_WIDTH_M, CAMERA_BODY, CAMERA_SLATE, CAMERA_OPACITY, CAMERA_MAX_FRAME_SHARE, HEAD_SHADE, OUTLINE_COLOUR, cameraFrameShare, hideNearCameras } from '@/lib/set3d/blocking-figures';
import { PERSON_PALETTE, personColours, personColourOf } from '@/lib/coverage/person-colour';
import { verticalFov } from '@/lib/coverage/geometry';
import { shotStartOf } from '@/components/coverage/dance-actions';

describe('6 · stand-ins you can tell apart', () => {
    const person = (over: Partial<B.RoomPerson> = {}): B.RoomPerson => ({ id: 'p1', name: 'Maya', heightM: 1.75, colour: PERSON_PALETTE[0], at: { x: 0, z: -3 }, yawDeg: 180, ...over });
    const bodyOf = (g: THREE.Object3D, kind = 'person', id = 'p1') => {
        const fig = g.children.find((c) => c.userData.kind === kind && c.userData.id === id)!;
        const box = new THREE.Box3();
        fig.children.filter((m) => (m as THREE.Mesh).geometry && m.position.y > 0.05 && m.name !== 'outline').forEach((m) => box.expandByObject(m));
        return { fig, box };
    };

    it('a 1.75 m person 3 m in front of a 24mm camera at 1.6 m fills the frame a real person would (within 10%)', () => {
        const aspect = 16 / 9;
        const cam = new THREE.PerspectiveCamera(verticalFov(24, aspect), aspect, 0.6, 1000);
        cam.position.set(0, 1.6, 0); cam.lookAt(0, 1.6, -1); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
        const { group } = buildBlockingFigures(THREE, { people: [person()], cameras: [], labels: true });
        group.updateMatrixWorld(true);
        const { box } = bodyOf(group);
        expect(box.max.y).toBeCloseTo(1.75, 3);
        expect(box.min.y).toBeLessThan(0.02);
        expect(box.max.x - box.min.x).toBeLessThanOrEqual(FIGURE_WIDTH_M + 0.01);
        const top = new THREE.Vector3(0, box.max.y, -3).project(cam), bottom = new THREE.Vector3(0, box.min.y, -3).project(cam);
        const share = (top.y - bottom.y) / 2;
        // a real lens: image height = 24 mm × 1750 / 3000 on a 36 / aspect mm tall frame
        const real = (24 * 1.75 / 3) / (36 / aspect);
        expect(Math.abs(share - real) / real).toBeLessThan(0.1);
    });

    it('the tag sits on the body: tag world point === body top, and lands right above it on screen', () => {
        const p = person({ at: { x: 1.2, z: -4 }, end: { x: -1, z: -6, yawDeg: 0 } });
        const { group, tags } = buildBlockingFigures(THREE, { people: [p], cameras: [], labels: true });
        group.updateMatrixWorld(true);
        for (const kind of ['person', 'personEnd'] as const) {
            const { fig, box } = bodyOf(group, kind);
            const t = tags.find((x) => x.kind === kind && x.id === 'p1')!;
            expect([t.at[0], t.at[2]]).toEqual([fig.position.x, fig.position.z]);
            expect(t.at[1]).toBeCloseTo(box.max.y, 4);
        }
        const cam = new THREE.PerspectiveCamera(50, 1, 0.6, 1000);
        cam.position.set(0, 1.6, 0); cam.lookAt(0, 1.6, -1); cam.updateMatrixWorld();
        const head = tagScreenSpot(THREE, cam, tags[0].at, 1000, 1000)!;
        const v = new THREE.Vector3(1.2, 1.75, -4).project(cam);
        expect(head.x).toBeCloseTo(((v.x + 1) / 2) * 1000, 6);
        // behind the camera → no tag
        expect(tagScreenSpot(THREE, cam, [0, 1.75, 4], 1000, 1000)).toBeNull();
    });

    it('floor things lie on the floor; the walk line is dashed; the end copy is faint', () => {
        const { group } = buildBlockingFigures(THREE, { people: [person({ end: { x: 2, z: -5, yawDeg: 90 } })], cameras: [], labels: true });
        const line = group.children.find((c) => (c as THREE.Line).isLine) as THREE.Line;
        expect(line.material).toBeInstanceOf(THREE.LineDashedMaterial);
        const pos = line.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBeLessThan(0.02);
        const end = group.children.find((c) => c.userData.kind === 'personEnd')!;
        const m = (end.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
        expect(m.opacity).toBe(0.35);
        expect(m.roughness).toBe(0.8);
    });

    it('cameras look like cameras: a small see-through slate body + lens with a dark outline at the shot height, a tripod line, never a person colour', () => {
        const { group } = buildBlockingFigures(THREE, { people: [], cameras: [{ lineId: 'l2', name: '1B', at: { x: 0, z: 0 }, yawDeg: 0, hFovDeg: 60, heightM: 1.2 }], labels: true });
        const cam = group.children.find((c) => c.userData.kind === 'camera')!;
        const marker = cam.getObjectByName('camera-marker')!;
        expect(marker.position.y).toBe(1.2);
        const parts: THREE.Object3D[] = [];
        cam.traverse((o) => { if ((o as THREE.Mesh).material) parts.push(o); });
        const mats = parts.map((m) => (m as THREE.Mesh).material as THREE.MeshBasicMaterial);
        const colours = mats.map((m) => m.color.getHex());
        expect(colours).toContain(CAMERA_BODY); // the outline
        expect(colours).toContain(CAMERA_SLATE);
        for (const c of colours) expect(PERSON_PALETTE.map((x) => parseInt(x.slice(1), 16))).not.toContain(c);
        // see-through solids, an EdgesGeometry outline, a tripod line down to the floor
        for (const m of parts.filter((o) => (o as THREE.Mesh).isMesh && o.parent === marker)) expect(((m as THREE.Mesh).material as THREE.Material).opacity).toBe(CAMERA_OPACITY);
        expect(parts.some((o) => (o as THREE.LineSegments).isLineSegments && (o as THREE.LineSegments).geometry instanceof THREE.EdgesGeometry)).toBe(true);
        group.updateMatrixWorld(true);
        const tripod = parts.find((o) => (o as THREE.Line).isLine && !(o as THREE.LineSegments).isLineSegments)!;
        const box = new THREE.Box3().setFromObject(tripod);
        expect(box.min.y).toBeLessThan(0.02);
        // real size: no side over 0.4 m
        const body = new THREE.Box3();
        marker.children.filter((m) => (m as THREE.Mesh).isMesh).forEach((m) => body.expandByObject(m));
        const sz = body.getSize(new THREE.Vector3());
        expect(Math.max(sz.x, sz.y, sz.z)).toBeLessThan(0.4);
    });

    it('LOCK: no other camera covers more than 3% of the picture, from any camera spot of the scene at any lens (closer than 1.2 m = only its cone)', () => {
        // the scene's camera spots (1A, 1B, 1E, 1G of the Rosie's Diner check: ~0.7–5 m apart, eye height, all aims)
        const spots = [
            { x: 0, z: 0, yawDeg: 0, h: 1.6 }, { x: 0.3, z: -0.7, yawDeg: 10, h: 1.6 }, { x: 2.4, z: -3, yawDeg: 270, h: 1.2 },
            { x: -1.8, z: -4.5, yawDeg: 120, h: 1.0 }, { x: 1.4, z: -1.5, yawDeg: 300, h: 1.7 }, { x: -1, z: -1.3, yawDeg: 45, h: 0.6 },
        ];
        const cams = spots.map((s, i) => ({ lineId: `l${i}`, name: `1${'ABCDEFG'[i]}`, at: { x: s.x, z: s.z }, yawDeg: s.yawDeg, hFovDeg: 60, heightM: s.h }));
        const aspect = 16 / 9;
        let checked = 0, hiddenNear = 0;
        for (const [vi, v] of spots.entries()) for (const lens of [18, 24, 35, 50, 85, 135, 200]) {
            const { group } = buildBlockingFigures(THREE, { people: [], cameras: cams.filter((_, i) => i !== vi), labels: false });
            const view = new THREE.PerspectiveCamera(verticalFov(lens, aspect), aspect, 0.05, 1000);
            const fwd = new THREE.Vector3(Math.sin(v.yawDeg * Math.PI / 180), 0, -Math.cos(v.yawDeg * Math.PI / 180));
            view.position.set(v.x, v.h, v.z); view.lookAt(view.position.clone().add(fwd)); view.updateMatrixWorld(); view.updateProjectionMatrix();
            group.updateMatrixWorld(true);
            hideNearCameras(THREE, group, view);
            group.traverse((o) => {
                if (o.name !== 'camera-marker') return;
                const d = o.getWorldPosition(new THREE.Vector3()).distanceTo(view.position);
                if (d < 1.2) { expect(o.visible).toBe(false); hiddenNear++; }
                if (o.visible) { expect(cameraFrameShare(THREE, o, view)).toBeLessThanOrEqual(CAMERA_MAX_FRAME_SHARE); checked++; }
                expect(o.parent!.children.find((c) => c.name !== 'camera-marker')!.visible).toBe(true); // the cone stays
            });
        }
        expect(checked).toBeGreaterThan(20);
        expect(hiddenNear).toBeGreaterThan(0);
        // and at 24mm a marker 1.2 m straight ahead is drawn (small enough), so the rule is not "hide them all"
        const { group } = buildBlockingFigures(THREE, { people: [], cameras: [{ lineId: 'x', name: '1X', at: { x: 0, z: -1.25 }, yawDeg: 90, hFovDeg: 60, heightM: 1.6 }], labels: false });
        const view = new THREE.PerspectiveCamera(verticalFov(24, aspect), aspect, 0.05, 1000);
        view.position.set(0, 1.6, 0); view.lookAt(0, 1.6, -1); view.updateMatrixWorld(); view.updateProjectionMatrix(); group.updateMatrixWorld(true);
        hideNearCameras(THREE, group, view);
        expect(group.getObjectByName('camera-marker')!.visible).toBe(true);
    });

    it('mannequins: the head is a shade darker than the body, and a thin dark outline goes round both', () => {
        const { group } = buildBlockingFigures(THREE, { people: [person({ colour: '#56B4E9' })], cameras: [], labels: true });
        const fig = group.children.find((c) => c.userData.kind === 'person')!;
        const body = fig.getObjectByName('body') as THREE.Mesh;
        const meshes = fig.children as THREE.Mesh[];
        const head = meshes.find((m) => m.geometry instanceof THREE.SphereGeometry && m.name !== 'outline')!;
        const bc = (body.material as THREE.MeshStandardMaterial).color, hc = (head.material as THREE.MeshStandardMaterial).color;
        expect(hc.r).toBeCloseTo(bc.r * HEAD_SHADE, 5);
        const outlines = meshes.filter((m) => m.name === 'outline');
        expect(outlines.length).toBe(2);
        for (const o of outlines) {
            const m = o.material as THREE.MeshBasicMaterial;
            expect(m.side).toBe(THREE.BackSide);
            expect(m.color.getHex()).toBe(OUTLINE_COLOUR);
            expect(o.scale.x).toBeGreaterThan(1); expect(o.scale.x).toBeLessThan(1.15);
        }
    });

    it('one colour per person: stable by id (not order), distinct up to 8', () => {
        const ids = ['char-maya', 'auto-sal', 'be-50656930-187', 'be-514c04bc-2d4', 'be-88c0b300-fb3', 'x6', 'x7', 'x8'];
        const a = personColours(ids), b = personColours([...ids].reverse());
        expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
        expect(new Set(a.values()).size).toBe(8);
    });

    it('two blues: the first 5 picks are 5 different hues; no {sky blue, blue} or {orange, yellow} pair in a scene while another hue is free', () => {
        expect(PERSON_PALETTE.slice(0, 5)).toEqual(['#E69F00', '#56B4E9', '#009E73', '#D55E00', '#CC79A7']);
        const pairs = [['#56B4E9', '#0072B2'], ['#E69F00', '#F0E442']];
        const clashes = (cs: string[]) => pairs.some(([x, y]) => cs.includes(x) && cs.includes(y));
        for (let n = 2; n <= 6; n++) expect(clashes([...personColours(Array.from({ length: n }, (_, i) => `p${i}`)).values()])).toBe(false);
        // even when saved colours ARE a look-alike pair (Maya sky blue, June blue): shown apart in that scene
        const shown = personColours(['maya', 'june', 'sal'], { maya: '#56B4E9', june: '#0072B2' });
        expect(clashes([...shown.values()])).toBe(false);
        expect(shown.get('june')).toBe('#0072B2'); // the first by id keeps its saved colour
    });

    it('colour never jumps: saved on the Bible person the first time they are placed; adding / removing a character changes nobody else', () => {
        const p = fixture();
        p.bibleEntities.push(...['char-maya', 'char-sal', 'char-june', 'char-aa'].map((id) => ({ id, name: id, type: 'character', description: '', shotIds: [], source: 'user' })) as never);
        p.coverage!['scene-1'].actorPositions['char-sal'] = { id: 'char-sal', name: 'Sal', x: 5, y: 9, facingDeg: 180 } as never;
        setProject(p);
        expect(B.keepPersonColours(cov())).toBe(2);
        const bible = () => useProjectStore.getState().project!.bibleEntities;
        const before = { maya: personColourOf(cov(), 'char-maya', bible()), sal: personColourOf(cov(), 'char-sal', bible()) };
        expect(bible().find((e) => e.id === 'char-maya')!.markColour).toBe(before.maya);
        expect(B.keepPersonColours(cov())).toBe(0); // saved once
        // add a character whose id sorts FIRST, then June; then remove Sal — Maya and Sal never change
        const withAll = { actorPositions: { ...cov().actorPositions, 'char-aa': {} as never, 'char-june': {} as never } };
        B.keepPersonColours(withAll);
        expect(personColourOf(withAll, 'char-maya', bible())).toBe(before.maya);
        expect(personColourOf(withAll, 'char-sal', bible())).toBe(before.sal);
        expect(new Set(['char-maya', 'char-sal', 'char-june', 'char-aa'].map((id) => personColourOf(withAll, id, bible()))).size).toBe(4);
        const noSal = { actorPositions: { 'char-maya': {} as never, 'char-june': {} as never } };
        expect(personColourOf(noSal, 'char-maya', bible())).toBe(before.maya);
        expect(personColourOf(noSal, 'char-june', bible())).toBe(personColourOf(withAll, 'char-june', bible()));
    });

    it('the 2D Blocking mark colour === the 3D body colour for the same character id', () => {
        const p = fixture();
        p.coverage!['scene-1'].actorPositions['char-sal'] = { id: 'char-sal', name: 'Sal', x: 5, y: 9, facingDeg: 180 } as never;
        setProject(p);
        const h = renderToStaticMarkup(<BlockingDiagram coverage={cov()} start={shotStartOf('scene-1', 'l1')} shot={useProjectStore.getState().project!.shotRows[0]} modelGets={null} chainChoices={[]}
            fullScreen={false} onFullScreen={() => {}} onAimCamera={() => {}} onMoveCamera={() => {}} onSetMove={() => {}} onClearMove={() => {}} onChain={() => {}} onSetActorMove={() => {}} />);
        const figs = B.roomFigures('scene-1', 'l1');
        const { group } = buildBlockingFigures(THREE, figs);
        expect(figs.people.length).toBe(2);
        for (const fp of figs.people) {
            const mark = new RegExp(`data-blocking-actor="${fp.id}"[^>]*? color="(#[0-9A-Fa-f]{6})"`).exec(h)?.[1];
            const body = bodyOf(group, 'person', fp.id).fig.getObjectByName('body') as THREE.Mesh;
            expect(mark).toBeTruthy();
            expect(`#${(body.material as THREE.MeshStandardMaterial).color.getHexString()}`.toLowerCase()).toBe(mark!.toLowerCase());
        }
        expect(figs.people[0].colour).not.toBe(figs.people[1].colour);
        // the saved Bible colour is THE colour in 2D and 3D
        expect(figs.people.find((x) => x.id === 'char-maya')!.colour).toBe(personColourOf(cov(), 'char-maya', useProjectStore.getState().project!.bibleEntities));
    });
});
