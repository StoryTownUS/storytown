/* ═══════════════════════════════════════════════════════════════
   blocking-3d (owner 2026-11-29: "one room, three views") — a shot's Blocking seen AND edited inside the location's
   3D set. ONE function per action, the buttons AND the AD:
     seeInRoomBlocker      why "See it in the room" can't open (plain words + whether "Read the room" fixes it), or null
     seeShotInRoom         Blocking's "See it in the room" (toolbar + camera card) AND the AD's seeShotInRoom → the set
                           viewer in Shot mode, standing at the shot's camera
     shotInRoomPose        THE shot camera in the set = the shot background's camera (readShotBackgroundCrop →
                           set-view setCameraFor): same spot / aim / lens / height, so the view = the background
     keepPersonColours     saves a Bible markColour for each newly placed person (the Blocking diagram calls it)
     roomFigures           the shot's people (start, walk end, facing) + the scene's other cameras, on the set's floor
     moveFigureInRoom      drag a figure in 3D = the diagram's drag: start → moveActor (scene's first shot) or
                           setShotActorStart (later shots); end (Alt) → setShotActorMove
     turnFigureInRoom      R / right-drag = blocking-actions turnPersonInShot (the same door split)
     putCameraHere         where you stand + where you look + the lens (+ previs-2b: the height) → this shot's camera
                           = the camera START (key 1 / Set start / Camera view's gestures), ONE Ctrl+Z step
     setCameraEndHere      previs-2b: where you stand + look → the camera move's END (setShotCameraMove — the SAME data
                           the 2D Blocking draws and Play runs). Key 2 / Set end. ONE Ctrl+Z step
     clearCameraEnd        previs-2b: "Clear end" — a still shot again, the camera staying at its START. ONE Ctrl+Z step
     setShotLensInRoom     the Shot-mode lens strip = setShotCamera's lens (the shot's lens, not only the viewer's)
     useRoomViewAsBackground   = makeShotBackgroundCrop (the Coverage door), nothing new rendered here
   NEVER writes the coverage itself: every edit goes through the page's own actions, so the Blocking diagram and the
   floor plan (same store) show it at once and Ctrl+Z undoes it everywhere. Plan ↔ world only via lib/coverage/set-view.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { useSetViewer } from '@/stores/set-viewer-store';
import type { SceneCoverage } from '@/lib/coverage/model';
import type { Point } from '@/lib/coverage';
import { cameraMoveOf } from '@/lib/coverage/dance';
import { newMarkColours, personColourOf, savedColoursOf } from '@/lib/coverage/person-colour';
import { CAMERA_HEIGHT } from '@/lib/coverage/background-crop';
import { actorStartDoor } from '@/lib/coverage/blocking-edits';
import { sceneLocationId } from '@/lib/coverage/scene-location';
import { horizontalFov, lensMm } from '@/lib/coverage/geometry';
import {
    PLAN_NOT_SET_ROOM_WORDS, SET_NO_ROOM_WORDS, planCameraOfSetView, planFacingOfYaw, planPointFromWorld, setCameraFor, setRoomFor,
    worldPointOfPlan, yawOfPlanFacing,
} from '@/lib/coverage/set-view';
import { SET_LENSES, yawPitchOf, type SetPose } from '@/lib/set3d/set-files';
import { previsMovementOf } from '@/lib/set3d/previs';
import { personStepsOf, SIT_ENTER_ID, SIT_EXIT_ID, SIT_IDLE_ID, STEP_SNAP_S } from '@/lib/set3d/steps';
import { WALK_MOVEMENT_ID } from '@/lib/set3d/movements';
import { personBody, type BodyKindId } from '@/lib/set3d/bodies';
import type { BlockingLayer } from '@/lib/coverage/blocking-layers';
import { coverageStep } from '@/lib/undo/coverage-undo';
import { currentShotNames, moveActor, moveCamera, aimCamera, readSceneCoverage } from './coverage-actions';
import { findShot, setShotCamera } from './camera-actions';
import { clearShotCameraMove, setShotActorMove, setShotCameraMove, personOfShot, shotStartOf } from './dance-actions';
import { addCameraKeyAt, addPersonStep } from './step-actions';
import { setShotActorStart } from './sequence-actions';
import { turnPersonInShot } from './blocking-actions';
import { makeShotBackgroundCrop, readShotBackgroundCrop } from './background-crop-actions';

/** The plain mannequin's height (metres) = BODY_KINDS adult man (previs-1b-bodies: each person's own height = lib/set3d/bodies personBody). */
export const FIGURE_HEIGHT_M = 1.75;

