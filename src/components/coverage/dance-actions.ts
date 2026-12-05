/* ═══════════════════════════════════════════════════════════════
   Coverage C16 — THE actions of the Blocking split (two doors, one function).
   The diagram beside the shot list, the camera's right-click menu, the Floor plan tab's lights and
   pieces AND the AD tools (lib/assistant-director/ad-coverage-tools.ts) call these SAME functions.
   Pure math lives in lib/coverage/dance.ts. Every change = ONE Ctrl+Z step (coverage-undo);
   each reads the saved coverage back and throws in plain words when it did not stick.

     shotStartOf          (read) everything where it is when a shot starts + where it goes
     setShotCameraMove    a shot's camera move: START → END + path shape
     clearShotCameraMove  the camera holds still again
     chainShotCameraMove  the next shot starts where this one's move ends
     moveCameraBetween    "push in from the front row to the podium" (places in words)
     setShotActorMove     a character's own move during a shot (start = where they are)
     placeLight/removeLight, placePiece/removePiece   the room (Floor plan tab)
     placeOpening         Job 17a: move / resize a door, window or arch (by id)
     placeFloorPlanThings Job 17a: a multi-select move = ONE undo step
     modelGetsOf          (read) the plain frame words the compiler will send for a shot
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import type { Project } from '@/lib/schema';
import {
    shotStartState, shotFrameWords, placeOnPlan, poseToward, isPathShape, PATH_SHAPES,
    lensMm, sizeFillOf, type ActorSpot, type CameraMove, type PathShape, type ShotStartState, type DanceActor, type RoomLight, type RoomPiece, type RoomOpening,
    type SceneCoverage, type MoveTerm, type FloorPlan, lightThroughWindow, lightFromLibrary, lightPreset, type LibraryLightOpts,
    setMoveTermOp, moveForTerm, linkNextOp, linkedNextOf, unlinkNextOp, unchainOp, linkedTakes,
    cameraMoveOf, alignTerm, flipMove, moveDirection, moveWords, moveTermInfo, type MoveDirection,
    setPieceOp, setOpeningOp, clearCameraMoveOp,
} from '@/lib/coverage';
import { coverageStep } from '@/lib/undo/coverage-undo';
import { appToast } from '@/hooks/use-app-toast';
import { withFocus } from '@/lib/coverage/prompt-bridge';
import { outsideLightWarning } from '@/lib/coverage/light-outside';
import { personMovement, type Movement } from '@/lib/set3d/movements';
import { ROOM_SHELF } from '@/lib/coverage/room-library';
import { freeFloor, headNoun, roomThing } from '@/lib/coverage/script-staging';
import { pieceRect } from '@/lib/coverage/piece-rect';
import { insideRoom, roomBounds } from '@/lib/coverage/blocking';
import { currentShotNames, followSize, openSceneCoverage, readSceneCoverage, sceneScriptOf, scriptSpotsOf } from './coverage-actions';
import { hasSavedSteps, personStepsInShot, saveStepsInside, walkEndOfSteps } from './step-actions';

function project() {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    return p;
}

function covOf(sceneId: string): SceneCoverage {
    const c = readSceneCoverage(sceneId);
    if (!c) throw new Error('This scene has no lined script yet.');
    return c;
}

/** The scene's script line ids in order (time order of the scene). */
export function scriptLineIdsOf(sceneId: string): string[] {
    return sceneScriptOf(sceneId).lines.map((l) => l.id);
}

function labelOf(cov: SceneCoverage, lineId: string): string {
    const l = cov.lines.find((x) => x.id === lineId);
    return cov.setups.find((s) => s.id === l?.setupId)?.label ?? 'that shot';
}

/** A shot on the lined script by its line id or its setup label ("4C"). Throws in plain words. */
export function lineIdOfShot(sceneId: string, ref: string): string {
    const cov = openSceneCoverage(sceneId);
    const want = String(ref ?? '').trim();
    if (!want) throw new Error('Say which shot (its name in the shot list, like "1C").');
    if (cov.lines.some((l) => l.id === want)) return want;
    // STEP 1: a line IS a shot — find it by its shot's shot-list name (or its shot id), never a setup label
    const names = currentShotNames();
    const lines = cov.lines.filter((l) => !!l.shotId && (l.shotId === want || names.get(l.shotId)?.toUpperCase() === want.toUpperCase()));
    if (lines.length === 1) return lines[0].id;
    if (lines.length > 1) throw new Error(`Shot ${want} has ${lines.length} lines — name one by its line id.`);
    throw new Error(`There is no shot "${want}" on this scene's lined script.`);
}

