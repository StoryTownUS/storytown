/* previs-2b-directing lock (owner GO 2026-11-30) — LOCKS.md row "Directing in the 3D room".
   1 two ways to move: a Camera-view gesture = putCameraHere = ONE Ctrl+Z step (spot + aim + lens + HEIGHT "1.60 m");
     Free view never writes (the gesture + the lens strip only write in Camera view).
   2 camera keyframes: Set start = the shot camera; Set end = the move's END through setShotCameraMove (the SAME data the
     2D Blocking draws — cameraMoveOf); Clear end = still, the camera at its start; a linked move refuses; one undo each;
     the room's 1 / 2 and the AD's setShotCameraInRoom = setRoomCameraKey.
   3 Play moves the camera after Set end (previsFrameAt t=0 ≠ t=end, the end = where the room stood).
   4 the directing box: shared ui/command = shadcn's (cmdk); "swim" / "eat" / "pistol" / "sit"; empty = the commands + 8
     common; the 2D Blocking right-click and the room use the SAME DirectBox; "Walk to…" sets the actor move + its shape.
   5 aim by height: a level shot on June set to Child aims at her head; an adult at eye level is unchanged (no new picture).
   6 render on demand: idle = 0 draws after the settle frames; a poke draws; hidden / behind a dialog = 0; idle loops ≤ 15 / s.
   7 AD: setShotCameraInRoom appended last + read back; posture verbs ("sits") on the move tools set the Action too. */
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
import { cameraMoveOf } from '@/lib/coverage/dance';
import { setCameraFor } from '@/lib/coverage/set-view';
import { readShotBackgroundCrop } from '@/components/coverage/background-crop-actions';
import * as B from '@/components/coverage/blocking-3d-actions';
import { setWalkShape } from '@/components/coverage/blocking-actions';
import { setShotCamera } from '@/components/coverage/camera-actions';
import { linkShotToNext } from '@/components/coverage/dance-actions';
import { previsContextOf } from '@/components/coverage/previs-play-actions';
import { previsFrameAt, previsLengthOf } from '@/lib/set3d/previs';
import { headHeightM, personBody } from '@/lib/set3d/bodies';
import { COMMON_MOVEMENT_IDS, directRows, rankDirectRows } from '@/lib/set3d/direct-rows';
import { MOVEMENTS, movementOf } from '@/lib/set3d/movements';
import { drawScheduler, idleTicker, roomCanBeSeen, ROOM_SETTLE_FRAMES, IDLE_ANIM_FPS } from '@/components/bible/set-viewer-ui';
import { __resetCoverageUndo, coverageUndoLabels, hasCoverageUndo, undoCoverage } from '@/lib/undo/coverage-undo';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';

const WORLD = 'bible-world:proj-d:loc-hall:splat-500k:w1';
const SET = { status: 'ready', worldId: 'w1', metricScaleFactor: 2.1, groundPlaneOffset: 1.36, builtFrom: 'main', startedAt: 0, room: { w: 8, d: 20, h: 3.3, camX: 3, camY: 15 } } as LocationSet3D;