function project() {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    return p;
}

/** Save a mark colour on each of the scene's people who has none yet (Bible `markColour`), so adding / removing a
 *  character never changes anyone's colour later. Only the Blocking diagram calls it (when its people change) — the 3D
 *  view saves nothing on open and shows the same colours (personColours gives an unsaved person what this saves).
 *  No project open = nothing to save to. */
export function keepPersonColours(cov: Pick<SceneCoverage, 'actorPositions'>): number {
    const st = useProjectStore.getState();
    const bible = st.project?.bibleEntities;
    if (!bible) return 0;
    const fresh = [...newMarkColours(Object.keys(cov.actorPositions ?? {}), savedColoursOf(bible))].filter(([id]) => bible.some((e) => e.id === id));
    for (const [id, markColour] of fresh) st.updateBibleEntity(id, { markColour });
    return fresh.length;
}

function covOf(sceneId: string): SceneCoverage {
    const c = readSceneCoverage(sceneId);
    if (!c) throw new Error('This scene has no coverage yet — open it in Coverage first.');
    return c;
}

/** The scene's location + its set (no check). */
function sceneSet(sceneId: string) {
    const p = project();
    const scene = p.scenes.find((s) => s.id === sceneId);
    if (!scene) throw new Error('That scene is not in this project any more.');
    const locId = sceneLocationId(scene, p.shotRows, p.bibleEntities);
    const loc = locId ? p.bibleEntities.find((e) => e.id === locId) : undefined;
    return { loc, locId: loc?.id ?? null };
}

export interface SeeInRoomBlock {
    words: string;
    /** true = "Read the room" (readRoomFromSet's ask) fixes it. */
    readRoom: boolean;
}

/** Why the scene's shots can't be seen in the room, or null when they can. Plain words, the same as the backgrounds. */
export function seeInRoomBlocker(sceneId: string): SeeInRoomBlock | null {
    let s: ReturnType<typeof sceneSet>;
    try { s = sceneSet(sceneId); } catch (err) { return { words: err instanceof Error ? err.message : String(err), readRoom: false }; }
    const { loc, locId } = s;
    if (!loc || !locId) return { words: 'This scene has no Story Bible location yet — there is no room to stand in.', readRoom: false };
    if (!loc.set3d || loc.set3d.status !== 'ready') return { words: `${loc.name} has no ready 3D set yet — build it in the Story Bible (Build 3D set).`, readRoom: false };
    if (!loc.media?.worldRef) return { words: `${loc.name}'s 3D set has no walk-in file saved — only the 360 view, so a shot can't be stood in.`, readRoom: false };
    const cov = readSceneCoverage(sceneId);
    if (!cov) return { words: 'This scene has no coverage yet — open it in Coverage first.', readRoom: false };
    try { setRoomFor(cov.floorPlan, loc.set3d, locId); } catch (err) {
        const words = err instanceof Error ? err.message : String(err);
        return { words, readRoom: words === PLAN_NOT_SET_ROOM_WORDS || words === SET_NO_ROOM_WORDS };
    }
    return null;
}

/** THE shot camera in the set: the shot background's camera (start frame), as a viewer pose. Throws in plain words. */
export function shotInRoomPose(sceneId: string, lineId: string): SetPose {
    const { loc, locId } = sceneSet(sceneId);
    if (!loc?.set3d || !locId) throw new Error('This scene has no 3D set to stand in.');
    const view = readShotBackgroundCrop(sceneId, lineId, 'start');
    const cam = setCameraFor(view.crop, covOf(sceneId).floorPlan, loc.set3d, locId);
    const yp = yawPitchOf([cam.look[0] - cam.position[0], cam.look[1] - cam.position[1], cam.look[2] - cam.position[2]]);
    return { mode: 'walk', position: cam.position, yawDeg: yp.yawDeg, pitchDeg: yp.pitchDeg, lensMm: view.crop.lensMm };
}