/** Group names for places ("the front row" = a background group by its Bible name). */
function groupNames(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const e of project().bibleEntities ?? []) out[e.id] = e.name;
    return out;
}

/** (read) Everything where it is when the shot starts, and where it goes during it. */
export function shotStartOf(sceneId: string, lineId: string): ShotStartState {
    return shotStartState(covOf(sceneId), lineId, scriptLineIdsOf(sceneId));
}

/** shot-agrees-words: one person of a shot — in the room, or the one who is not in it (yet): giving them a spot or a walk
 *  is how they come in. Every per-shot person door finds them here. */
export function personOfShot(sceneId: string, lineId: string, actorId: string): DanceActor | undefined {
    const st = shotStartOf(sceneId, lineId);
    const off = st.offSet.find((x) => x.id === actorId);
    // not in the room: their own spot in this shot is always the SHOT's door (never their scene spot)
    return st.actors.find((x) => x.id === actorId) ?? (off ? { id: off.id, name: off.name, start: off.start, ...(off.end ? { end: off.end } : {}), from: lineId } : undefined);
}

function readBack(sceneId: string, lineId: string, want: CameraMove | null): void {
    const got = covOf(sceneId).cameraMoves?.[lineId];
    if (want === null ? !!got : !got || got.path !== want.path || (want.chainFrom ?? null) !== (got.chainFrom ?? null)) {
        throw new Error(`The camera move of ${labelOf(covOf(sceneId), lineId)} did not save.`);
    }
}

/** A shot's camera move: START → END (no middle point) + path shape. ONE undo step.
 *  STEP 5: the crew word follows the drawing — a "Dolly left" dragged to the right becomes "Dolly right", a push
 *  dragged back becomes a pull out (and the shot list's move word with it: one value, never two). */
export function setShotCameraMove(sceneId: string, lineId: string, move: CameraMove): CameraMove {
    return coverageStep('Move the camera during a shot', () => {
        if (!isPathShape(move?.path)) throw new Error(`Pick a path: ${PATH_SHAPES.map((p) => p.label.toLowerCase()).join(', ')}.`);
        const st = useProjectStore.getState();
        st.setCoverageCameraMove(sceneId, lineId, move);
        readBack(sceneId, lineId, move);
        alignShotTerm(sceneId, lineId);
        followSize(sceneId);
        return covOf(sceneId).cameraMoves![lineId];
    });
}

/** The saved term made true to the drawing (alignTerm), and the shot row's move word kept the same. */
function alignShotTerm(sceneId: string, lineId: string): void {
    const cov = covOf(sceneId);
    const r = cameraMoveOf(cov, lineId);
    const saved = cov.cameraMoves?.[lineId];
    if (!r || !saved?.term) return;
    const term = alignTerm(r);
    if (term && term !== saved.term) {
        useProjectStore.getState().setCoverageCameraMove(sceneId, lineId, { ...saved, term });
        if (covOf(sceneId).cameraMoves?.[lineId]?.term !== term) throw new Error(`The camera move of ${labelOf(cov, lineId)} did not save.`);
    }
    syncShotMovement(sceneId, lineId, term ?? saved.term);
}

/** The shot row's movement word = the term's (push-in ↔ pull-out change it; a dolly stays "dolly"). */
function syncShotMovement(sceneId: string, lineId: string, term: MoveTerm): void {
    const line = covOf(sceneId).lines.find((l) => l.id === lineId);
    if (!line?.shotId) return;
    const row = project().shotRows.find((r) => r.id === line.shotId);
    const want = moveTermInfo(term).movement;
    if (!row || row.movement === want) return;
    useProjectStore.getState().updateShotRow(row.id, { movement: want });
    if (project().shotRows.find((r) => r.id === row.id)?.movement !== want) throw new Error('The shot\'s move did not change.');
}

/** STEP 5 — Flip: the same move the other way (pan left ⇄ right, push in ⇄ pull out, dolly left ⇄ right,
 *  arc clockwise ⇄ counter-clockwise, crane / tilt up ⇄ down). The start stays (continuity). The diagram's Flip
 *  button and the AD (flipCameraMove) call THIS. ONE undo step. Returns the new way and its words. */