function fixture(): Project {
    const p = createProject('Directing');
    p.id = 'proj-d';
    const s = createScene('INT. CONCERT HALL - NIGHT', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [
        { id: 'loc-hall', name: 'INT. CONCERT HALL', type: 'location', media: { worldRef: WORLD }, set3d: SET },
        { id: 'char-june', name: 'June', type: 'character', age: '34' },
        { id: 'char-deke', name: 'Deke', type: 'character', age: '40', gender: 'male' },
    ] as never;
    p.shotRows = [
        createShotRow('scene-1', 0, 'Close on June', { id: 'shot-a', shotFraming: 'CU', focalLength: '200mm', locationId: 'loc-hall' }),
        createShotRow('scene-1', 1, 'Wide of the hall', { id: 'shot-b', shotFraming: 'WS', focalLength: '24mm', locationId: 'loc-hall' }),
    ];
    p.shotRows[0].durationSeconds = 4;
    const cov: SceneCoverage = {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 20 }, 'interior'), actors: [], roomId: 'set:loc-hall' },
        setups: [
            { id: 's1', label: '', x: 3, y: 15, aim: { x: 3, y: 5 }, subjectIds: ['char-june'], lineIds: ['l1'], order: 1 },
            { id: 's2', label: '', x: 6, y: 18, aim: { x: 4, y: 8 }, subjectIds: [], lineIds: ['l2'], order: 2 },
        ],
        lines: [
            { id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-a', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' },
            { id: 'l2', sceneId: 'scene-1', setupId: 's2', shotId: 'shot-b', start: { lineId: 'b', sentenceIndex: 0 }, end: { lineId: 'b', sentenceIndex: 0 }, status: 'approved' },
        ],
        actorPositions: {
            'char-june': { id: 'char-june', name: 'June', x: 3, y: 9, facingDeg: 90 },
            'char-deke': { id: 'char-deke', name: 'Deke', x: 6, y: 6, facingDeg: 180 },
        },
    } as SceneCoverage;
    p.coverage = { 'scene-1': cov };
    return p;
}
const setProject = (p: Project) => useProjectStore.setState({ project: p } as never);
const cov = () => useProjectStore.getState().project!.coverage!['scene-1'];
const row = (id = 'shot-a') => useProjectStore.getState().project!.shotRows.find((r) => r.id === id)!;
/** The room open on 1A, standing at `pose` (the viewer's door = what the bar's buttons + the AD read). */
function roomAt(position: [number, number, number], yawDeg: number, lensMm = 200) {
    useSetViewer.setState({
        locationId: 'loc-hall', shot: { sceneId: 'scene-1', lineId: 'l1' },
        door: { locationId: 'loc-hall', pose: () => ({ mode: 'walk', position, yawDeg, pitchDeg: 0, lensMm }), goTo: () => {}, renderPicture: async () => new Blob() },
    } as never);
}
const viewer = () => readFileSync('src/components/bible/SetViewer.tsx', 'utf8');

beforeEach(() => {
    setProject(fixture());
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Directing', lines: [
            { id: 'h1', type: 'scene-heading', text: 'INT. CONCERT HALL - NIGHT' }, { id: 'a', type: 'action', text: 'June waits.' }, { id: 'b', type: 'action', text: 'Deke sits at the counter.' },
        ], lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
    useSetViewer.getState().close();
    __resetCoverageUndo();
});

describe('1 · Camera view / Free view', () => {
    it('a Camera-view gesture = putCameraHere: spot + aim + lens + height in ONE Ctrl+Z step; undo puts the height back', () => {
        const out = B.putCameraHere('scene-1', 'l1', { position: [1, 1.234, -2], yawDeg: 90, lensMm: 85 });
        const s1 = cov().setups.find((s) => s.id === 's1')!;
        expect({ x: s1.x, y: s1.y }).toEqual({ x: 4, y: 13 });
        expect(row().focalLength).toBe('85mm');
        expect(row().cameraHeightM).toBe(1.23);
        expect(out.words).toMatch(/1\.23 m high/);
        expect(B.shotInRoomPose('scene-1', 'l1').position[1]).toBe(1.23); // the shot camera's height follows where you stood
        expect(coverageUndoLabels().undo).toBe('Put the camera here');
        expect(undoCoverage().ok).toBe(true);
        expect(hasCoverageUndo()).toBe(false); // it WAS one step
        expect(row().cameraHeightM).toBeUndefined();
        expect(B.cameraHeightWords(1.6)).toBe('1.60 m');
    });
    it('picking an Angle drops the stood-there height (the Angle\'s height again)', () => {
        B.putCameraHere('scene-1', 'l1', { position: [0, 2.2, 0], yawDeg: 0, lensMm: 200 });
        expect(row().cameraHeightM).toBe(2.2);
        setShotCamera('shot-a', { angle: 'low' });
        expect(row().cameraHeightM).toBeUndefined();
        expect(readShotBackgroundCrop('scene-1', 'l1').crop.heightM).toBe(0.6);
    });
    it('the room: Camera view commits only in Camera view, once per gesture; Free view never writes; the room opens in Camera view', () => {
        const v = viewer();
        expect(v).toMatch(/useState<ShotView>\('camera'\)/);
        expect(v).toMatch(/viewRef\.current !== 'camera' \|\| playRef\.current\?\.playing/); // the gesture commit refuses outside Camera view
        expect(v).toMatch(/if \(sh && viewRef\.current === 'camera'\) runEdit/); // the lens strip writes only in Camera view
        expect(v).toMatch(/gesture = false; cameraGestureRef\.current\?\.\(pose\(\)\)/); // ONE commit when the gesture ends
        expect(v).toMatch(/!pressed && !moveKeyHeld\(\)/);
        expect(v).toMatch(/ToggleGroup type="single"/);
        expect(v).toMatch(/Camera view <kbd/);
        expect(v).toMatch(/Free view <kbd/);
        expect(v).toMatch(/e\.code === 'KeyC'/);
        expect(v).toMatch(/e\.code === 'KeyV'/);
        expect(v).toMatch(/keysObj\.visible = viewRef\.current === 'free'/); // the shot camera + its frame only in Free view
        expect(v).toMatch(/Right-click a person/);
        expect(v).not.toMatch(/Alt = where they walk/); // the hidden Alt hint left the guide card
    });
});