export interface RoomShot { lineId: string; shotId: string; name: string }

/** The scene's shots that have a camera, in shot-list order (prev / next arrows). By id, never by place. */
export function roomShotsOf(sceneId: string): RoomShot[] {
    const cov = covOf(sceneId);
    const names = currentShotNames();
    const order = new Map(project().shotRows.map((r, i) => [r.id, i]));
    return cov.lines
        .filter((l) => !!l.shotId && !!l.setupId && cov.setups.some((s) => s.id === l.setupId))
        .map((l) => ({ lineId: l.id, shotId: l.shotId!, name: names.get(l.shotId!) ?? l.shotId! }))
        .sort((a, b) => (order.get(a.shotId) ?? 1e9) - (order.get(b.shotId) ?? 1e9));
}

/** "1C" — the shot list's name of a line. */
export function roomShotName(sceneId: string, lineId: string): string {
    return roomShotsOf(sceneId).find((s) => s.lineId === lineId)?.name ?? 'This shot';
}

/** Blocking's "See it in the room" AND the AD's seeShotInRoom: the set viewer in Shot mode for one shot (its name
 *  "1C" or id). Throws the plain reason when the room can't be shown. Opens a view; changes nothing. */
export function seeShotInRoom(shot: string): { sceneId: string; lineId: string; locationId: string; words: string } {
    const row = findShot(shot);
    const cov = covOf(row.sceneId);
    const line = cov.lines.find((l) => l.shotId === row.id);
    if (!line?.setupId) throw new Error('This shot has no camera on the floor plan yet — place it in Blocking first.');
    const block = seeInRoomBlocker(row.sceneId);
    if (block) throw new Error(block.words);
    const pose = shotInRoomPose(row.sceneId, line.id); // loud before the window opens
    const { loc } = sceneSet(row.sceneId);
    useSetViewer.getState().openShot(loc!.id, { sceneId: row.sceneId, lineId: line.id });
    const name = roomShotName(row.sceneId, line.id);
    return { sceneId: row.sceneId, lineId: line.id, locationId: loc!.id, words: `${name} in ${loc!.name}'s 3D set — standing at its camera (${pose.lensMm}mm, ${pose.position[1].toFixed(1)} m high).` };
}

export interface RoomPerson {
    id: string; name: string;
    /** previs-1b-bodies: their body (Bible `body`, else worked out from the Bible's words — lib/set3d/bodies personBody). */
    heightM: number; body: BodyKindId;
    /** THE person colour (lib/coverage/person-colour) — the same as their mark on the Blocking diagram. */
    colour: string;
    at: { x: number; z: number }; yawDeg: number;
    /** Where they walk to during the shot (faint copy + ground line). */
    end?: { x: number; z: number; yawDeg: number };
    /** previs-1-movements: their Action in this shot (movement id; the automatic default when none is saved). */
    action: string;
    /** previs-2c-steps: the other clips their steps play (later steps + the Stand up / Sit down bridges + Walk). */
    moves?: string[];
}
export interface RoomCamera { lineId: string; name: string; at: { x: number; z: number }; yawDeg: number; hFovDeg: number; /** the shot's Angle height (m) */ heightM: number }

/** What Shot mode draws: the shot's people at its START (+ walk end) and the scene's OTHER cameras, honouring the
 *  Blocking "Show:" row (people / cameras / labels hidden = not drawn here either). */
/** previs-2c-steps: every clip a person's steps may play (one list = no extra clips: Play = the one Action, as before). */
function stepMovesOf(steps: readonly { movementId: string }[]): string[] {
    return steps.length < 2 ? [] : [...new Set([...steps.map((s) => s.movementId), WALK_MOVEMENT_ID, SIT_ENTER_ID, SIT_EXIT_ID, SIT_IDLE_ID])];
}