export function flipShotCameraMove(sceneId: string, lineId: string): { direction: MoveDirection; words: string } {
    return coverageStep('Flip the camera move', () => {
        const cov = covOf(sceneId);
        const m = cameraMoveOf(cov, lineId);
        if (!m) throw new Error(`${labelOf(cov, lineId)}'s camera holds still — there is no move to flip. Pick a move first (Pan, Push in, Dolly…).`);
        const f = flipMove(m, cov.floorPlan);                      // throws in plain words
        const saved = cov.cameraMoves![lineId];
        const next: CameraMove = saved.chainFrom
            ? { ...f, chainFrom: saved.chainFrom }
            : { ...f, start: m.start };
        useProjectStore.getState().setCoverageCameraMove(sceneId, lineId, next);
        const got = cameraMoveOf(covOf(sceneId), lineId);
        const direction = got ? moveDirection(got) : null;
        if (!got || !direction || direction === moveDirection(m)) throw new Error(`The camera move of ${labelOf(cov, lineId)} did not flip.`);
        if (got.term) syncShotMovement(sceneId, lineId, got.term);
        followSize(sceneId);
        return { direction, words: moveWords(got) };
    });
}

/** The camera holds still again during this shot. ONE undo step. */
export function clearShotCameraMove(sceneId: string, lineId: string): void {
    coverageStep('Remove a camera move', () => {
        // a linked shot keeps its link (a hold where the shot before ends) — read back THAT, not "nothing saved"
        const want = clearCameraMoveOp(covOf(sceneId), lineId).cameraMoves?.[lineId] ?? null;
        useProjectStore.getState().clearCoverageCameraMove(sceneId, lineId);
        readBack(sceneId, lineId, want);
        // H-RT-4 rule: only this shot and the shots linked after it (their start moved with it) follow
        const cov = covOf(sceneId);
        const mine = new Set([lineId, ...Object.entries(cov.cameraMoves ?? {}).filter(([, m]) => m.chainFrom === lineId).map(([id]) => id)]);
        const lines = cov.lines.filter((l) => mine.has(l.id));
        followSize(sceneId, new Set(lines.flatMap((l) => (l.shotId ? [l.shotId] : []))));
    });
}

/** Chain: shot `toLineId` starts where `fromLineId`'s move ends (a longer move = a chain). ONE undo step. */
export function chainShotCameraMove(sceneId: string, fromLineId: string, toLineId: string): CameraMove {
    return coverageStep('Chain a camera move', () => {
        useProjectStore.getState().chainCoverageCameraMove(sceneId, fromLineId, toLineId);
        const got = covOf(sceneId).cameraMoves?.[toLineId];
        if (got?.chainFrom !== fromLineId) throw new Error('The camera moves did not link.');
        // H-RT-19 (2026-11-13, owner): a link writes ONLY the link — the old whole-scene follow re-saved 1D's
        // subjects, size and composition when 1C was chained to 1B.
        return got;
    });
}

/* ─── C16c: crew move words + link shots into one sequence ─── */

/** (read) The crew's move word saved on a shot's camera move, or null. */
export function moveTermOf(sceneId: string, lineId: string): MoveTerm | null {
    return covOf(sceneId).cameraMoves?.[lineId]?.term ?? null;
}

/** A crew move word on one shot's camera: Pan/Tilt turn on the spot, Push in / Dolly / Track / Crane / Arc get a
 *  ghost END the director drags (that drag records where it ends); Static / Handheld / Zoom = no move drawn.
 *  Called by setShotCamera (the camera card's Move pull-down and the AD) — the shot's movement word is saved
 *  there. ONE undo step. */
export function applyMoveTerm(sceneId: string, lineId: string, term: MoveTerm): void {
    coverageStep('Change the camera move', () => {
        const cov = covOf(sceneId);
        const next = setMoveTermOp(cov, lineId, term, (start) => moveForTerm(term, start, cov.floorPlan));
        if (next === cov) return;
        const want = next.cameraMoves?.[lineId];
        const st = useProjectStore.getState();
        if (want) st.setCoverageCameraMove(sceneId, lineId, want);
        else st.clearCoverageCameraMove(sceneId, lineId);
        const got = covOf(sceneId).cameraMoves?.[lineId];
        if (want ? got?.term !== want.term : !!got) throw new Error(`The camera move of ${labelOf(covOf(sceneId), lineId)} did not save.`);
        // H-RT-4: a camera-card write follows THIS shot only (never re-saves a sibling's size)
        const line = covOf(sceneId).lines.find((l) => l.id === lineId);
        followSize(sceneId, line ? new Set(line.shotId ? [line.shotId] : []) : undefined);
    });
}