describe('2 · camera keyframes = the Blocking\'s own move data', () => {
    it('Set end → setShotCameraMove END (cameraMoveOf, what the 2D draws); Set start keeps the move; one undo each', () => {
        roomAt([0, 1.6, -4], 0); // 4 m up the plan from the camera, looking North
        const r = B.setRoomCameraKey('end');
        expect(r.at).toEqual({ x: 3, y: 11 });
        const m = cameraMoveOf(cov(), 'l1')!;
        expect(m.start).toMatchObject({ x: 3, y: 15 });
        expect(m.end).toMatchObject({ x: 3, y: 11 });
        expect(m.path).toBe('straight');
        expect(coverageUndoLabels().undo).toBe('Set the camera move\'s end');
        roomAt([1, 1.5, 0], 0);
        B.setRoomCameraKey('start');
        expect(cameraMoveOf(cov(), 'l1')!.start).toMatchObject({ x: 4, y: 15 }); // the move's START moved, its end kept
        expect(cameraMoveOf(cov(), 'l1')!.end).toMatchObject({ x: 3, y: 11 });
        expect(undoCoverage().ok).toBe(true);
        expect(cameraMoveOf(cov(), 'l1')!.start).toMatchObject({ x: 3, y: 15 });
        expect(undoCoverage().ok).toBe(true);
        expect(cameraMoveOf(cov(), 'l1')).toBeNull();
        expect(hasCoverageUndo()).toBe(false);
    });
    it('standing on the start and looking elsewhere = a turn; nothing changed = a plain refusal', () => {
        roomAt([0, 1.6, 0], 90);
        B.setRoomCameraKey('end');
        expect(cameraMoveOf(cov(), 'l1')!.path).toBe('turn');
        setProject(fixture());
        roomAt([0, 1.6, 0], 0);
        expect(() => B.setRoomCameraKey('end')).toThrow(/where the camera starts/);
    });
    it('Clear end = still again, the camera standing at its START; a linked move refuses in plain words', () => {
        roomAt([1, 1.6, 0], 0);
        B.setRoomCameraKey('start');
        roomAt([1, 1.6, -3], 0);
        B.setRoomCameraKey('end');
        B.setRoomCameraKey('start'); // the move's start goes to (4, 12) — clearing must keep THIS spot
        const start = cameraMoveOf(cov(), 'l1')!.start;
        B.setRoomCameraKey('clear-end');
        expect(cov().cameraMoves?.l1).toBeUndefined();
        expect(cov().setups.find((s) => s.id === 's1')).toMatchObject({ x: start.x, y: start.y });
        expect(() => B.setRoomCameraKey('clear-end')).toThrow(/already holds still/);
        roomAt([0, 1.6, -6], 0);
        B.setRoomCameraKey('end'); // a move again, then link 1B to it
        linkShotToNext('scene-1', 'l1');
        useSetViewer.setState({ shot: { sceneId: 'scene-1', lineId: 'l2' } } as never);
        expect(() => B.setRoomCameraKey('end')).toThrow(/linked/);
    });
    it('the room needs to be open on that shot', () => {
        expect(() => B.setRoomCameraKey('start')).toThrow(/not open on a shot/);
        roomAt([0, 1.6, 0], 0);
        expect(() => B.setRoomCameraKey('start', '1B')).toThrow(/The room shows/);
    });
});