export function roomFigures(sceneId: string, lineId: string, hidden: readonly BlockingLayer[] = []): { people: RoomPerson[]; cameras: RoomCamera[]; labels: boolean } {
    const { loc, locId } = sceneSet(sceneId);
    if (!loc?.set3d || !locId) throw new Error('This scene has no 3D set to stand in.');
    const cov = covOf(sceneId);
    const toW = (p: Point) => worldPointOfPlan(p, cov.floorPlan, loc.set3d!, locId);
    const st = shotStartOf(sceneId, lineId);
    const bodyOf = (id: string) => { const b = personBody(project().bibleEntities.find((e) => e.id === id)); return { heightM: b.heightM, body: b.kind }; };
    const people: RoomPerson[] = hidden.includes('people') ? [] : [...st.actors, ...st.offSet.filter((o) => o.end)].map((a) => ({
        id: a.id, name: a.name, ...bodyOf(a.id), colour: personColourOf(cov, a.id, project().bibleEntities), at: toW(a.start), yawDeg: yawOfPlanFacing(a.start.facingDeg),
        // previs-2-play: the clip Play plays (their Action; a walker whose Action doesn't travel walks) — lib/set3d/previs
        action: previsMovementOf(cov.actorActions?.[lineId]?.[a.id], a.start, a.end),
        moves: stepMovesOf(personStepsOf(cov, lineId, a.id, a.end)),
        ...(a.end ? { end: { ...toW(a.end), yawDeg: yawOfPlanFacing(a.end.facingDeg) } } : {}),
    }));
    const names = currentShotNames();
    const cameras: RoomCamera[] = hidden.includes('cameras') ? [] : cov.lines
        .filter((l) => l.id !== lineId && !!l.setupId)
        .flatMap((l) => {
            const s = cov.setups.find((x) => x.id === l.setupId);
            if (!s) return [];
            const pose = cameraMoveOf(cov, l.id)?.start ?? { x: s.x, y: s.y, aim: s.aim };
            const at = toW(pose), aim = toW(pose.aim);
            const row = l.shotId ? project().shotRows.find((r) => r.id === l.shotId) : undefined;
            const yaw = yawPitchOf([aim.x - at.x, 0, aim.z - at.z]).yawDeg;
            // the shot's Angle height (the background's camera); a line the crop can't read yet is drawn at eye level
            let heightM = CAMERA_HEIGHT['eye-level'].heightM;
            try { heightM = readShotBackgroundCrop(sceneId, l.id, 'start').crop.heightM; } catch { /* drawing only: eye level */ }
            return [{ lineId: l.id, name: (l.shotId && names.get(l.shotId)) || s.label || 'Camera', at, yawDeg: yaw, hFovDeg: horizontalFov(lensMm(row?.focalLength ?? s.lens)), heightM }];
        });
    return { people, cameras, labels: !hidden.includes('labels') };
}

function roomSet(sceneId: string) {
    const { loc, locId } = sceneSet(sceneId);
    if (!loc?.set3d || !locId) throw new Error('This scene has no 3D set to stand in.');
    return { set: loc.set3d, locId };
}

/** A figure dropped on the set's floor (world x, z) → the SAME door as the diagram's drag. `end` (Alt+drag) = where they
 *  walk to during this shot. Returns the plan spot (metres). Loud (outside the room, not in the shot). */
export function moveFigureInRoom(sceneId: string, lineId: string, actorId: string, world: { x: number; z: number }, opts: { end?: boolean } = {}): Point {
    const { set, locId } = roomSet(sceneId);
    const p = planPointFromWorld(world, covOf(sceneId).floorPlan, set, locId);
    const at = { x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 };
    const a = personOfShot(sceneId, lineId, actorId);
    if (!a) throw new Error('That character is not in the scene when this shot starts.');
    if (opts.end) {
        setShotActorMove(sceneId, lineId, a.id, { x: at.x, y: at.y, facingDeg: a.end?.facingDeg ?? a.start.facingDeg, ...(a.end?.path ? { path: a.end.path } : {}) });
    } else if (actorStartDoor(a) === 'scene') {
        moveActor(sceneId, a.id, at);
    } else {
        setShotActorStart(sceneId, lineId, a.id, { ...at, facingDeg: a.start.facingDeg });
    }
    return at;
}