/** "Link to next shot": this shot's END becomes the next shot's START — one continuous take. ONE undo step.
 *  Returns the next shot's line id. */
export function linkShotToNext(sceneId: string, lineId: string): string {
    return coverageStep('Link to the next shot', () => {
        const cov = covOf(sceneId);
        const { next } = linkNextOp(cov, lineId, scriptLineIdsOf(sceneId));   // throws in plain words
        const was = linkedNextOf(cov, lineId);
        if (was && was !== next) unlinkShotFromNext(sceneId, lineId);
        useProjectStore.getState().chainCoverageCameraMove(sceneId, lineId, next);
        if (linkedNextOf(covOf(sceneId), lineId) !== next) throw new Error('The shots did not link.');
        return next;   // H-RT-19: a link writes only the link (no followSize)
    });
}

/** Unlink: the next shot gets its own camera back as it was before the link (unchainShotCameraMove). ONE undo step.
 *  Returns the freed shot's line id. */
export function unlinkShotFromNext(sceneId: string, lineId: string): { next: string; restored: boolean } {
    return coverageStep('Unlink the next shot', () => {
        const cov = covOf(sceneId);
        unlinkNextOp(cov, lineId);                                             // throws in plain words
        const next = linkedNextOf(cov, lineId)!;
        const r = unchainShotCameraMove(sceneId, next);
        if (linkedNextOf(covOf(sceneId), lineId) === next) throw new Error('The shots did not unlink.');
        return { next, restored: r.restored };
    });
}

/** H-RT-23/24 (owner 2026-11-13): take THIS shot's camera link off. Writes ONLY that shot's camera move: back to what
 *  it was before the link (its own move, or none = its setup spot). No followSize — who a camera is on, sizes and
 *  compositions never move on an unlink. The camera card's "Starts: —" and the AD's unlink both land here. ONE undo step. */
export function unchainShotCameraMove(sceneId: string, lineId: string): { restored: boolean } {
    return coverageStep('Unlink a camera move', () => {
        const { cov: want, restored } = unchainOp(covOf(sceneId), lineId);  // throws in plain words
        useProjectStore.getState().unchainCoverageCameraMove(sceneId, lineId);
        const got = covOf(sceneId).cameraMoves?.[lineId];
        if (got?.chainFrom) throw new Error(`${labelOf(covOf(sceneId), lineId)} is still linked.`);
        if (JSON.stringify(got ?? null) !== JSON.stringify(want.cameraMoves?.[lineId] ?? null)) {
            throw new Error(`${labelOf(covOf(sceneId), lineId)}'s camera did not go back to where it was before the link.`);
        }
        return { restored };
    });
}

/** (read) The scene's linked takes (two or more shots each, time order) — one continuous take each. */
export function linkedTakesOf(sceneId: string): string[][] {
    return linkedTakes(covOf(sceneId), scriptLineIdsOf(sceneId));
}

/** "Push in from the front row to the podium": places in words → START → END, both looking at where it goes.
 *  The end stops short of a person or piece (`stopShortM`, default 1.5 m) so the camera isn't standing on them. */
export function moveCameraBetween(sceneId: string, lineId: string, fromWords: string, toWords: string, path: PathShape = 'straight', stopShortM = 1.5): { move: CameraMove; from: string; to: string } {
    return coverageStep('Move the camera during a shot', () => {
        const cov = covOf(sceneId);
        const names = groupNames();
        // C16b: "from where it is now" = this shot's camera where it stands when the shot starts
        const cam = shotStartState(cov, lineId, scriptLineIdsOf(sceneId)).cameras.find((c) => c.selected);
        const here = cam ? { point: { x: cam.start.x, y: cam.start.y }, name: 'where it is now' } : undefined;
        const from = placeOnPlan(cov, String(fromWords ?? '').trim() || 'where it is now', names, here);
        const to = placeOnPlan(cov, toWords, names);
        const start = poseToward(from.point, to.point);
        const end = poseToward(from.point, to.point, stopShortM);
        const move = setShotCameraMove(sceneId, lineId, { start, end, path });
        return { move, from: from.name, to: to.name };
    });
}