describe('3 · Play runs the keyframes', () => {
    it('after Set end, previsFrameAt moves the camera from the start to where the room stood', () => {
        roomAt([1, 1.6, -5], 0);
        B.setRoomCameraKey('end');
        const { cov: c, ctx } = previsContextOf('scene-1', 'l1');
        const T = previsLengthOf(ctx).seconds;
        const a = previsFrameAt(c, 'l1', 0, ctx).camera, b = previsFrameAt(c, 'l1', T, ctx).camera;
        expect(a.pos[0]).toBeCloseTo(0, 6);
        expect(a.pos[2]).toBeCloseTo(0, 6);
        expect(b.pos[0]).toBeCloseTo(1, 6); // the END = where the room stood
        expect(b.pos[2]).toBeCloseTo(-5, 6);
        const mid = previsFrameAt(c, 'l1', T / 2, ctx).camera;
        expect(mid.pos[2]).toBeLessThan(0);
        expect(mid.pos[2]).toBeGreaterThan(-5);
    });
});

describe('4 · the directing box (type to search)', () => {
    const ROOM = [{ id: 'walk-to', label: 'Walk to…' }, { id: 'stays-put', label: 'Stays put' }, { id: 'face', label: 'Face…' }, { id: 'body', label: 'Body…' }];
    const rows = directRows(ROOM);
    const top = (q: string) => rankDirectRows(rows, q)[0];
    it('every movement is searchable; empty = the commands + the 8 common movements', () => {
        expect(rows.filter((r) => r.kind === 'movement')).toHaveLength(MOVEMENTS.length);
        const empty = rankDirectRows(rows, '');
        expect(empty.map((r) => r.id)).toEqual([...ROOM.map((c) => c.id), ...COMMON_MOVEMENT_IDS]);
        expect(COMMON_MOVEMENT_IDS).toHaveLength(8);
        expect(COMMON_MOVEMENT_IDS.every((id) => !!movementOf(id))).toBe(true);
    });
    it('"swim" → Swim; "pistol" → the weapon rows; "sit" → the sit rows; "eat" → the closest or none; nonsense → none', () => {
        expect(top('swim').label).toBe('Swim');
        expect(rankDirectRows(rows, 'pistol').slice(0, 5).every((r) => r.group === 'weapon')).toBe(true);
        expect(rankDirectRows(rows, 'sit').slice(0, 3).every((r) => r.group === 'sit')).toBe(true);
        const eat = rankDirectRows(rows, 'eat');
        expect(eat.length === 0 || eat[0].kind === 'movement').toBe(true);
        expect(rankDirectRows(rows, 'zzqx')).toEqual([]);
        expect(top('walk to').id).toBe('walk-to'); // the direction commands match the typing too
    });
    it('the shared ui/command is shadcn\'s (cmdk) with credits; the room AND the 2D Blocking right-click use the SAME DirectBox', () => {
        const cmd = readFileSync('src/components/ui/command.tsx', 'utf8');
        expect(cmd).toMatch(/from "cmdk"/);
        expect(cmd).toMatch(/shadcn-ui\/ui/);
        const credits = readFileSync('src/lib/credits.ts', 'utf8');
        expect(credits).toMatch(/pacocoursey\/cmdk/);
        expect(credits).toMatch(/shadcn\/ui Command/);
        const box = readFileSync('src/components/coverage/ActionPick.tsx', 'utf8');
        expect(box).toMatch(/from '@\/components\/ui\/command'/);
        expect(box).toMatch(/rankDirectRows\(rows, q\)/); // the screen lists exactly what the test ranks
        expect(box).toMatch(/Type an action… \(sit, walk, eat, swim\)/);
        expect(viewer()).toMatch(/<DirectBox /);
        expect(readFileSync('src/components/coverage/BlockingDiagram.tsx', 'utf8')).toMatch(/<DirectBox /);
    });
    it('"Walk to…" = the floor click sets their END (setShotActorMove) and the second step its shape', () => {
        const v = viewer();
        // previs-2c-steps 2026-11-30: the floor click goes through walkStepInRoom — at 0 s that IS moveFigureInRoom(…, { end: true })
        expect(v).toMatch(/walkStepInRoom\(sh0\.sceneId, sh0\.lineId, ask\.id, ask\.atS, p\)/);
        expect(readFileSync('src/components/coverage/blocking-3d-actions.ts', 'utf8')).toMatch(/if \(atS < STEP_SNAP_S \/ 2\) \{ moveFigureInRoom\(sceneId, lineId, personId, world, \{ end: true \}\)/);
        expect(v).toMatch(/setWalkShape\(sh\.sceneId, sh\.lineId, personId, cmd as WalkShape\)/);
        expect(v).toMatch(/staysPut\(sh\.sceneId, sh\.lineId, personId\)/);
        B.moveFigureInRoom('scene-1', 'l1', 'char-june', { x: 2, z: -6 }, { end: true });
        setWalkShape('scene-1', 'l1', 'char-june', 'curve');
        expect(cov().actorMoves?.l1?.['char-june']).toMatchObject({ x: 5, y: 9, path: 'curve' });
    });
});

describe('5 · aim follows real height', () => {
    it('June set to Child → the level 200 mm close-up on her aims at her head', () => {
        const adult = readShotBackgroundCrop('scene-1', 'l1').crop;
        expect(adult.aimHeightM).toBeUndefined(); // an adult at eye level: as before (same picture key)
        expect(adult.poseKey).not.toMatch(/\|aim/);
        useProjectStore.getState().updateBibleEntity('char-june', { body: { kind: 'child', heightM: 1.2, byHand: true } } as never);
        const crop = readShotBackgroundCrop('scene-1', 'l1').crop;
        const head = headHeightM(personBody(useProjectStore.getState().project!.bibleEntities.find((e) => e.id === 'char-june') as never));
        expect(crop.aimHeightM).toBe(head);
        const look = setCameraFor(crop, cov().floorPlan, SET, 'loc-hall').look[1];
        expect(look).toBeGreaterThan(1.2 - (1.2 / 7.5) * 1.25); // within her head: chin …
        expect(look).toBeLessThanOrEqual(1.2); // … to the top
        const { cov: c, ctx } = previsContextOf('scene-1', 'l1');
        expect(previsFrameAt(c, 'l1', 0, ctx).camera.aim[1]).toBeCloseTo(look, 6); // Play aims there too
    });
});

describe('6 · render on demand', () => {
    it('idle = 0 draws once the settle frames are drawn; a poke draws again; a hidden / covered room draws nothing', () => {
        const s = drawScheduler();
        let n = 0;
        for (let i = 0; i < 600; i++) if (s.take()) n++; // ten idle seconds at 60 frames a second
        expect(n).toBe(ROOM_SETTLE_FRAMES); // only the first settle after opening
        let idle = 0;
        for (let i = 0; i < 600; i++) if (s.take()) idle++;
        expect(idle).toBe(0);
        s.poke();
        let after = 0;
        for (let i = 0; i < 60; i++) if (s.take()) after++;
        expect(after).toBe(ROOM_SETTLE_FRAMES);
        s.poke();
        expect(s.take(false)).toBe(false); // hidden tab / behind a dialog
        const shown = { getClientRects: () => [{}] }, closed = { getClientRects: () => [] };
        expect(roomCanBeSeen({ visibilityState: 'hidden', querySelectorAll: () => [] } as never)).toBe(false);
        expect(roomCanBeSeen({ visibilityState: 'visible', querySelectorAll: () => [shown] } as never)).toBe(false);
        expect(roomCanBeSeen({ visibilityState: 'visible', querySelectorAll: () => [] } as never)).toBe(true);
        // a CLOSED panel kept in the page (live: hidden .bdp-panel role="dialog") must not freeze the room
        expect(roomCanBeSeen({ visibilityState: 'visible', querySelectorAll: () => [closed] } as never)).toBe(true);
        // the AD panel (role="dialog", docked or floating) never counts as a cover — it froze every AD-driven room test
        let asked = '';
        roomCanBeSeen({ visibilityState: 'visible', querySelectorAll: (s: string) => { asked = s; return []; } } as never);
        expect(asked).toContain(':not(.ad-panel)');
    });
    it('an idle mannequin loop ticks at most IDLE_ANIM_FPS a second', () => {
        const tick = idleTicker();
        let steps = 0;
        for (let i = 0; i < 60; i++) if (tick(1 / 60) > 0) steps++;
        expect(steps).toBeLessThanOrEqual(IDLE_ANIM_FPS);
        expect(steps).toBeGreaterThanOrEqual(IDLE_ANIM_FPS - 1);
        const v = viewer();
        expect(v).toMatch(/if \(!sched\.take\(roomCanBeSeen\(\)\)\) return;\s*renderer\.render\(scene, camera\)/);
        expect(v).toMatch(/data-set-draws|dataset\.setDraws/);
    });
});

describe('7 · the AD', () => {
    it('setShotCameraInRoom is appended last, calls setRoomCameraKey and is read back', async () => {
        const t = AD_TOOLS[AD_TOOLS.length - 10]; // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey)
        expect(t.key).toBe('setShotCameraInRoom');
        expect(CONFIRMS.setShotCameraInRoom).toBeTypeOf('function');
        expect(readFileSync('src/lib/assistant-director/ad-set-viewer-tools.ts', 'utf8')).toMatch(/setRoomCameraKey\(key,/);
        expect(viewer()).toMatch(/setRoomCameraKey\(which\)/); // the bar's buttons + 1 / 2: the SAME door
        roomAt([0, 1.6, -3], 0);
        const r = await t.run({ which: 'end', shot: '1A' }, {} as never);
        expect(r.ok, JSON.stringify(r)).toBe(true);
        expect(cameraMoveOf(cov(), 'l1')!.end).toMatchObject({ x: 3, y: 12 });
        const v = await CONFIRMS.setShotCameraInRoom({ which: 'end' }, r, {} as never);
        expect(v).toMatchObject({ ok: true });
        expect((await t.run({ which: 'sideways' }, {} as never)).ok).toBe(false);
    });
    it('"Deke sits at the counter" → the move tool with doing = sits moves him AND sets his Action', async () => {
        const t = AD_TOOLS.find((x) => x.key === 'setCharacterStartInShot')!;
        expect(t.params.some((p) => p.id === 'doing')).toBe(true);
        expect(AD_TOOLS.find((x) => x.key === 'moveCharacterDuringShot')!.params.some((p) => p.id === 'doing')).toBe(true);
        const r = await t.run({ scene: '1', shot: 'shot-b', character: 'Deke', at: '5,4', doing: 'sits' }, {} as never);
        expect(r.ok, JSON.stringify(r)).toBe(true);
        expect(movementOf(cov().actorActions?.l2?.['char-deke'])?.group).toBe('sit');
        expect(String(r.message)).toMatch(/action in that shot is now: Sitting/);
        const no = await t.run({ scene: '1', shot: 'shot-b', character: 'Deke', at: '5,5', doing: 'contemplates the void' }, {} as never);
        expect(no.ok).toBe(true); // the move stands …
        expect(String(no.message)).toMatch(/ask the director/); // … and it asks about the action, never a random pick
    });
});