/** R / right-drag in 3D: the person faces `yawDeg` (set yaw) at the start of this shot (turnPersonInShot's door split). */
export function turnFigureInRoom(sceneId: string, lineId: string, actorId: string, yawDeg: number): number {
    if (!Number.isFinite(yawDeg)) throw new Error('Turning a character needs a direction in degrees.');
    const deg = planFacingOfYaw(yawDeg);
    turnPersonInShot(sceneId, lineId, actorId, deg);
    return deg;
}

/** The lens id of a viewer lens (mm) — Blocking's list only. */
function lensIdOf(mm: number) {
    const l = SET_LENSES.find((x) => x.mm === mm);
    if (!l) throw new Error(`${mm}mm is not on the lens list (${SET_LENSES.map((x) => x.mm).join(', ')}).`);
    return l.id;
}

/** Shot mode's lens strip: the SHOT's lens (setShotCamera — the camera card's Lens). */
export function setShotLensInRoom(sceneId: string, lineId: string, mm: number): void {
    const line = covOf(sceneId).lines.find((l) => l.id === lineId);
    if (!line?.shotId) throw new Error('This shot is not in the shot list, so its lens can\'t be saved.');
    setShotCamera(line.shotId, { lens: lensIdOf(mm) });
}

/** "Put the camera here" / Set start (key 1) / a Camera-view gesture: where the viewer stands + where it looks + its lens
 *  + its HEIGHT (previs-2b, owner 2026-11-30: the shot's camera height follows where you stand) → this shot's camera.
 *  ONE Ctrl+Z step (the nested actions record nothing of their own), read back. A camera with its own move keeps the
 *  move: its START goes here (the diagram's rule). */
export function putCameraHere(sceneId: string, lineId: string, pose: Pick<SetPose, 'position' | 'yawDeg' | 'lensMm'>): { at: Point; aim: Point; words: string } {
    const { set, locId } = roomSet(sceneId);
    const lens = lensIdOf(pose.lensMm);
    const out = coverageStep('Put the camera here', () => {
        const cov = covOf(sceneId);
        const line = cov.lines.find((l) => l.id === lineId);
        const s = line?.setupId ? cov.setups.find((x) => x.id === line.setupId) : undefined;
        if (!line || !s) throw new Error('This shot has no camera on the floor plan yet — place it in Blocking first.');
        const move = cov.cameraMoves?.[lineId];
        if (move?.chainFrom) throw new Error(linkedWords(sceneId, lineId));
        const from = cameraMoveOf(cov, lineId)?.start ?? { x: s.x, y: s.y, aim: s.aim };
        const dist = Math.hypot(from.aim.x - from.x, from.aim.y - from.y);
        const { at, aim } = planCameraOfSetView({ x: pose.position[0], z: pose.position[2], yawDeg: pose.yawDeg }, dist, cov.floorPlan, set, locId);
        if (move?.start && !move.chainFrom) {
            setShotCameraMove(sceneId, lineId, { ...move, start: { x: at.x, y: at.y, aim } });
        } else {
            moveCamera(sceneId, s.id, at);
            aimCamera(sceneId, s.id, aim);
        }
        const row = line.shotId ? project().shotRows.find((r) => r.id === line.shotId) : undefined;
        if (row && row.focalLength !== lens) setShotCamera(row.id, { lens });
        if (row) saveCameraHeight(row.id, pose.position[1]);
        // read back (the actions each throw too; this is the whole step)
        const after = covOf(sceneId);
        const now = cameraMoveOf(after, lineId)?.start ?? (() => { const x = after.setups.find((y) => y.id === s.id)!; return { x: x.x, y: x.y, aim: x.aim }; })();
        if (Math.abs(now.x - at.x) > 0.01 || Math.abs(now.y - at.y) > 0.01) throw new Error('The camera did not move to where you are standing.');
        return { at, aim };
    });
    const name = roomShotName(sceneId, lineId);
    return { ...out, words: `${name}'s camera is now where you stand (${pose.lensMm}mm, ${cameraHeightWords(pose.position[1])} high) — on the floor plan and in Blocking. Ctrl+Z puts it back.` };
}