/** A character's own move during a shot (their start = where they are when it starts). null = they stay. */
export function setShotActorMove(sceneId: string, lineId: string, actorId: string, to: ActorSpot | null): void {
    coverageStep('Move a character during a shot', () => {
        if (hasSavedSteps(sceneId, lineId, actorId)) { walkEndOfSteps(sceneId, lineId, actorId, to); followSize(sceneId); return; } // previs-2c
        const mine = !!project().coverage?.[sceneId]?.actorMoves?.[lineId]?.[actorId];
        if (to || mine || !covOf(sceneId).actorMoves?.[lineId]?.[actorId]) useProjectStore.getState().setCoverageActorMove(sceneId, lineId, actorId, to);
        // "stays put" over the SCRIPT's walk (read live, not saved): the director's own steps say so, standing
        if (!to && covOf(sceneId).actorMoves?.[lineId]?.[actorId]) {
            saveStepsInside(sceneId, lineId, actorId, personStepsInShot(sceneId, lineId, actorId).steps.map(({ walkTo: _w, walkShape: _s, ...s }) => ({ ...s, movementId: personMovement(null, false).id })));
        }
        const got = covOf(sceneId).actorMoves?.[lineId]?.[actorId];
        if (to === null ? !!got : !got || (got.path ?? 'straight') !== (to.path ?? 'straight')) throw new Error('The character\'s move did not save.');
        followSize(sceneId);
    });
}

/** previs-1-movements: what a person DOES in a shot (their Action) — the saved one or the automatic default
 *  (walks in this shot → Walk, else Stand). */
export function shotPersonAction(sceneId: string, lineId: string, personId: string): Movement {
    const cov = covOf(sceneId);
    return personMovement(cov.actorActions?.[lineId]?.[personId], !!cov.actorMoves?.[lineId]?.[personId]);
}

/** previs-1-movements: a person's ONE Action in a shot (a movement id; null = back to automatic). ONE undo step.
 *  The Blocking person card, the 3D room's person card AND the AD's setPersonAction all call this. Reads it back. */
export function setShotPersonAction(sceneId: string, lineId: string, personId: string, movementId: string | null): Movement {
    return coverageStep('Change what a character does in a shot', () => {
        if (hasSavedSteps(sceneId, lineId, personId)) { // previs-2c: the Action = step 1 of their list
            const first = personStepsInShot(sceneId, lineId, personId).steps[0];
            saveStepsInside(sceneId, lineId, personId, personStepsInShot(sceneId, lineId, personId).steps.map((s) => (s.id === first.id ? { ...s, movementId: movementId ?? personMovement(null, !!s.walkTo).id } : s)));
            return shotPersonAction(sceneId, lineId, personId);
        }
        useProjectStore.getState().setCoverageActorAction(sceneId, lineId, personId, movementId);
        if ((covOf(sceneId).actorActions?.[lineId]?.[personId] ?? null) !== movementId) throw new Error('The character\'s action did not save.');
        return shotPersonAction(sceneId, lineId, personId);
    });
}

/** Place (or change) a light in the room. ONE undo step. */
export function placeLight(sceneId: string, light: RoomLight): RoomLight {
    const got = coverageStep('Place a light', () => {
        useProjectStore.getState().setCoverageLight(sceneId, light);
        const got = covOf(sceneId).floorPlan.lights?.find((l) => l.id === light.id);
        if (!got) throw new Error(`The ${light.name} did not save.`);
        return got;
    });
    // Blocking v2 (b): a sun / moon outside a side with no window does not light the room — say so on the Bell
    // (both doors: the drag and the AD come through here)
    const warn = outsideLightWarning(covOf(sceneId).floorPlan as FloorPlan, got);
    if (warn) appToast.warning(warn, 'Coverage');
    return got;
}

export function removeLight(sceneId: string, lightId: string): void {
    coverageStep('Remove a light', () => {
        useProjectStore.getState().removeCoverageLight(sceneId, lightId);
        if (covOf(sceneId).floorPlan.lights?.some((l) => l.id === lightId)) throw new Error('The light is still there.');
    });
}