/** A camera height stood in the room, kept between these (m). */
export const CAMERA_HEIGHT_MIN_M = 0.1;
export const CAMERA_HEIGHT_MAX_M = 6;
const heightOf = (y: number) => Math.round(Math.min(CAMERA_HEIGHT_MAX_M, Math.max(CAMERA_HEIGHT_MIN_M, y)) * 100) / 100;
/** "1.60 m" */
export const cameraHeightWords = (y: number) => `${heightOf(y).toFixed(2)} m`;

/** The shot row's camera height (inside a step; read back). */
function saveCameraHeight(shotId: string, y: number): void {
    if (!Number.isFinite(y)) throw new Error('The camera height is not a number.');
    const h = heightOf(y);
    if (project().shotRows.find((r) => r.id === shotId)?.cameraHeightM === h) return;
    useProjectStore.getState().updateShotRow(shotId, { cameraHeightM: h });
    if (project().shotRows.find((r) => r.id === shotId)?.cameraHeightM !== h) throw new Error('The camera height did not save.');
}

const linkedWords = (sceneId: string, lineId: string) =>
    `${roomShotName(sceneId, lineId)}'s camera starts where the shot before ends (they are linked) — unlink it in Blocking first.`;

/** Set end (key 2): where the viewer stands + looks → the END of this shot's camera move (setShotCameraMove — the
 *  2D Blocking's move, which Play runs). No move yet = a straight move from the camera's spot; a move keeps its path
 *  shape. Standing on the start spot and looking elsewhere = a turn in place. The lens is the shot's (one per shot).
 *  ponytail: one height per shot (the move has no end height) — the end keeps the start's height. ONE Ctrl+Z step. */
export function setCameraEndHere(sceneId: string, lineId: string, pose: Pick<SetPose, 'position' | 'yawDeg' | 'lensMm'>): { at: Point; aim: Point; words: string } {
    const { set, locId } = roomSet(sceneId);
    const lens = lensIdOf(pose.lensMm);
    const out = coverageStep('Set the camera move\'s end', () => {
        const cov = covOf(sceneId);
        const line = cov.lines.find((l) => l.id === lineId);
        const s = line?.setupId ? cov.setups.find((x) => x.id === line.setupId) : undefined;
        if (!line || !s) throw new Error('This shot has no camera on the floor plan yet — place it in Blocking first.');
        const move = cov.cameraMoves?.[lineId];
        if (move?.chainFrom) throw new Error(linkedWords(sceneId, lineId));
        const from = cameraMoveOf(cov, lineId)?.start ?? { x: s.x, y: s.y, aim: s.aim };
        const dist = Math.hypot(from.aim.x - from.x, from.aim.y - from.y);
        const { at, aim } = planCameraOfSetView({ x: pose.position[0], z: pose.position[2], yawDeg: pose.yawDeg }, dist, cov.floorPlan, set, locId);
        const still = Math.hypot(at.x - from.x, at.y - from.y) < 0.05;
        const turned = Math.abs(((yawPitchOf([aim.x - at.x, 0, aim.y - at.y]).yawDeg - yawPitchOf([from.aim.x - from.x, 0, from.aim.y - from.y]).yawDeg + 540) % 360) - 180) >= 1;
        if (still && !turned) throw new Error('The end is where the camera starts — walk or look somewhere else first, then Set end.');
        const path = still ? 'turn' : move && move.path !== 'turn' ? move.path : 'straight';
        setShotCameraMove(sceneId, lineId, { ...(move ?? {}), end: { x: at.x, y: at.y, aim }, path });
        const row = line.shotId ? project().shotRows.find((r) => r.id === line.shotId) : undefined;
        if (row && row.focalLength !== lens) setShotCamera(row.id, { lens });
        const now = cameraMoveOf(covOf(sceneId), lineId);
        if (!now || (!still && (Math.abs(now.end.x - at.x) > 0.01 || Math.abs(now.end.y - at.y) > 0.01))) throw new Error('The camera move\'s end did not save.');
        return { at, aim };
    });
    return { ...out, words: `${roomShotName(sceneId, lineId)}'s camera now moves to where you stand — Play runs it; Blocking draws it. Ctrl+Z takes it back.` };
}

/** Clear end: this shot's camera holds still again, standing at its START (the move's start becomes the camera spot).
 *  ONE Ctrl+Z step. A linked move refuses (plain words); no move = says it is already still. */
export function clearCameraEnd(sceneId: string, lineId: string): { words: string } {
    coverageStep('Clear the camera move\'s end', () => {
        const cov = covOf(sceneId);
        const line = cov.lines.find((l) => l.id === lineId);
        const s = line?.setupId ? cov.setups.find((x) => x.id === line.setupId) : undefined;
        if (!line || !s) throw new Error('This shot has no camera on the floor plan yet — place it in Blocking first.');
        if (cov.cameraMoves?.[lineId]?.chainFrom) throw new Error(linkedWords(sceneId, lineId));
        const m = cameraMoveOf(cov, lineId);
        if (!m) throw new Error(`${roomShotName(sceneId, lineId)}'s camera already holds still — there is no end to clear.`);
        clearShotCameraMove(sceneId, lineId);
        if (Math.abs(s.x - m.start.x) > 1e-6 || Math.abs(s.y - m.start.y) > 1e-6) moveCamera(sceneId, s.id, { x: m.start.x, y: m.start.y });
        aimCamera(sceneId, s.id, m.start.aim);
        const after = covOf(sceneId);
        const now = after.setups.find((x) => x.id === s.id)!;
        if (after.cameraMoves?.[lineId] || Math.abs(now.x - m.start.x) > 0.01 || Math.abs(now.y - m.start.y) > 0.01) throw new Error('The camera move did not clear.');
    });
    return { words: `${roomShotName(sceneId, lineId)} is a still shot again — the camera stays at its start.` };
}

export type RoomCameraKey = 'start' | 'end' | 'clear-end';

/** previs-2b: THE keyframe door of the open room — Set start (1) / Set end (2) / Clear end in the bar AND the AD's
 *  setShotCameraInRoom: the room's current view (its door pose: where you stand + look + lens) → putCameraHere /
 *  setCameraEndHere / clearCameraEnd. `shot` (optional, "1C") must be the shot the room shows. Throws in plain words. */
export function setRoomCameraKey(which: RoomCameraKey, shot?: string): { words: string; sceneId: string; lineId: string; at?: Point } {
    const v = useSetViewer.getState();
    if (!v.shot || !v.locationId) throw new Error('The 3D room is not open on a shot — open it first (See it in the room).');
    const { sceneId, lineId } = v.shot;
    if (shot && shot.trim()) {
        const want = shot.trim().toLowerCase();
        const name = roomShotName(sceneId, lineId);
        const row = covOf(sceneId).lines.find((l) => l.id === lineId)?.shotId;
        if (want !== name.toLowerCase() && want !== lineId.toLowerCase() && want !== row?.toLowerCase()) throw new Error(`The room shows ${name}, not ${shot.trim()} — open ${shot.trim()} in the room first.`);
    }
    if (which === 'clear-end') return { ...clearCameraEnd(sceneId, lineId), sceneId, lineId };
    if (which !== 'start' && which !== 'end') throw new Error(`"${String(which)}" is not a camera keyframe — say start, end or clear-end.`);
    if (!v.door || v.door.locationId !== v.locationId) throw new Error('The 3D room is still loading — try again once it is drawn.');
    const pose = v.door.pose();
    const r = which === 'start' ? putCameraHere(sceneId, lineId, pose) : setCameraEndHere(sceneId, lineId, pose);
    return { words: r.words, sceneId, lineId, at: r.at };
}

/** "Use as this shot's background" = the Coverage door (makeShotBackgroundCrop), start frame. */
export function useRoomViewAsBackground(sceneId: string, lineId: string) {
    return makeShotBackgroundCrop(sceneId, lineId, 'start');
}