/** cov-lights: sun / moonlight through a window (or `windowId` null = no window). The Lights row's window picker
 *  and the AD (placeFloorPlanThing throughWindow) both call this — lightThroughWindow, then placeLight. */
export function placeLightThroughWindow(sceneId: string, light: RoomLight, windowId: string | null): RoomLight {
    return placeLight(sceneId, lightThroughWindow(covOf(sceneId).floorPlan as FloorPlan, light, windowId));
}

/** cov-light-library: add a ready-made light (light-library.ts) — Blocking → Lights → "+ Light" picks a preset, and
 *  the AD ("add a table lamp by the piano") calls THIS. A free id `light-<preset>` (then -2, -3 …). ONE undo step.
 *  Loud when it can't go in this room (a natural light indoors with no window). */
export function addLibraryLight(sceneId: string, presetId: string, opts: Omit<LibraryLightOpts, 'id'> = {}): RoomLight {
    const cov = covOf(sceneId);
    const p = lightPreset(presetId);
    const taken = new Set((cov.floorPlan.lights ?? []).map((l) => l.id));
    let id = `light-${p.id}`;
    for (let n = 2; taken.has(id); n++) id = `light-${p.id}-${n}`;
    const light = lightFromLibrary(cov, p.id, { ...opts, id });
    return coverageStep(`Add a ${p.name}`, () => placeLight(sceneId, light));
}

/** Place (or move) a piece of the room (podium, piano). ONE undo step. */
export function placePiece(sceneId: string, piece: RoomPiece): RoomPiece {
    return coverageStep('Place a piece', () => {
        useProjectStore.getState().setCoveragePiece(sceneId, piece);
        const got = covOf(sceneId).floorPlan.pieces?.find((p) => p.id === piece.id);
        if (!got) throw new Error(`The ${piece.name} did not save.`);
        return got;
    });
}

export interface MissingPiece { noun: string; who: string[]; offer: string }

/** Step 5: the things the script puts someone at that this room does not have, each with its plain offer. */
export function missingPieces(sceneId: string): MissingPiece[] {
    const out = new Map<string, MissingPiece>();
    for (const s of scriptSpotsOf(sceneId)) {
        if (!s.missing || !s.relation) continue;
        const noun = s.missing.toLowerCase();
        const one = out.get(noun) ?? { noun, who: [], offer: `Add ${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun} to the room` };
        one.who.push(s.name);
        out.set(noun, one);
    }
    return [...out.values()];
}

/** "Add a bed to the room" — the Floor plan's button AND the AD (placeFloorPlanThing): a shelf-sized piece on free floor,
 *  through placePiece. Only a thing the script names that the room lacks. Nobody is moved. */
export function addMissingPiece(sceneId: string, noun: string): RoomPiece {
    const want = noun.trim().toLowerCase().replace(/^(?:the|an?) /, '');
    const plan = covOf(sceneId).floorPlan as FloorPlan;
    if (roomThing(plan, want)) throw new Error(`The room already has a ${want}.`);
    if (!missingPieces(sceneId).some((m) => m.noun === want)) throw new Error(`The script puts nobody at a ${want} in this scene.`);
    const shelf = Object.values(ROOM_SHELF.pieces);
    const size = shelf.find((x) => x.label.toLowerCase() === want) ?? shelf.find((x) => headNoun(x.label) === headNoun(want)) ?? { w: 1, d: 1 };
    const r = roomBounds(plan);
    const fits = (p: { x: number; y: number }) => p.x - size.w / 2 >= r.minX && p.x + size.w / 2 <= r.maxX && p.y - size.d / 2 >= r.minY && p.y + size.d / 2 <= r.maxY
        && insideRoom(plan, p)
        && (plan.pieces ?? []).every((x) => { const b = pieceRect(x); return p.x + size.w / 2 <= b.x || p.x - size.w / 2 >= b.x + b.w || p.y + size.d / 2 <= b.y || p.y - size.d / 2 >= b.y + b.d; });
    const people = Object.values(covOf(sceneId).actorPositions);
    // ponytail: it may stand in front of a door; the director drags it
    const at = freeFloor(plan, { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 }, people, fits);
    if (!at) throw new Error(`There is no free floor for a ${want} in this room — make the room bigger or move something first.`);
    return placePiece(sceneId, { id: `piece-${crypto.randomUUID().slice(0, 8)}`, name: want, x: at.x, y: at.y, w: size.w, d: size.d });
}