/** previs-2c-steps: "Add camera key (K)" in the room AND the AD's addCameraKey — the room's view now (where you stand +
 *  look + lens + height) → a middle camera key at `atS` seconds (step-actions addCameraKeyAt; Play / previsFrameAt ease
 *  START → keys → END through it). `shot` (optional) must be the shot the room shows. ONE Ctrl+Z step. */
export function addRoomCameraKey(atS: number, shot?: string): { words: string; sceneId: string; lineId: string; keyId: string; atS: number } {
    const v = useSetViewer.getState();
    if (!v.shot || !v.locationId) throw new Error('The 3D room is not open on a shot — open it first (See it in the room).');
    const { sceneId, lineId } = v.shot;
    const name = roomShotName(sceneId, lineId);
    if (shot && shot.trim() && ![name.toLowerCase(), lineId.toLowerCase()].includes(shot.trim().toLowerCase())) throw new Error(`The room shows ${name}, not ${shot.trim()} — open ${shot.trim()} in the room first.`);
    if (!v.door || v.door.locationId !== v.locationId) throw new Error('The 3D room is still loading — try again once it is drawn.');
    if (covOf(sceneId).cameraMoves?.[lineId]?.chainFrom) throw new Error(linkedWords(sceneId, lineId));
    const pose = v.door.pose();
    const { set, locId } = roomSet(sceneId);
    const cov = covOf(sceneId);
    const line = cov.lines.find((l) => l.id === lineId);
    const s = line?.setupId ? cov.setups.find((x) => x.id === line.setupId) : undefined;
    if (!s) throw new Error('This shot has no camera on the floor plan yet — place it in Blocking first.');
    const from = cameraMoveOf(cov, lineId)?.start ?? { x: s.x, y: s.y, aim: s.aim };
    const { at, aim } = planCameraOfSetView({ x: pose.position[0], z: pose.position[2], yawDeg: pose.yawDeg }, Math.hypot(from.aim.x - from.x, from.aim.y - from.y), cov.floorPlan, set, locId);
    const k = addCameraKeyAt(sceneId, lineId, atS, { pose: { x: at.x, y: at.y, aim }, lensMm: pose.lensMm, heightM: heightOf(pose.position[1]) });
    const still = !cameraMoveOf(covOf(sceneId), lineId);
    return {
        sceneId, lineId, keyId: k.id, atS: k.atS,
        words: `${name}'s camera now passes through where you stand at ${k.atS.toFixed(1)} s (${pose.lensMm}mm)${still ? ' — it has no end set, so it comes back to its start; Set end (2) to end elsewhere' : ''}. Ctrl+Z takes it back.`,
    };
}

/** previs-2c-steps: "Walk to…" in the room at a scrubbed second — the floor click (world x, z) → a walk step at `atS`
 *  (step-actions addPersonStep). At 0 s it is today's walk end (moveFigureInRoom). Returns the step id (0 s = step 1). */
export function walkStepInRoom(sceneId: string, lineId: string, personId: string, atS: number, world: { x: number; z: number }): string {
    if (atS < STEP_SNAP_S / 2) { moveFigureInRoom(sceneId, lineId, personId, world, { end: true }); return personStepsOf(covOf(sceneId), lineId, personId, shotStartOf(sceneId, lineId).actors.find((a) => a.id === personId)?.end)[0].id; }
    const { set, locId } = roomSet(sceneId);
    return addPersonStep(sceneId, lineId, personId, atS, { walkTo: planPointFromWorld(world, covOf(sceneId).floorPlan, set, locId) }).id;
}

/** previs-2c-steps: "Face…" in the room at a scrubbed second (set yaw) → a facing step at `atS`; at 0 s today's turn. */
export function faceStepInRoom(sceneId: string, lineId: string, personId: string, atS: number, yawDeg: number): void {
    if (atS < STEP_SNAP_S / 2) { turnFigureInRoom(sceneId, lineId, personId, yawDeg); return; }
    if (!Number.isFinite(yawDeg)) throw new Error('Turning a character needs a direction in degrees.');
    addPersonStep(sceneId, lineId, personId, atS, { face: planFacingOfYaw(yawDeg) });
}