/** Job 17a: move / resize ONE door, window or arch (found by id) — the Floor plan drag AND the AD's moveDoorOrWindow.
 *  ONE undo step; read back; throws in plain words when the id is not in the room or it falls outside its wall. */
export function placeOpening(sceneId: string, opening: RoomOpening): RoomOpening {
    return coverageStep(`Move the ${opening.name}`, () => {
        useProjectStore.getState().setCoverageOpening(sceneId, opening);
        const got = covOf(sceneId).floorPlan.openings?.find((o) => o.id === opening.id);
        if (!got || got.side !== opening.side || Math.abs(got.at - opening.at) > 0.001 || Math.abs(got.w - opening.w) > 0.001) {
            throw new Error(`The ${opening.name} did not move.`);
        }
        return got;
    });
}

/** Job 17a: several pieces (and/or openings) moved together — a Shift/Ctrl multi-select drag on the Floor plan.
 *  ONE Ctrl+Z step for all of them; each is read back. */
export function placeFloorPlanThings(sceneId: string, things: { pieces?: readonly RoomPiece[]; openings?: readonly RoomOpening[] }): void {
    const pieces = things.pieces ?? [], openings = things.openings ?? [];
    if (pieces.length + openings.length === 0) throw new Error('Pick something on the floor plan to move first.');
    // all or nothing: try every change on a copy first, so one that does not fit leaves the room as it was
    let trial = covOf(sceneId);
    for (const pc of pieces) trial = setPieceOp(trial, pc);
    for (const o of openings) trial = setOpeningOp(trial, o);
    coverageStep(pieces.length + openings.length === 1 ? 'Move a piece' : `Move ${pieces.length + openings.length} things`, () => {
        for (const pc of pieces) placePiece(sceneId, pc);
        for (const o of openings) placeOpening(sceneId, o);
    });
}

export function removePiece(sceneId: string, pieceId: string): void {
    coverageStep('Remove a piece', () => {
        useProjectStore.getState().removeCoveragePiece(sceneId, pieceId);
        if (covOf(sceneId).floorPlan.pieces?.some((p) => p.id === pieceId)) throw new Error('The piece is still there.');
    });
}

/** (read) "Model gets:" — the plain frame words the compiler will send for this shot. */
export function modelGetsOf(sceneId: string, lineId: string): string {
    return modelGetsFor(project(), covOf(sceneId), lineId, scriptLineIdsOf(sceneId));
}

/** The same words from values in hand (the page renders from props, never from the store). */
export function modelGetsFor(p: Pick<Project, 'shotRows' | 'bibleEntities'>, cov: SceneCoverage, lineId: string, scriptLineIds: readonly string[]): string {
    const line = cov.lines.find((l) => l.id === lineId);
    if (!line) throw new Error('That shot is not on this scene\'s lined script.');
    const setup = withFocus(cov, scriptLineIds, p.bibleEntities ?? []).setups.find((s) => s.id === line.setupId);
    const shot = line.shotId ? p.shotRows.find((r) => r.id === line.shotId) : undefined;
    // C16c / STEP 4: everyone the shot is ON goes into the words ("on the conductor and the orchestra")
    const names = (setup?.subjectIds ?? [])
        .map((id) => (p.bibleEntities ?? []).find((e) => e.id === id)?.name ?? cov.actorPositions[id]?.name ?? null)
        .filter((n): n is string => !!n);
    const subject = names.length ? names.map((n) => n.trim().replace(/^the\s+/i, '')).join(' and the ') : null;
    const lens = shot?.focalLength && shot.focalLength !== 'none' ? lensMm(shot.focalLength) : null;
    const fill = sizeFillOf(shot ?? {}, p.bibleEntities ?? [], setup?.subjectIds ?? []);
    return shotFrameWords(cov, lineId, scriptLineIds, {
        // STEP 1: the shot row's size only — no size on the shot = no size in the words (never a made-up 'MS')
        framing: shot?.shotFraming,
        angle: shot?.cameraAngle ?? null,
        lensMm: lens,
        movement: shot?.movement ?? null,
        subject: subject ? subject.toLowerCase() : null,
        name: fill.name ?? (names.length ? names.join(' and ') : null),
        object: fill.object ?? null,
        groupNames: Object.fromEntries((p.bibleEntities ?? []).map((e) => [e.id, e.name])),
    });
}
