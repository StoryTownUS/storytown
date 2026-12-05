/* ═══════════════════════════════════════════════════════════════
   Coverage C16 — the dance, shot by shot (pure).
   "We keep the continuity, not the model. The model just paints." (owner, 2026-10-27)

   A scene = shots in time. The room holds a stretch of the scene; actors, cameras and lights
   live in it and change over TIME:
     · a CAMERA MOVE belongs to one shot (coverage line id): START → END only (no middle point)
       + a path shape (straight, curve, circle around, zigzag, turn in place). A longer move is a
       CHAIN: the next shot's start IS this shot's end (`chainFrom`, resolved here — never copied).
     · an ACTOR MOVE belongs to one shot too, separate from the camera: only the END is saved.
       Where they start = where they are when the shot starts (every finished earlier move).
     · lights are part of the room (FloorPlan.lights).
   `shotStartState` = everything where it is when THAT shot starts + where it goes during it.
   Words for the model come from here (frame words only, internal/model-dictionary.md — never
   a compass word, never a number of metres).
   Time order = the script: a line's span on the script; an earlier move is FINISHED when its
   line ends on an earlier script line than this one starts. "Beat" is never a UI word.
   PURE: no React, no store, no randomness. Ops return a NEW SceneCoverage and throw plain words.
   ═══════════════════════════════════════════════════════════════ */

import type { Framing } from '@/lib/schema';
import type { Actor, CameraSetup, FloorPlan, Point, RoomLight, RoomOpening, RoomPiece } from './types';
import type { CoverageLine, SceneCoverage, StagedAt } from './model';
import { bearing, wrapDeg, horizontalFov, lensMm, frameThird, THIRD_WORDS } from './geometry';
import { hasSpot, insideRoom, roomBounds } from './blocking';
import { distToPiece, insidePiece } from './piece-rect';
import { comesThroughWindow, isLightKind, isWindow, lightSourceOf, openingCompass } from './room-apply';
import { bankShape, inBankBeam, presetOfLight, spreadOfLight, type LightPreset } from './light-library';
import { lightSpotProblem, openingMid, ringPointOnSide, standsOutside, windowsLitBy } from './light-outside';
import { LIGHT_KINDS } from './types';
import { headNoun, namesIn, roomThing } from './script-staging';
import { placeWordsOf, POSTURE } from '@/lib/technical-script/staging';
import { movementOf } from '@/lib/set3d/movements';
import { sizeInfo, fillSizeWords } from './lining';
import { isMoveTerm, type MoveTerm } from './move-terms';
import { moveDirection, isWalkShape, curveControl, type Vertical, type WalkShape } from './move-direction';
import { compassOfDeg, northDegOf } from './compass';
import { lensKind } from './lens';

export type PathShape = 'straight' | 'curve' | 'circle' | 'zigzag' | 'turn';
export const PATH_SHAPES: readonly { id: PathShape; label: string }[] = [
    { id: 'straight', label: 'Straight' },
    { id: 'curve', label: 'Curve' },
    { id: 'circle', label: 'Circle around' },
    { id: 'zigzag', label: 'Zigzag' },
    { id: 'turn', label: 'Turn in place' },
];
export const isPathShape = (v: unknown): v is PathShape => PATH_SHAPES.some((p) => p.id === v);

/** Where a camera stands and what it looks at. */
export interface CameraPose { x: number; y: number; aim: Point }
/** Where an actor stands and which way they face. On a walk's END only: `path` = the walk's shape (cov-walks;
 *  absent = straight — old saves load unchanged), `byHand` = the director made this walk (setActorMoveByHandOp). */
export interface ActorSpot { x: number; y: number; facingDeg: number; path?: WalkShape; byHand?: true }

/** shot-agrees-words: one person's mark in one shot. `off` true = not in the room when it starts; false = in the room
 *  (+ `openingId` = they come in through that door / window as it starts). `by` 'hand' always wins over 'script'. */
export interface OffSetMark { off: boolean; by: 'script' | 'hand'; openingId?: string }

/** One shot's camera move. `start` is absent when chained (the start IS the chained shot's end). */
export interface CameraMove {
    start?: CameraPose;
    end: CameraPose;
    path: PathShape;
    /** Line id of the shot this move continues from. */
    chainFrom?: string;
    /** C16c: the crew's word for the move ("dolly-left") — the shot's movement word can't say which way. */
    term?: MoveTerm;
    /** STEP 5: a tilt's way (the plan can't show up/down). Absent = up. */
    vertical?: Vertical;
    /** H-RT-24 (2026-11-13): on a LINKED move only — this shot's own camera as it was before the link, so removing the
     *  link puts it back. null = it had no move (the camera stood at its setup spot). Absent = linked before this
     *  was kept (an old save): unlinking keeps the start where it is and says so. */
    beforeLink?: OwnMove | null;
}
/** A shot's own (unlinked) camera move, as kept in `beforeLink`. */
export type OwnMove = Omit<CameraMove, 'chainFrom' | 'beforeLink'>;

/** The words that ride on a move (term + tilt way), carried through every op. */
const extrasOf = (m: { term?: MoveTerm; vertical?: Vertical }) => ({ ...(m.term ? { term: m.term } : {}), ...(m.vertical ? { vertical: m.vertical } : {}) });

const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
const poseOk = (p: CameraPose | undefined) => !!p && finite(p.x) && finite(p.y) && finite(p.aim?.x) && finite(p.aim?.y);
const poseOf = (s: Pick<CameraSetup, 'x' | 'y' | 'aim'>): CameraPose => ({ x: s.x, y: s.y, aim: { x: s.aim.x, y: s.aim.y } });
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const roundPose = (p: CameraPose): CameraPose => ({ x: r3(p.x), y: r3(p.y), aim: { x: r3(p.aim.x), y: r3(p.aim.y) } });

function lineOf(cov: SceneCoverage, lineId: string): CoverageLine {
    const l = cov.lines.find((x) => x.id === lineId);
    if (!l) throw new Error('That shot is not on this scene\'s lined script.');
    return l;
}
function setupOfLine(cov: SceneCoverage, line: CoverageLine): CameraSetup {
    const s = cov.setups.find((x) => x.id === line.setupId);
    if (!s) throw new Error('That shot has no camera setup.');
    return s;
}

/* ─── time order (the script) ─── */

/** Script line id → its index (the FIRST one, like indexOf). Build it once per call, never inside a sort. */
export type ScriptLineIndex = ReadonlyMap<string, number>;
export function scriptLineIndex(scriptLineIds: readonly string[] | ScriptLineIndex): ScriptLineIndex {
    if (!Array.isArray(scriptLineIds)) return scriptLineIds as ScriptLineIndex;
    const m = new Map<string, number>();
    scriptLineIds.forEach((id, i) => { if (!m.has(id)) m.set(id, i); });
    return m;
}
/** An id's place in an ordered id list (Map lookup; -1 = not in it), for sorting by a time order. */
function positions(order: readonly string[]): (id: string) => number {
    const m = scriptLineIndex(order);
    return (id) => m.get(id) ?? -1;
}

/** A line's place in time: [first, last] script line index; null = not on the script.
 *  In a loop pass a scriptLineIndex() (speed card: indexOf inside sorts cost 270–400 ms live). */
export function timeSpan(line: Pick<CoverageLine, 'start' | 'end'>, scriptLineIds: readonly string[] | ScriptLineIndex): [number, number] | null {
    const idx = scriptLineIndex(scriptLineIds);
    const a = idx.get(line.start.lineId) ?? -1, b = idx.get(line.end.lineId) ?? -1;
    if (a < 0 || b < 0) return null;
    return [Math.min(a, b), Math.max(a, b)];
}

/** A shot's place in time AS READ: on the scene clock (`ticks`, laid on by arrivals.withScript), else on the script lines. */
function spanIn(cov: SceneCoverage, line: CoverageLine, idx: ScriptLineIndex): [number, number] | null {
    return cov.ticks ? cov.ticks[line.id] ?? null : timeSpan(line, idx);
}

/** Shots in time order: by where they start on the script, then sentence, then where they end, then id.
 *  Shots not on the script come last (by id). Each line's span is worked out once, before the sort. */
export function timeOrder(cov: SceneCoverage, scriptLineIds: readonly string[] | ScriptLineIndex): string[] {
    const idx = scriptLineIndex(scriptLineIds);
    const keys = new Map(cov.lines.map((l) => [l, spanIn(cov, l, idx)] as const));
    return [...cov.lines].sort((a, b) => {
        const ka = keys.get(a)!, kb = keys.get(b)!;
        if (!ka || !kb) return ka ? -1 : kb ? 1 : a.id < b.id ? -1 : 1;
        return ka[0] - kb[0] || a.start.sentenceIndex - b.start.sentenceIndex || ka[1] - kb[1] || (a.id < b.id ? -1 : 1);
    }).map((l) => l.id);
}

/* ─── camera moves ─── */

/** A shot's camera move with its start resolved (a chain follows `chainFrom`). null = the camera holds still. */
export function cameraMoveOf(cov: SceneCoverage, lineId: string): { start: CameraPose; end: CameraPose; path: PathShape; chainFrom?: string; term?: MoveTerm; vertical?: Vertical } | null {
    const seen = new Set<string>();
    // start of a move: its own start, or (chained) the end of the move it continues; a turn ends where it stands
    const startOf = (id: string): CameraPose => {
        if (seen.has(id)) throw new Error('These camera moves chain back into themselves.');
        seen.add(id);
        const m = cov.cameraMoves![id];
        const prev = m.chainFrom ? cov.cameraMoves?.[m.chainFrom] : undefined;
        if (m.chainFrom && prev) return endOf(m.chainFrom);
        return m.start ?? poseOf(setupOfLine(cov, lineOf(cov, id)));
    };
    const endOf = (id: string): CameraPose => {
        const m = cov.cameraMoves![id];
        if (m.path !== 'turn') return m.end;
        const s = startOf(id);
        return { x: s.x, y: s.y, aim: m.end.aim };
    };
    const m = cov.cameraMoves?.[lineId];
    if (!m) return null;
    lineOf(cov, lineId);
    const start = startOf(lineId);
    const end = m.path === 'turn' ? { x: start.x, y: start.y, aim: m.end.aim } : m.end;
    return { start, end, path: m.path, ...(m.chainFrom ? { chainFrom: m.chainFrom } : {}), ...extrasOf(m) };
}

/** Set a shot's camera move (START → END + path). `chainFrom` = start where that shot's move ends. */
export function setCameraMoveOp(cov: SceneCoverage, lineId: string, move: CameraMove): SceneCoverage {
    const line = lineOf(cov, lineId);
    setupOfLine(cov, line);
    if (!isPathShape(move.path)) throw new Error(`"${String(move.path)}" is not a path shape (straight, curve, circle around, zigzag, turn in place).`);
    if (!poseOk(move.end)) throw new Error('A camera move needs an end spot and aim.');
    if (move.term !== undefined && !isMoveTerm(move.term)) throw new Error(`"${String(move.term)}" is not a camera move (Static, Pan, Tilt, Push in, Pull out, Dolly left/right, Track, Crane up/down, Arc, Handheld, Zoom).`);
    if (move.chainFrom !== undefined) {
        if (move.chainFrom === lineId) throw new Error('A shot can\'t continue from itself.');
        lineOf(cov, move.chainFrom);
        if (!cov.cameraMoves?.[move.chainFrom]) throw new Error('The shot it continues from has no camera move yet.');
    } else if (move.start !== undefined && !poseOk(move.start)) {
        throw new Error('A camera move needs a start spot and aim.');
    }
    const plan = cov.floorPlan;
    if (plan.walls.length) {
        if (!insideRoom(plan, move.end)) throw new Error('The camera can\'t end outside the room.');
        if (move.start && !move.chainFrom && !insideRoom(plan, move.start)) throw new Error('The camera can\'t start outside the room.');
    }
    if (move.vertical !== undefined && move.vertical !== 'up' && move.vertical !== 'down') throw new Error('A tilt goes up or down.');
    const term = extrasOf(move);
    // H-RT-24: a linked move keeps the shot's pre-link camera through every edit of the same link (drag, flip, term).
    const had = cov.cameraMoves?.[lineId];
    const kept = move.beforeLink !== undefined ? move.beforeLink : had?.chainFrom === move.chainFrom ? had?.beforeLink : undefined;
    const saved: CameraMove = move.chainFrom
        ? { end: roundPose(move.end), path: move.path, chainFrom: move.chainFrom, ...term, ...(kept !== undefined ? { beforeLink: kept } : {}) }
        : { ...(move.start ? { start: roundPose(move.start) } : {}), end: roundPose(move.end), path: move.path, ...term };
    const next = { ...cov, cameraMoves: { ...(cov.cameraMoves ?? {}), [lineId]: saved } };
    for (let id: string | undefined = lineId, n = 0; id; id = next.cameraMoves[id]?.chainFrom, n++) {
        if (n > next.lines.length) throw new Error('These camera moves would chain back into themselves.');
    }
    cameraMoveOf(next, lineId);
    return next;
}

/** Remove a shot's camera move. A shot that continued from it keeps its start where it was (continuity). */
/** `keepLinks` false = the SHOT itself is going (dropShotMoves): a shot chained from it gets its own start instead. */
export function clearCameraMoveOp(cov: SceneCoverage, lineId: string, keepLinks = true): SceneCoverage {
    lineOf(cov, lineId);
    if (!cov.cameraMoves?.[lineId]) throw new Error('That shot has no camera move.');
    const resolved = cameraMoveOf(cov, lineId)!;
    // H-RUN-29: a LINKED shot (it continues from the shot before) stays linked and holds where that shot ends —
    // the link is the director's, "keep the camera still" only takes away this shot's own move. (Same hold as
    // chainCameraMoveOp gives a still shot.) Shots that continue from this one keep following it unchanged.
    const own = cov.cameraMoves[lineId];
    if (own.chainFrom && cov.cameraMoves[own.chainFrom]) {
        return { ...cov, cameraMoves: { ...cov.cameraMoves, [lineId]: { end: resolved.start, path: 'straight', chainFrom: own.chainFrom } } };
    }
    // H-RUN-29 / owner 2026-11-13: removing a move KEEPS every camera link. A shot that continues from this one keeps
    // its chainFrom; this shot keeps a HOLD (start = end = where it starts) for the link to hang from — still, linked.
    if (keepLinks && Object.values(cov.cameraMoves).some((m) => m.chainFrom === lineId)) {
        return { ...cov, cameraMoves: { ...cov.cameraMoves, [lineId]: { start: resolved.start, end: resolved.start, path: 'straight' } } };
    }
    const moves: Record<string, CameraMove> = {};
    for (const [id, m] of Object.entries(cov.cameraMoves)) {
        if (id === lineId) continue;
        moves[id] = m.chainFrom === lineId ? { start: resolved.end, end: m.end, path: m.path, ...extrasOf(m) } : m;
    }
    return { ...cov, cameraMoves: moves };
}

/** A saved move that goes nowhere (start = end, same aim): the camera holds still (a link's anchor, H-RUN-29). */
export function holdsStill(m: { start: { x: number; y: number; aim: { x: number; y: number } }; end: { x: number; y: number; aim: { x: number; y: number } } } | null | undefined): boolean {
    const n = (a: number, b: number) => Math.abs(a - b) < 1e-6;
    return !!m && n(m.start.x, m.end.x) && n(m.start.y, m.end.y) && n(m.start.aim.x, m.end.aim.x) && n(m.start.aim.y, m.end.aim.y);
}

/** Chain: shot `toLineId` starts where shot `fromLineId`'s move ends. If `to` has no move yet it gets
 *  one that holds at that spot (drag its end to move it). */
export function chainCameraMoveOp(cov: SceneCoverage, fromLineId: string, toLineId: string): SceneCoverage {
    const from = cameraMoveOf(cov, fromLineId);
    if (!from) throw new Error('The first shot has no camera move to continue.');
    lineOf(cov, toLineId);
    const own = cov.cameraMoves?.[toLineId];
    // H-RT-24: keep the shot's own camera as it was before the link (null = no move), so an unlink restores it.
    const beforeLink = own?.chainFrom ? own.beforeLink : own ? ownMoveOf(own) : null;
    return setCameraMoveOp(cov, toLineId, { end: own?.end ?? from.end, path: own?.path ?? 'straight', chainFrom: fromLineId, ...(own ? extrasOf(own) : {}),
        ...(beforeLink !== undefined ? { beforeLink } : {}) });
}

const ownMoveOf = (m: CameraMove): OwnMove => ({ ...(m.start ? { start: m.start } : {}), end: m.end, path: m.path, ...extrasOf(m) });

/** H-RT-24 (owner 2026-11-13): remove THIS shot's camera link — its camera goes back to what it was before the link
 *  (`beforeLink`): its own move, or (it had none) its setup spot. Nothing else changes. An old link with no record
 *  keeps its start where it is (`restored: false`, so the read-back says the old spot is unknown). */
export function unchainOp(cov: SceneCoverage, lineId: string): { cov: SceneCoverage; restored: boolean } {
    lineOf(cov, lineId);
    const own = cov.cameraMoves?.[lineId];
    if (!own?.chainFrom) throw new Error(`${setupOfLine(cov, lineOf(cov, lineId)).label} is not linked to another shot.`);
    if (own.beforeLink === undefined) {
        const r = cameraMoveOf(cov, lineId)!;
        return { cov: setCameraMoveOp(cov, lineId, { start: r.start, end: r.end, path: r.path, ...extrasOf(r) }), restored: false };
    }
    if (own.beforeLink) return { cov: setCameraMoveOp(cov, lineId, own.beforeLink), restored: true };
    // It had no move: the camera stands at its setup spot. A shot linked FROM this one still needs a move to hang
    // from → a hold at that spot (H-RUN-29 keeps every other link).
    if (Object.values(cov.cameraMoves ?? {}).some((m) => m.chainFrom === lineId)) {
        const p = poseOf(setupOfLine(cov, lineOf(cov, lineId)));
        return { cov: setCameraMoveOp(cov, lineId, { start: p, end: p, path: 'straight' }), restored: true };
    }
    const { [lineId]: _gone, ...rest } = cov.cameraMoves!;
    void _gone;
    return { cov: { ...cov, cameraMoves: rest }, restored: true };
}

/* ─── C16c: link shots into one sequence (one continuous take) ─── */

/** The shot right after this one in time (script order), or null when it is the last. */
export function nextShotOf(cov: SceneCoverage, lineId: string, scriptLineIds: readonly string[]): string | null {
    lineOf(cov, lineId);
    const order = timeOrder(cov, scriptLineIds);
    return order[order.indexOf(lineId) + 1] ?? null;
}

/** The shot that continues from this one (its START = this one's END), or null. */
export function linkedNextOf(cov: SceneCoverage, lineId: string): string | null {
    const hit = Object.entries(cov.cameraMoves ?? {}).filter(([, m]) => m.chainFrom === lineId).map(([id]) => id).sort();
    return hit[0] ?? null;
}

/** "Link to next shot": this shot's END becomes the next shot's START (chainCameraMoveOp). A camera that holds
 *  still has no end yet — say so, never guess one. */
export function linkNextOp(cov: SceneCoverage, lineId: string, scriptLineIds: readonly string[]): { cov: SceneCoverage; next: string } {
    const label = setupOfLine(cov, lineOf(cov, lineId)).label;
    const next = nextShotOf(cov, lineId, scriptLineIds);
    if (!next) throw new Error(`${label} is the last shot of the scene — there is no next shot to link to.`);
    if (!cov.cameraMoves?.[lineId]) throw new Error(`${label}'s camera holds still — give it a move first (Push in, Dolly…), then link it.`);
    const was = linkedNextOf(cov, lineId);
    const base = was && was !== next ? unlinkNextOp(cov, lineId) : cov;
    return { cov: chainCameraMoveOp(base, lineId, next), next };
}

/** Unlink: the shot that continued from this one gets its own camera back as it was before the link (unchainOp). */
export function unlinkNextOp(cov: SceneCoverage, lineId: string): SceneCoverage {
    const label = setupOfLine(cov, lineOf(cov, lineId)).label;
    const next = linkedNextOf(cov, lineId);
    if (!next) throw new Error(`${label} is not linked to a next shot.`);
    return unchainOp(cov, next).cov;
}

/** Every move of the linked sequence this shot belongs to, first to last (one unbroken arrow on the diagram). */
export function linkedPathOf(cov: SceneCoverage, lineId: string): { lineId: string; start: CameraPose; end: CameraPose; path: PathShape }[] {
    if (!cov.cameraMoves?.[lineId]) return [];
    let first = lineId;
    const seen = new Set<string>([first]);
    for (;;) {
        const prev = cov.cameraMoves[first]?.chainFrom;
        if (!prev || !cov.cameraMoves[prev] || seen.has(prev)) break;
        first = prev;
        seen.add(prev);
    }
    const out: { lineId: string; start: CameraPose; end: CameraPose; path: PathShape }[] = [];
    const done = new Set<string>();
    for (let id: string | null = first; id && !done.has(id); id = linkedNextOf(cov, id)) {
        done.add(id);
        const m = cameraMoveOf(cov, id);
        if (!m) break;
        out.push({ lineId: id, start: m.start, end: m.end, path: m.path });
    }
    return out;
}

/** The linked sequences of a scene (two or more shots each), in time order — what goes to the Storyboard /
 *  Muybridge as ONE continuous take (first frame → last frame). */
export function linkedTakes(cov: SceneCoverage, scriptLineIds: readonly string[]): string[][] {
    const out: string[][] = [];
    const used = new Set<string>();
    for (const id of timeOrder(cov, scriptLineIds)) {
        if (used.has(id)) continue;
        const m = cov.cameraMoves?.[id];
        if (!m || (m.chainFrom && cov.cameraMoves?.[m.chainFrom])) continue;   // not the head of a chain
        const seq = linkedPathOf(cov, id).map((x) => x.lineId);
        seq.forEach((x) => used.add(x));
        if (seq.length > 1) out.push(seq);
    }
    return out;
}

/** C16c: a crew move word on a shot. `fresh(start)` = the starting guess for that word (move-terms
 *  moveForTerm); null = the camera doesn't travel (Static / Handheld / Zoom) → the drawn move goes.
 *  Same word again = unchanged (the drag already recorded it). A linked shot stays linked. */
export function setMoveTermOp(cov: SceneCoverage, lineId: string, term: MoveTerm, fresh: (start: CameraPose) => CameraMove | null): SceneCoverage {
    if (!isMoveTerm(term)) throw new Error(`"${String(term)}" is not a camera move.`);
    const setup = setupOfLine(cov, lineOf(cov, lineId));
    const had = cameraMoveOf(cov, lineId);
    if (had?.term === term) return cov;
    const start = had ? had.start : poseOf(setup);
    const m = fresh(start);
    if (!m) return had ? clearCameraMoveOp(cov, lineId) : cov;
    return setCameraMoveOp(cov, lineId, had?.chainFrom
        ? { end: m.end, path: m.path, chainFrom: had.chainFrom, ...extrasOf(m), term }
        : { start, end: m.end, path: m.path, ...extrasOf(m), term });
}

/* ─── actor moves ─── */

export function setActorMoveOp(cov: SceneCoverage, lineId: string, actorId: string, to: ActorSpot | null): SceneCoverage {
    lineOf(cov, lineId);
    const a = cov.actorPositions[actorId];
    if (!a) throw new Error('That character has no spot in this scene yet.');
    const mine = { ...(cov.actorMoves?.[lineId] ?? {}) };
    if (to === null) {
        if (!mine[actorId]) throw new Error(`${a.name} does not move during that shot.`);
        delete mine[actorId];
    } else {
        if (!finite(to.x) || !finite(to.y) || !finite(to.facingDeg)) throw new Error('An actor move needs an end spot (x, y) and a facing.');
        if (cov.floorPlan.walls.length && !insideRoom(cov.floorPlan, to)) throw new Error(`${a.name} can't go outside the room.`);
        if (to.path !== undefined && !isWalkShape(to.path)) throw new Error(`"${String(to.path)}" is not a way to walk — straight, curve or zigzag.`);
        mine[actorId] = { x: r3(to.x), y: r3(to.y), facingDeg: r3(((to.facingDeg % 360) + 360) % 360), ...(to.path && to.path !== 'straight' ? { path: to.path } : {}), ...(to.byHand ? { byHand: true as const } : {}) };
    }
    const all = { ...(cov.actorMoves ?? {}) };
    if (Object.keys(mine).length) all[lineId] = mine; else delete all[lineId];
    return { ...cov, actorMoves: all };
}

/** The director's door (the store's): in a scene that still holds old script marks the walk is labelled theirs, so it is
 *  never taken for an old script walk (arrivals.ts isSavedScriptWalk). Any other scene saves a walk as before. */
export const setActorMoveByHandOp = (cov: SceneCoverage, lineId: string, actorId: string, to: ActorSpot | null): SceneCoverage =>
    setActorMoveOp(cov, lineId, actorId, to && hasScriptMarks(cov) ? { ...to, byHand: true } : to);

/** STEP 6: where an actor STARTS in one shot, set by hand (the orange dot) — it wins over continuity.
 *  null = back to continuity (where the previous shot left them). */
export function setActorStartOp(cov: SceneCoverage, lineId: string, actorId: string, at: ActorSpot | null): SceneCoverage {
    lineOf(cov, lineId);
    const a = cov.actorPositions[actorId];
    if (!a) throw new Error('That character has no spot in this scene yet.');
    const mine = { ...(cov.actorStarts?.[lineId] ?? {}) };
    if (at === null) {
        if (!mine[actorId]) throw new Error(`${a.name} already starts where the shot before left them.`);
        delete mine[actorId];
    } else {
        if (!finite(at.x) || !finite(at.y) || !finite(at.facingDeg)) throw new Error('A start spot needs x, y and a facing.');
        if (cov.floorPlan.walls.length && !insideRoom(cov.floorPlan, at)) throw new Error(`${a.name} can't start outside the room.`);
        mine[actorId] = { x: r3(at.x), y: r3(at.y), facingDeg: r3(((at.facingDeg % 360) + 360) % 360) };
        // a hand start puts them in the room: it takes off a hand "not in the room" (a script mark just loses to it)
        if (cov.offSet?.[lineId]?.[actorId]?.by === 'hand') cov = setActorOffOp(cov, lineId, actorId, null);
    }
    const all = { ...(cov.actorStarts ?? {}) };
    if (Object.keys(mine).length) all[lineId] = mine; else delete all[lineId];
    return { ...cov, actorStarts: all };
}

const hasScriptMarks = (cov: SceneCoverage) => Object.values(cov.offSet ?? {}).some((per) => Object.values(per).some((m) => m.by === 'script'));
/** Does this scene take who comes in and goes out from the script? Its own word, or (an old save) any script mark it holds. */
export const followsScript = (cov: SceneCoverage): boolean => !!cov.followsScript || hasScriptMarks(cov);
/** The last old script mark goes → the scene keeps following the script by its own word. */
const keepFollowing = (before: SceneCoverage, next: SceneCoverage): SceneCoverage => (followsScript(before) && !followsScript(next) ? { ...next, followsScript: true } : next);
/** "Stage comings and goings from the script": the scene reads them live from now on. Nothing else is written. */
export const followScriptOp = (cov: SceneCoverage): SceneCoverage => (cov.followsScript ? cov : { ...cov, followsScript: true });

/** shot-agrees-words: is a person in the room when this shot starts? A mark, or null = no mark (continuity).
 *  "Not in the room" by hand takes off their hand start in this shot (the newest hand change wins). */
export function setActorOffOp(cov: SceneCoverage, lineId: string, actorId: string, mark: OffSetMark | null): SceneCoverage {
    lineOf(cov, lineId);
    const a = cov.actorPositions[actorId];
    if (!a) throw new Error('That character has no spot in this scene yet.');
    const mine = { ...(cov.offSet?.[lineId] ?? {}) };
    if (mark) mine[actorId] = mark; else delete mine[actorId];
    const all = { ...(cov.offSet ?? {}) };
    if (Object.keys(mine).length) all[lineId] = mine; else delete all[lineId];
    const next = keepFollowing(cov, { ...cov, offSet: all });
    if (!mark?.off || mark.by !== 'hand' || !cov.actorStarts?.[lineId]?.[actorId]) return next;
    const starts = { ...cov.actorStarts };
    const { [actorId]: _gone, ...rest } = starts[lineId];
    void _gone;
    if (Object.keys(rest).length) starts[lineId] = rest; else delete starts[lineId];
    return { ...next, actorStarts: starts };
}

/** A door / window: `at` = IN the opening itself (where someone coming in starts: owner 2026-12-02, decision 7, frame one is
 *  mid-climb / mid-entry), `spot` = just inside it (where someone going out ends), both facing into the room. */
export function openingEntry(plan: FloorPlan, openingId: string | undefined): { at: ActorSpot; spot: ActorSpot; outside: Point; opening: RoomOpening } | null {
    const o = openingId && plan.walls.length ? (plan.openings ?? []).find((x) => x.id === openingId) : undefined;
    if (!o) return null;
    const mid = openingMid(plan, o), outside = ringPointOnSide(plan, o.side, mid);
    const dx = Math.sign(r3(mid.x - outside.x)), dy = Math.sign(r3(mid.y - outside.y));
    const facingDeg = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
    return { opening: o, outside, at: { x: r3(mid.x), y: r3(mid.y), facingDeg }, spot: { x: r3(mid.x + dx * 0.3), y: r3(mid.y + dy * 0.3), facingDeg } };
}

/** previs-1-movements: a person's Action in one shot (a movement id from lib/set3d/movements). null = back to the
 *  automatic default (walks → Walk, else Stand). */
export function setActorActionOp(cov: SceneCoverage, lineId: string, actorId: string, movementId: string | null): SceneCoverage {
    lineOf(cov, lineId);
    const a = cov.actorPositions[actorId];
    if (!a) throw new Error('That character has no spot in this scene yet.');
    if (movementId !== null && !movementOf(movementId)) throw new Error(`"${movementId}" is not a movement in the library.`);
    const mine = { ...(cov.actorActions?.[lineId] ?? {}) };
    if (movementId === null) delete mine[actorId]; else mine[actorId] = movementId;
    const all = { ...(cov.actorActions ?? {}) };
    if (Object.keys(mine).length) all[lineId] = mine; else delete all[lineId];
    return { ...cov, actorActions: all };
}

/** A removed shot takes its moves (and hand starts) with it; a shot chained from it keeps its start (continuity). */
export function dropShotMoves(cov: SceneCoverage, lineId: string): SceneCoverage {
    let next = cov;
    if (next.cameraMoves?.[lineId]) {
        const ok = next.lines.some((l) => l.id === lineId);
        next = ok ? clearCameraMoveOp(next, lineId, false) : { ...next, cameraMoves: Object.fromEntries(Object.entries(next.cameraMoves).filter(([k]) => k !== lineId)) };
    }
    if (next.actorMoves?.[lineId]) next = { ...next, actorMoves: Object.fromEntries(Object.entries(next.actorMoves).filter(([k]) => k !== lineId)) };
    if (next.actorStarts?.[lineId]) next = { ...next, actorStarts: Object.fromEntries(Object.entries(next.actorStarts).filter(([k]) => k !== lineId)) };
    if (next.offSet?.[lineId]) next = keepFollowing(next, { ...next, offSet: Object.fromEntries(Object.entries(next.offSet).filter(([k]) => k !== lineId)) });
    if (next.actorActions?.[lineId]) next = { ...next, actorActions: Object.fromEntries(Object.entries(next.actorActions).filter(([k]) => k !== lineId)) };
    if (next.actorSteps?.[lineId]) next = { ...next, actorSteps: Object.fromEntries(Object.entries(next.actorSteps).filter(([k]) => k !== lineId)) };
    if (next.cameraKeys?.[lineId]) next = { ...next, cameraKeys: Object.fromEntries(Object.entries(next.cameraKeys).filter(([k]) => k !== lineId)) };
    return next;
}

/* ─── lights (part of the room) ─── */

export function setLightOp(cov: SceneCoverage, light: RoomLight): SceneCoverage {
    if (!light.id) throw new Error('A light needs an id.');
    if (!light.name?.trim()) throw new Error('A light needs a name (lamp, window, stage lights…).');
    if (!finite(light.x) || !finite(light.y) || !finite(light.aimDeg)) throw new Error('A light needs a spot (x, y) and a direction.');
    // Blocking v2 (b): sun / moon / sky stand on the ring outside; street lamps, headlights … may stand in the band
    const spotProblem = cov.floorPlan.walls.length ? lightSpotProblem(cov.floorPlan, light) : null;
    if (spotProblem) throw new Error(spotProblem);
    if (light.kind !== undefined && !isLightKind(light.kind)) throw new Error(`"${String(light.kind)}" is not a kind of light (${LIGHT_KINDS.join(', ')}).`);
    if (light.windowId !== undefined) {
        const o = (cov.floorPlan.openings ?? []).find((x) => x.id === light.windowId);
        if (!o || !isWindow(o)) throw new Error(`The ${light.name} comes through a window that is not in this room.`);
    }
    const lights = cov.floorPlan.lights ?? [];
    const saved: RoomLight = { ...light, name: light.name.trim().replace(/^the\s+/i, ''), x: r3(light.x), y: r3(light.y), aimDeg: r3(((light.aimDeg % 360) + 360) % 360) };
    const list = lights.some((l) => l.id === light.id) ? lights.map((l) => (l.id === light.id ? saved : l)) : [...lights, saved];
    return { ...cov, floorPlan: { ...cov.floorPlan, lights: list } };
}

export function removeLightOp(cov: SceneCoverage, lightId: string): SceneCoverage {
    const lights = cov.floorPlan.lights ?? [];
    if (!lights.some((l) => l.id === lightId)) throw new Error('That light is not in this room.');
    return { ...cov, floorPlan: { ...cov.floorPlan, lights: lights.filter((l) => l.id !== lightId) } };
}

/* ─── pieces (part of the room: podium, piano, table) ─── */

export function setPieceOp(cov: SceneCoverage, piece: RoomPiece): SceneCoverage {
    if (!piece.id) throw new Error('A piece needs an id.');
    const name = String(piece.name ?? '').trim().replace(/^the\s+/i, '');
    if (!name) throw new Error('A piece needs a name (podium, piano, table…).');
    if (!finite(piece.x) || !finite(piece.y)) throw new Error('A piece needs a spot (x, y).');
    if (cov.floorPlan.walls.length && !insideRoom(cov.floorPlan, piece)) throw new Error(`The ${name} can't go outside the room.`);
    const pieces = cov.floorPlan.pieces ?? [];
    const saved: RoomPiece = { id: piece.id, name, x: r3(piece.x), y: r3(piece.y) };
    // room library: a piece keeps its real size and turn (missing on old pieces = the plain mark)
    if (finite(piece.w) && piece.w! > 0) saved.w = piece.w;
    if (finite(piece.d) && piece.d! > 0) saved.d = piece.d;
    if (finite(piece.rot) && piece.rot !== 0) saved.rot = piece.rot;
    const list = pieces.some((p) => p.id === piece.id) ? pieces.map((p) => (p.id === piece.id ? saved : p)) : [...pieces, saved];
    return { ...cov, floorPlan: { ...cov.floorPlan, pieces: list } };
}

export function removePieceOp(cov: SceneCoverage, pieceId: string): SceneCoverage {
    const pieces = cov.floorPlan.pieces ?? [];
    if (!pieces.some((p) => p.id === pieceId)) throw new Error('That piece is not in this room.');
    return { ...cov, floorPlan: { ...cov.floorPlan, pieces: pieces.filter((p) => p.id !== pieceId) } };
}

/* ─── the start state of one shot ─── */

export interface DanceActor {
    id: string; name: string; start: ActorSpot; end?: ActorSpot;
    /** STEP 6: the shot just before this one (time order) — where continuity comes from. */
    from?: string;
    /** STEP 6: where the shot before left them ("where they were", drawn faint). */
    was?: ActorSpot;
    /** STEP 6: their start here was set by hand (orange dot) — it wins over continuity. */
    byHand?: true;
    /** STEP 6: the hand start disagrees with where `from` left them → "jumps from 1B" (never silent). */
    jumpFrom?: string;
    /** shot-agrees-words: they come in through this door / window as the shot starts (its plain name). */
    comesInBy?: string;
}
/** shot-agrees-words: someone who is NOT in the room when the shot starts. Never in `actors`, so every reader skips them.
 *  `start` = in their door / window (their scene spot when no opening is known); `end` = they come in DURING it. */
export interface DanceOff {
    id: string; name: string; start: ActorSpot; end?: ActorSpot;
    /** Where the diagram draws them: outside the opening. Absent = no opening known. */
    outside?: Point;
    opening?: string;
    by: OffSetMark['by'];
    /** The shot (line id) they come in during — this one, or a later one. Absent = they don't come back. */
    comesIn?: string;
}
export interface DanceCamera {
    setupId: string;
    label: string;
    /** The shot row's size (via withShotList); undefined = no size yet. */
    framing?: Framing;
    lens: CameraSetup['lens'];
    /** The shot (line) this camera is drawn for. */
    lineId: string;
    start: CameraPose;
    end?: CameraPose;
    path?: PathShape;
    chainFrom?: string;
    term?: MoveTerm;
    vertical?: Vertical;
    /** The selected shot's camera (bright); the others are dimmed. */
    selected: boolean;
}
export interface ShotStartState {
    lineId: string;
    actors: DanceActor[];
    /** Who is NOT in the room when it starts. */
    offSet: DanceOff[];
    cameras: DanceCamera[];
    lights: RoomLight[];
}

/** Everything where it is when shot `lineId` STARTS, and where it goes during it.
 *  Cameras: every setup whose shot shares this stretch of the script (overlaps it in time); the selected one bright. */
export function shotStartState(cov: SceneCoverage, lineId: string, scriptLineIds: readonly string[]): ShotStartState {
    const idx = scriptLineIndex(scriptLineIds);
    const line = lineOf(cov, lineId);
    const span = spanIn(cov, line, idx);
    // STEP 6 continuity: their scene spot, then every shot FINISHED before this one starts (ends on an earlier
    // script line), in time: its hand start (orange dot) at its start, then its walk at its end.
    const at: Record<string, ActorSpot> = {};
    for (const a of Object.values(cov.actorPositions)) at[a.id] = { x: a.x, y: a.y, facingDeg: a.facingDeg };
    let from: string | undefined;
    // shot-agrees-words: who the earlier shots left outside, and who the director put in the room by hand
    const away = new Map<string, OffSetMark>();
    const handIn = new Set<string>();
    if (span) {
        const done = cov.lines
            .filter((l) => l.id !== lineId)
            .map((l) => ({ l, s: spanIn(cov, l, idx) }))
            .filter((x): x is { l: CoverageLine; s: [number, number] } => !!x.s && x.s[1] < span[0]);
        const lastDone = [...done].sort((a, b) => b.s[1] - a.s[1] || b.s[0] - a.s[0] || (a.l.id < b.l.id ? -1 : 1))[0];
        from = lastDone?.l.id;
        const events: { t: number; id: string; spots: Record<string, ActorSpot>; marks?: Record<string, OffSetMark>; hand?: true }[] = [];
        for (const { l, s } of done) {
            if (cov.offSet?.[l.id]) events.push({ t: s[0] - 0.6, id: l.id, spots: {}, marks: cov.offSet[l.id] });
            if (cov.actorStarts?.[l.id]) events.push({ t: s[0] - 0.5, id: l.id, spots: cov.actorStarts[l.id], hand: true });
            if (cov.actorMoves?.[l.id]) events.push({ t: s[1], id: l.id, spots: cov.actorMoves[l.id] });
        }
        events.sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        // a walk's END becomes the next start — its spot only (the walk's shape belongs to that shot)
        for (const e of events) {
            for (const [aid, m] of Object.entries(e.marks ?? {})) { if (m.off) away.set(aid, m); else away.delete(aid); if (!m.off && m.by === 'hand') handIn.add(aid); }
            for (const [aid, to] of Object.entries(e.spots)) {
                if (!at[aid]) continue;
                at[aid] = { x: to.x, y: to.y, facingDeg: to.facingDeg };
                // a hand start while the script had them outside = the director already has them in the room
                if (away.delete(aid) && e.hand) handIn.add(aid);
            }
        }
    }
    const own = cov.actorMoves?.[lineId] ?? {};
    const hand = cov.actorStarts?.[lineId] ?? {};
    const marks = cov.offSet?.[lineId] ?? {};
    const offSet: DanceOff[] = [];
    const comesInBy = new Map<string, string>();
    for (const a of Object.values(cov.actorPositions).sort((x, y) => (x.id < y.id ? -1 : 1))) {
        const own0 = marks[a.id], mark = own0 ?? away.get(a.id);
        if (hand[a.id] || !mark) continue;                                   // a hand start wins (orange dot)
        const entry = openingEntry(cov.floorPlan as FloorPlan, mark.openingId);
        if (mark.off && !(own0?.by === 'script' && handIn.has(a.id))) {
            const order = timeOrder(cov, idx);
            const later = order.slice(order.indexOf(lineId) + 1).find((id) => {
                const m = cov.offSet?.[id]?.[a.id];
                return (m && !m.off) || !!cov.actorMoves?.[id]?.[a.id] || !!cov.actorStarts?.[id]?.[a.id];
            });
            offSet.push({
                id: a.id, name: a.name, start: entry?.at ?? at[a.id], by: mark.by,
                ...(own[a.id] ? { end: own[a.id], comesIn: lineId } : later ? { comesIn: later } : {}),
                ...(entry ? { outside: entry.outside, opening: entry.opening.name } : {}),
            });
        } else if (!mark.off && entry && !handIn.has(a.id)) { at[a.id] = entry.at; comesInBy.set(a.id, entry.opening.name); }
    }
    const gone = new Set(offSet.map((o) => o.id));
    const actors: DanceActor[] = Object.values(cov.actorPositions)
        .filter((a) => !gone.has(a.id))
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .map((a: Actor) => {
            const h = hand[a.id];
            const jump = !!h && !!from && !sameSpot(h, at[a.id]);
            return {
                id: a.id, name: a.name, start: h ? { ...h } : at[a.id],
                ...(own[a.id] ? { end: own[a.id] } : {}),
                ...(from ? { from, ...(comesInBy.has(a.id) ? {} : { was: at[a.id] }) } : {}),
                ...(h ? { byHand: true as const } : {}),
                ...(jump ? { jumpFrom: from } : {}),
                ...(comesInBy.has(a.id) ? { comesInBy: comesInBy.get(a.id)! } : {}),
            };
        });

    // cameras: this shot + every shot overlapping it in time (one per setup; the earliest by time order)
    const pos = positions(timeOrder(cov, idx));
    const overlapping = cov.lines.filter((l) => {
        if (l.id === lineId) return true;
        const s = spanIn(cov, l, idx);
        return !!span && !!s && s[0] <= span[1] && s[1] >= span[0];
    }).sort((a, b) => pos(a.id) - pos(b.id));
    const cameras: DanceCamera[] = [];
    const bySetup = new Set<string>();
    for (const l of [line, ...overlapping.filter((x) => x.id !== lineId)]) {
        if (bySetup.has(l.setupId)) continue;
        const s = cov.setups.find((x) => x.id === l.setupId);
        if (!s || !hasSpot(s)) continue;
        bySetup.add(l.setupId);
        const m = cameraMoveOf(cov, l.id);
        cameras.push({
            setupId: s.id, label: s.label, framing: s.framing, lens: s.lens, lineId: l.id,
            start: m ? m.start : poseOf(s),
            ...(m ? { end: m.end, path: m.path, ...(m.chainFrom ? { chainFrom: m.chainFrom } : {}), ...extrasOf(m) } : {}),
            selected: l.id === lineId,
        });
    }
    return { lineId, actors, offSet, cameras, lights: [...(cov.floorPlan.lights ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)) };
}

/** Same spot within a centimetre and a degree (hand starts are rounded; a facing of -90 = 270). */
function sameSpot(a: ActorSpot, b: ActorSpot): boolean {
    return Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs(wrapDeg(a.facingDeg - b.facingDeg)) < 1;
}

/* ─── STEP 6: continuity notes, link words, several shots on one diagram, one move across shots ─── */

/** Every "jumps from 1B" of the scene: line id → who starts somewhere else than where the shot before left them
 *  (a hand start that disagrees). Empty = everything continues. Never silent: the row and the diagram show these. */
export function continuityNotes(cov: SceneCoverage, scriptLineIds: readonly string[]): Record<string, { actorId: string; name: string; fromLineId: string }[]> {
    const out: Record<string, { actorId: string; name: string; fromLineId: string }[]> = {};
    for (const lineId of Object.keys(cov.actorStarts ?? {}).sort()) {
        if (!cov.lines.some((l) => l.id === lineId)) continue;
        const jumps = shotStartState(cov, lineId, scriptLineIds).actors
            .filter((a) => a.jumpFrom)
            .map((a) => ({ actorId: a.id, name: a.name, fromLineId: a.jumpFrom! }));
        if (jumps.length) out[lineId] = jumps;
    }
    return out;
}

/** The link in words, for the shot row and the Storyboard card: "continues from 1A · continues into 1C".
 *  `nameOf` = the shot list's name for a line (STEP 1). null = not linked. */
export function linkWordsOf(cov: SceneCoverage, lineId: string, nameOf: (lineId: string) => string): string | null {
    const prev = cov.cameraMoves?.[lineId]?.chainFrom;
    const from = prev && cov.cameraMoves?.[prev] ? prev : null;
    const into = cov.cameraMoves?.[lineId] ? linkedNextOf(cov, lineId) : null;
    const w = [from ? `continues from ${nameOf(from)}` : '', into ? `continues into ${nameOf(into)}` : ''].filter(Boolean);
    return w.length ? w.join(' · ') : null;
}

/** "1A to 1C": every shot from one to the other, in time order (both ends included). */
export function shotsBetween(cov: SceneCoverage, aLineId: string, bLineId: string, scriptLineIds: readonly string[]): string[] {
    lineOf(cov, aLineId);
    lineOf(cov, bLineId);
    const order = timeOrder(cov, scriptLineIds);
    const i = order.indexOf(aLineId), j = order.indexOf(bLineId);
    return order.slice(Math.min(i, j), Math.max(i, j) + 1);
}

/** Several shots blocked together: shots in time order (≥2, all on this scene, no repeats). Loud. */
function blockOrder(cov: SceneCoverage, lineIds: readonly string[], scriptLineIds: readonly string[]): string[] {
    if (new Set(lineIds).size < 2 || new Set(lineIds).size !== lineIds.length) throw new Error('Pick two shots or more to block together.');
    for (const id of lineIds) lineOf(cov, id);
    const pos = positions(timeOrder(cov, scriptLineIds));
    return [...lineIds].sort((a, b) => pos(a) - pos(b));
}

export interface TogetherCamera extends DanceCamera {
    /** 1, 2, 3… in time order — the camera's own number/colour on the shared diagram. */
    n: number;
}
export interface TogetherState {
    lineIds: string[];
    /** One camera per shot (even when two shots share a setup), numbered in time order. */
    cameras: TogetherCamera[];
    /** Shared people: where they are when the FIRST shot starts; `end` = where the last walk inside the block leaves them. */
    actors: DanceActor[];
    /** Not in the room when the FIRST shot starts (`end` = they come in inside the block). */
    offSet?: DanceOff[];
    lights: RoomLight[];
}

/** STEP 6 item 5: several shots on ONE diagram — each shot's camera, people and room shared. */
export function blockTogetherState(cov: SceneCoverage, lineIds: readonly string[], scriptLineIds: readonly string[]): TogetherState {
    const ids = blockOrder(cov, lineIds, scriptLineIds);
    const first = shotStartState(cov, ids[0], scriptLineIds);
    const cameras: TogetherCamera[] = [];
    ids.forEach((id, i) => {
        const line = lineOf(cov, id);
        const s = setupOfLine(cov, line);
        if (!hasSpot(s)) return;
        const m = cameraMoveOf(cov, id);
        cameras.push({
            setupId: s.id, label: s.label, framing: s.framing, lens: s.lens, lineId: id, n: i + 1,
            start: m ? m.start : poseOf(s),
            ...(m ? { end: m.end, path: m.path, ...(m.chainFrom ? { chainFrom: m.chainFrom } : {}), ...extrasOf(m) } : {}),
            selected: true,
        });
    });
    const ends: Record<string, ActorSpot> = {};
    for (const id of ids) for (const [aid, to] of Object.entries(cov.actorMoves?.[id] ?? {})) ends[aid] = to;
    const actors = first.actors.map((a) => {
        const { end: _end, ...rest } = a;
        return ends[a.id] ? { ...rest, end: ends[a.id] } : rest;
    });
    const offSet = first.offSet.map((o) => (ends[o.id] ? { ...o, end: ends[o.id] } : o));
    return { lineIds: ids, cameras, actors, ...(offSet.length ? { offSet } : {}), lights: first.lights };
}

/** STEP 6 item 6: ONE camera move that runs across several shots (next to each other in time), cut into shots
 *  by each shot's length on the script. Every shot saves its own start/end; shot 2+ continues the one before
 *  (linked, item 1). Only a straight move or a turn in place can be cut (a curve/circle has no fair middle). */
export function moveAcrossShotsOp(
    cov: SceneCoverage, lineIds: readonly string[],
    move: { start: CameraPose; end: CameraPose; path: PathShape; term?: MoveTerm; vertical?: Vertical },
    scriptLineIds: readonly string[],
): SceneCoverage {
    const ids = blockOrder(cov, lineIds, scriptLineIds);
    const order = timeOrder(cov, scriptLineIds);
    for (let i = 1; i < ids.length; i++) {
        const gap = order.slice(order.indexOf(ids[i - 1]) + 1, order.indexOf(ids[i]));
        if (gap.length) {
            const label = setupOfLine(cov, lineOf(cov, gap[0])).label || 'Another shot';
            throw new Error(`${label} is in between — one move can only run across shots next to each other.`);
        }
    }
    if (move.path !== 'straight' && move.path !== 'turn') throw new Error('Only a straight move or a turn in place can run across shots.');
    if (!poseOk(move.start) || !poseOk(move.end)) throw new Error('A camera move needs a start and an end spot and aim.');
    if (cov.floorPlan.walls.length && (!insideRoom(cov.floorPlan, move.start) || !insideRoom(cov.floorPlan, move.end))) {
        throw new Error('The camera can\'t go outside the room.');
    }
    const idx = scriptLineIndex(scriptLineIds);
    const weight = ids.map((id) => { const s = timeSpan(lineOf(cov, id), idx); return s ? s[1] - s[0] + 1 : 1; });
    const total = weight.reduce((a, b) => a + b, 0);
    const a0 = bearing(move.start, move.start.aim), a1 = bearing(move.end, move.end.aim);
    const d0 = Math.hypot(move.start.aim.x - move.start.x, move.start.aim.y - move.start.y);
    const d1 = Math.hypot(move.end.aim.x - move.end.x, move.end.aim.y - move.end.y);
    const poseAt = (t: number): CameraPose => {
        if (t >= 1) return move.end;
        if (move.path === 'turn') {
            const deg = a0 + wrapDeg(a1 - a0) * t, d = d0 + (d1 - d0) * t, rad = (deg * Math.PI) / 180;
            return { x: move.start.x, y: move.start.y, aim: { x: move.start.x + Math.cos(rad) * d, y: move.start.y + Math.sin(rad) * d } };
        }
        const L = (p: number, q: number) => p + (q - p) * t;
        return { x: L(move.start.x, move.end.x), y: L(move.start.y, move.end.y), aim: { x: L(move.start.aim.x, move.end.aim.x), y: L(move.start.aim.y, move.end.aim.y) } };
    };
    // a shot that continued from one of these (and is not the next one in the block) keeps its start, on its own
    let next = cov;
    for (let i = 0; i < ids.length - 1; i++) {
        for (const [other, m] of Object.entries(next.cameraMoves ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
            if (m.chainFrom !== ids[i] || other === ids[i + 1]) continue;
            const r = cameraMoveOf(next, other)!;
            next = setCameraMoveOp(next, other, { start: r.start, end: r.end, path: r.path, ...extrasOf(r) });
        }
    }
    const extras = extrasOf(move);
    let done = 0;
    ids.forEach((id, i) => {
        done += weight[i];
        const end = poseAt(i === ids.length - 1 ? 1 : done / total);
        next = i === 0
            ? setCameraMoveOp(next, id, { start: move.start, end, path: move.path, ...extras })
            : setCameraMoveOp(next, id, { end, path: move.path, chainFrom: ids[i - 1], ...extras });
    });
    return next;
}

/* ─── plain frame words (model-dictionary.md: frame-left/right, behind, in front, above — no compass) ─── */

/** Turn a pose's facing into degrees. */
const facingOf = (p: CameraPose) => bearing(p, p.aim);

/** The camera move in frame words: "pushes in on the conductor", "tracks right", "circles around Maya".
 *  C16b: `target` = what the move goes toward (found on the plan) → "pushes in toward the conductor on the podium". */
export function moveWords(move: { start: CameraPose; end: CameraPose; path: PathShape; term?: MoveTerm; vertical?: Vertical }, subject?: string, target?: string): string {
    const on = target ? ` toward ${target}` : subject ? ` on ${subject}` : '';
    const around = target || subject ? ` around ${target ?? subject}` : '';
    subject = target ?? subject;
    // STEP 5: a crew word says its way, read off the drawing (moveDirection) — "dollies left to right",
    // "arcs counter-clockwise around the conductor", "tilts down", "cranes up".
    if (move.term) {
        const dir = moveDirection(move);
        const across = dir === 'right' ? 'left to right' : dir === 'left' ? 'right to left' : null;
        switch (move.term) {
            case 'pan': return dir ? `pans ${dir}` : 'holds still';
            case 'tilt': return `tilts ${dir ?? 'up'}`;
            case 'crane-up': case 'crane-down': return `cranes ${dir}`;
            case 'push-in': case 'pull-out':
                return dir === 'out' ? `pulls back${subject ? ` from ${subject}` : ''}` : dir === 'in' ? `pushes in${on}` : 'holds still';
            case 'dolly-left': case 'dolly-right': return across ? `dollies ${across}` : 'holds still';
            case 'track': return across ? `tracks ${across}${subject ? ` with ${subject}` : ''}` : `tracks${subject ? ` with ${subject}` : ''}`;
            case 'arc': return dir ? `arcs ${dir}${around}` : `circles${around || ' around'}`;
            default: break;
        }
    }
    const f = facingOf(move.start) * Math.PI / 180;
    const dx = move.end.x - move.start.x, dy = move.end.y - move.start.y;
    const fwd = dx * Math.cos(f) + dy * Math.sin(f);
    const side = -dx * Math.sin(f) + dy * Math.cos(f); // y-down plan: + = the camera's right
    const turn = wrapDeg(facingOf(move.end) - facingOf(move.start));
    const lr = (v: number) => (v > 0 ? 'right' : 'left');
    switch (move.path) {
        case 'turn': return Math.abs(turn) < 2 ? 'holds still' : `pans ${lr(turn)}`;
        case 'circle': return `circles${around || ' around'}`;
        case 'curve': return `arcs to the ${lr(side || turn)}${around}`;
        case 'zigzag': return fwd >= 0 ? `weaves in${on}` : 'weaves back';
        default:
            if (Math.hypot(dx, dy) < 0.05) return Math.abs(turn) < 2 ? 'holds still' : `pans ${lr(turn)}`;
            if (Math.abs(fwd) >= Math.abs(side)) return fwd > 0 ? `pushes in${on}` : `pulls back${subject ? ` from ${subject}` : ''}`;
            return `tracks ${lr(side)}`;
    }
}

/** One light in frame words from a camera (cov-lights: says WHAT it is and where it comes from):
 *    "a warm soft overhead lamp shines on the conductor from above", "warm hard stage lights shine from behind",
 *    "warm hard sunlight comes through the window on the East side, from frame-left",
 *    in the lens's view: "a warm soft lamp hangs overhead in frame", "a desk lamp is in frame, in the left third of the frame".
 *  `plan` = the room (what the light is, the window it comes through); `mm` = the lens (in frame or not; absent = not
 *  checked); `subject` = who it falls on. Frame words for the direction (model-dictionary); the only compass word is
 *  the window's side name, the same side name the staging already gives the model. Never a number. */
export function lightWords(light: RoomLight, camera: CameraPose, opts: LightWordsOpts = {}): string {
    const tone = [light.warmth && light.warmth !== 'neutral' ? light.warmth : null, light.quality ?? null].filter(Boolean).join(' ');
    const src = opts.plan ? lightSourceOf(opts.plan, light) : { kind: light.kind ?? null, window: null };
    const off = wrapDeg(bearing(camera, light) - facingOf(camera));
    const dir = light.above ? 'from above'
        : Math.abs(off) <= 30 ? 'from behind'          // the light is in the shot, behind the subject
            : Math.abs(off) >= 150 ? 'from the front'  // the light is behind the camera
                : `from frame-${off > 0 ? 'right' : 'left'}`;
    const fx = opts.mm ? frameXOf(camera, opts.mm, light) : null;
    const lead = (words: string) => words.trim().replace(/\s+/g, ' ');
    const on = opts.subject ? ` on ${opts.subject}` : '';
    // cov-light-library: a ready-made light says its designed words ("harsh noon sunlight", "a warm soft table lamp")
    const preset = presetOfLight(light);
    if (preset?.bank) return bankWords(light, preset, camera, opts);
    if (preset) {
        const head = preset.mass ? preset.words : `${/^[aeiou]/i.test(preset.words) ? 'an' : 'a'} ${preset.words}`;
        if (comesThroughWindow(src.kind) && src.window && opts.plan) {
            const where = `the ${src.window.name.trim().replace(/^the\s+/i, '')} on the ${openingCompass(opts.plan, src.window)} side`;
            return `${head} comes through ${where}, ${fx !== null ? `in the ${THIRD_WORDS[frameThird(fx)]}` : dir}`;
        }
        const bySpread = spreadWords(light, preset, { ...opts, dir, third: fx !== null ? THIRD_WORDS[frameThird(fx)] : null });
        if (bySpread !== null) return bySpread;
        if (fx !== null) return light.above ? (preset.mass ? `${head} falls from above` : `${head} hangs overhead in frame`) : `${head} is in frame, in the ${THIRD_WORDS[frameThird(fx)]}`;
        return `${head} shines${on} ${dir}`;
    }
    if (comesThroughWindow(src.kind)) {
        const head = lead(`${tone} ${src.kind === 'moon' ? 'moonlight' : 'sunlight'}`);
        if (!src.window || !opts.plan) return `${head} ${dir}`;
        const where = `the ${src.window.name.trim().replace(/^the\s+/i, '')} on the ${openingCompass(opts.plan, src.window)} side`;
        return `${head} comes through ${where}, ${fx !== null ? `in the ${THIRD_WORDS[frameThird(fx)]}` : dir}`;
    }
    const name = light.name.trim().replace(/^the\s+/i, '');
    const plural = /s$/i.test(name) && !/ss$/i.test(name);
    const a = (words: string) => (plural ? words : `${/^[aeiou]/i.test(words) ? 'an' : 'a'} ${words}`);
    if (fx !== null) {
        if (light.above) return `${a(lead(`${tone} ${name}`))} ${plural ? 'hang' : 'hangs'} overhead in frame`;
        return `${a(lead(`${tone} ${name}`))} ${plural ? 'are' : 'is'} in frame, in the ${THIRD_WORDS[frameThird(fx)]}`;
    }
    const overhead = light.above && !/\b(overhead|ceiling|over|above|hanging|stage)\b/i.test(name) ? 'overhead ' : '';
    return `${a(lead(`${tone} ${overhead}${name}`))} ${plural ? 'shine' : 'shines'}${on} ${dir}`;
}

/** t_d970551b: a stage BANK in words (owner: "up high in the grid … a bunch of them pointing in one direction"):
 *  front: "a bank of stage lights hung high on the overhead grid, angled down onto the conductor from the front, even
 *  hard light, faint beams in the air" · top: "a grid of stage lights straight overhead, even hard top light falling
 *  straight down onto …" · back: "a row of stage lights hung high behind …, hard rim light on the edges, beams visible
 *  in the haze" · coloured: its warmth names the gel (warm = amber, cool = blue, neutral = white).
 *  Who it falls on = the people (else the one piece) inside its beam (bankShape). With a lens (`mm`): said only when
 *  the camera sees the bar or its lit area, else '' (like nothing lit). UNPROVEN (model-dictionary). */
function bankWords(light: RoomLight, p: LightPreset, camera: CameraPose, o: LightWordsOpts): string {
    const b = p.bank!;
    const shape = bankShape(o.plan, light)!;
    const fx = o.mm ? frameXOf(camera, o.mm, light) : null;
    if (o.mm) {
        const c = { x: shape.beam.reduce((s, q) => s + q.x, 0) / shape.beam.length, y: shape.beam.reduce((s, q) => s + q.y, 0) / shape.beam.length };
        if (fx === null && ![c, ...shape.beam, ...shape.lamps].some((q) => frameXOf(camera, o.mm!, q) !== null)) return '';
    }
    const q = light.quality ?? p.quality;
    const feel = q === 'diffused' ? 'flat diffused' : `even ${q}`;
    const w = light.warmth ?? p.warmth;
    const gel = ({ warm: 'amber', cool: 'blue', neutral: 'white' } as const)[w];
    const tone = w === 'neutral' ? '' : `${w} `;
    const people = [...new Set((o.people ?? []).filter((x) => inBankBeam(shape, x)).map((x) => x.name.trim()).filter(Boolean))];
    const pieces = (o.plan?.pieces ?? []).filter((x) => inBankBeam(shape, x)).map((x) => `the ${x.name.trim().replace(/^the\s+/i, '')}`);
    const hit = people.length ? (people.length <= 2 ? people.join(' and ') : 'the players') : pieces.length === 1 ? pieces[0] : null;
    const lamps = fx !== null ? `, the lamps in the ${THIRD_WORDS[frameThird(fx)]}` : '';
    if (b.from === 'top') return `a grid of stage lights straight overhead${lamps}, ${feel} ${tone}top light falling straight down onto ${hit ?? 'the stage'}, faint beams in the air`;
    if (b.from === 'back') {
        return hit ? `a row of stage lights hung high behind ${hit}${lamps}, ${q} ${tone}rim light on the edges, beams visible in the haze`
            : `a row of stage lights hung high at the back of the stage${lamps}, ${q} ${tone}rim light, beams visible in the haze`;
    }
    if (b.coloured) return `a bank of coloured stage lights hung high on the overhead grid, washing ${hit ?? 'the stage'} in ${gel} light from the front${lamps}, faint ${gel} beams in the air`;
    return `a bank of stage lights hung high on the overhead grid, angled down onto ${hit ?? 'the stage'} from the front${lamps}, ${feel} ${tone}light, faint beams in the air`;
}

/** lightWords' options: `plan` = the room; `mm` = the lens; `subject` = who the shot is on; `people` = where the
 *  people stand (what a lamp glows by, what a beam hits). */
export interface LightWordsOpts {
    plan?: FloorPlan; mm?: number | null; subject?: string | null;
    people?: readonly { name: string; x: number; y: number }[];
}

/** Blocking v2 (b): a ready-made light in words by how it SPREADS (owner: "not all lights direct the light in one
 *  direction"). around: "a warm soft table lamp glows on the side table, lighting everything around it" · down: "a
 *  warm soft overhead pendant lamp hangs above the dining table, a pool of light falls on it" · beam: "a warm hard
 *  desk lamp beam points at Elena" · outside (indoors, standing outside): "low warm golden sunlight comes through the
 *  tall window on the East side, from frame-right, long low shadows" — no window on its side = '' (nothing false).
 *  null = say it the old way (an old natural light standing inside, outdoors). UNPROVEN (model-dictionary). */
function spreadWords(light: RoomLight, p: LightPreset, o: LightWordsOpts & { dir: string; third: string | null }): string | null {
    const words = p.flicker && !/flicker|flash/i.test(p.words) ? `flickering ${p.words}` : p.words;
    const head = p.mass || p.plural ? words : `${/^[aeiou]/i.test(words) ? 'an' : 'a'} ${words}`;
    const many = !!p.plural;
    const v = (one: string, more: string) => (many ? more : one);
    const it = many ? 'them' : 'it';
    const plan = o.plan;
    const pieces = (plan?.pieces ?? []).map((x) => ({ name: `the ${x.name.trim().replace(/^the\s+/i, '')}`, x: x.x, y: x.y, piece: true, r: Math.max(x.w ?? 0.6, x.d ?? 0.6) / 2 }));
    const people = (o.people ?? []).map((x) => ({ ...x, piece: false, r: 0.3 }));
    const near = (maxM: number) => {
        let best: (typeof pieces)[number] | (typeof people)[number] | null = null, bestD = Infinity;
        for (const t of [...pieces, ...people]) {
            const d = Math.hypot(t.x - light.x, t.y - light.y);
            if (d <= maxM && d < bestD - 1e-9) { best = t; bestD = d; }
        }
        return best ? { ...best, d: bestD } : null;
    };
    switch (spreadOfLight(light)) {
        case 'around': {
            const t = near(2);
            const where = o.third ? `in the ${o.third}` : t ? `${t.piece && t.d <= t.r + 0.3 ? 'on' : 'by'} ${t.name}` : o.dir;
            return `${head} ${v('glows', 'glow')} ${where}, lighting everything around ${it}`;
        }
        case 'down': {
            const t = near(1.5);
            const inFrame = o.third ? ` in the ${o.third}` : '';
            if (p.mass) return `${head}${t ? ` onto ${t.name}` : ''}${inFrame}`;
            if (!t) return `${head} ${v('hangs', 'hang')} overhead${inFrame}, a pool of light falls below ${it}`;
            return `${head} ${v('hangs', 'hang')} above ${t.name}${inFrame}, a pool of light falls on ${t.piece ? 'it' : t.name}`;
        }
        case 'beam': {
            const a = light.aimDeg * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a);
            let hit: string | null = null, bestT = Infinity;
            for (const t of [...people, ...pieces]) {
                const dx = t.x - light.x, dy = t.y - light.y, along = dx * ux + dy * uy, across = Math.abs(-dx * uy + dy * ux);
                if (along > 0.1 && along <= 10 && across <= Math.max(0.75, t.r) && along < bestT - 1e-9) { hit = t.name; bestT = along; }
            }
            const from = o.third ? `, from the ${o.third}` : '';
            if (!hit) return p.mass || many ? `${head} ${v('shines', 'shine')} ${o.dir}` : `${head} beam shines ${o.dir}`;
            if (p.mass) return `${head} falls on ${hit}${from}`;
            return many ? `${head} point at ${hit}${from}` : `${head} beam points at ${hit}${from}`;
        }
        case 'outside': {
            if (!plan || !plan.walls.length || plan.setting === 'exterior' || light.windowId || !standsOutside(plan, light)) return null;
            const ws = windowsLitBy(plan, light);
            if (!ws.length) return '';
            const side = openingCompass(plan, ws[0]);
            const names = [...new Set(ws.map((w) => w.name.trim().replace(/^the\s+/i, '')))];
            const one = names.length === 1 ? (ws.length > 1 && !/s$/i.test(names[0]) ? `${names[0]}s` : names[0]) : names.join(' and the ');
            const shadows = p.quality === 'hard' ? (light.above ? ', short hard shadows' : ', long low shadows') : '';
            return `${head} comes through the ${one} on the ${side} side, ${o.dir}${shadows}`;
        }
    }
}

export interface FrameWordsInput {
    /** The shot row's size; undefined = no size yet. */
    framing?: Framing;
    angle?: string | null;
    lensMm?: number | null;
    /** Movement word saved on the shot (\"push-in\") when no move is drawn. */
    movement?: string | null;
    subject?: string | null;
    /** C18: the shot's object (Insert / Macro words name it), with its article. */
    object?: string | null;
    /** C18: the character in frame as written ("Maya"; Full words name them). Default: subject. */
    name?: string | null;
    /** C16b: background group names by Bible id (a group's area can be in frame / be where a move goes). */
    groupNames?: Readonly<Record<string, string>>;
    /** STEP 7: words for ONE frame of the shot (a picture): 'start' = the still (the first frame), 'end' = the
     *  last frame (kept for Muybridge). The move becomes "This is the first frame, before the camera …"; who is
     *  where is left to the staging (placementWords says it) — no "In frame:" line; walks say "then walks" /
     *  "has walked"; the lights are seen from that frame's camera. Absent = the Coverage page's words. */
    still?: 'start' | 'end';
}

/** The size lead of `shotFrameWords` ("Medium shot", "Wide shot") — the part a prompt that already
 *  names the size must not say twice. Same C18 fill as shotFrameWords, so the two always match. */
export function frameSizeLead(framing: Framing | undefined, fill: { name?: string | null; object?: string | null } = {}): string {
    // STEP 1: a shot with no size yet gets no made-up size — just "Shot".
    if (!framing) return 'Shot';
    const size = fillSizeWords(framing, { name: fill.name ?? null, object: fill.object ?? null });
    const sizeWords = size.words ?? `${sizeInfo(framing).label.toLowerCase()} shot`;
    return sizeWords.charAt(0).toUpperCase() + sizeWords.slice(1);
}

/** C16b → t_d80c22d5: lens words the 35 mm film way — "35mm wide-normal lens" (lens.ts lensKind, the same names
 *  as the camera card's Lens row). NOT yet a proven model-dictionary row; the mm number is what models read reliably. */
export function lensWords(mm: number): string {
    return `${Math.round(mm)}mm ${lensKind(mm)} lens`;
}

/** A person / group / piece named for the model: "the conductor" (the same lower-case form as the subject). */
const theName = (n: string) => `the ${n.trim().replace(/^the\s+/i, '').toLowerCase()}`;
/** A person stands ON a piece within this distance, BY it within NEAR. */
const ON_PIECE_M = 1.0;
const BY_PIECE_M = 2.5;
/** What a move goes toward = the nearest person / group / piece to where it ends up looking, within this. */
const TARGET_M = 2.0;

interface Thing { name: string; at: Point; kind: 'actor' | 'group' | 'piece' }

function thingsOf(cov: SceneCoverage, st: ShotStartState, groupNames: Readonly<Record<string, string>>): Thing[] {
    const out: Thing[] = st.actors.map((a) => ({ name: a.name, at: { x: a.start.x, y: a.start.y }, kind: 'actor' as const }));
    for (const [gid, area] of Object.entries(cov.groupAreas ?? {}).sort(([x], [y]) => (x < y ? -1 : 1))) {
        const n = groupNames[gid];
        if (!n || !area.points.length) continue;
        const c = area.points.reduce((s, p) => ({ x: s.x + p.x / area.points.length, y: s.y + p.y / area.points.length }), { x: 0, y: 0 });
        out.push({ name: n, at: c, kind: 'group' });
    }
    for (const p of [...(cov.floorPlan.pieces ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1))) out.push({ name: p.name, at: { x: p.x, y: p.y }, kind: 'piece' });
    return out;
}

/** "the conductor on the podium" / "the conductor by the podium" / "the podium". */
function thingWords(t: Thing, cov: SceneCoverage): string {
    if (t.kind !== 'actor') return theName(t.name);
    const pieces = [...(cov.floorPlan.pieces ?? [])].map((p) => ({ p, d: Math.hypot(p.x - t.at.x, p.y - t.at.y) })).sort((a, b) => a.d - b.d || (a.p.id < b.p.id ? -1 : 1));
    const near = pieces[0];
    if (near && near.d <= ON_PIECE_M) return `${theName(t.name)} on ${theName(near.p.name)}`;
    if (near && near.d <= BY_PIECE_M) return `${theName(t.name)} by ${theName(near.p.name)}`;
    return theName(t.name);
}

/** Step 5: pieces a person can be ON (any other: by it). */
const CAN_BE_ON = /^(?:bed|bunk|cot|mattress|hammock|sofa|couch|armchair|chair|throne|stool|bench|pew|booth|seat|banquette|stage|podium|platform|dais|altar|rug|mat|carpet|blanket|towel|step|stair|staircase|ladder|deck|dock|pier|bridge|swing|raft|boat)$/;
const canBeOn = (piece: { name: string }) => CAN_BE_ON.test(headNoun(piece.name));
/** Step 5: "by the window" / "at the door" = this close to it (metres). */
const AT_OPENING_M = 1.0;

/** STEP 4: a spot as a PLACE, for the AD and the walk words — never numbers:
 *  ON a piece → "the podium"; by a piece → "by the piano"; by another person → "by the horn section";
 *  else the part of the room: "the front left of the room", "the middle of the room" (back = top of the plan).
 *  cov-walks: the middle of a SIDE wall is named by the compass side the plan shows there, "the East side" — the
 *  word only NAMES a place (as the window's "on the East side"); a walk's way is always a frame word. */
/** `notActorId` = the person whose spot it is (Step 5): never named by another PERSON. */
export function placeWords(cov: SceneCoverage, p: Point, notActorId?: string): string {
    const near = <T,>(xs: readonly T[], at: (t: T) => Point, id: (t: T) => string) => xs
        .map((t) => ({ t, d: Math.hypot(at(t).x - p.x, at(t).y - p.y) }))
        .sort((a, b) => a.d - b.d || (id(a.t) < id(b.t) ? -1 : 1))[0] ?? null;
    const piece = near(cov.floorPlan.pieces ?? [], (x) => x, (x) => x.id);
    if (piece && piece.d <= ON_PIECE_M) return theName(piece.t.name);
    if (notActorId && cov.floorPlan.walls.length) {
        const plan = cov.floorPlan as FloorPlan;
        const o = near(plan.openings ?? [], (x) => openingMid(plan, x), (x) => x.id);
        if (o && o.d <= AT_OPENING_M) return `${openingKindWord(o.t.kind) === 'window' ? 'by' : 'at'} ${theName(o.t.name || openingKindWord(o.t.kind))}`;
    }
    if (piece && piece.d <= BY_PIECE_M) return `by ${theName(piece.t.name)}`;
    const person = notActorId ? null : near(Object.values(cov.actorPositions).filter((a) => Number.isFinite(a.x) && Number.isFinite(a.y)), (x) => x, (x) => x.id);
    if (person && person.d <= BY_PIECE_M) return `by ${theName(person.t.name)}`;
    if (!cov.floorPlan.walls.length) return 'that spot';
    const r = roomBounds(cov.floorPlan as FloorPlan);
    const fx = (p.x - r.minX) / Math.max(1e-6, r.maxX - r.minX), fy = (p.y - r.minY) / Math.max(1e-6, r.maxY - r.minY);
    const depth = fy < 1 / 3 ? 'back' : fy > 2 / 3 ? 'front' : 'middle';
    const side = fx < 1 / 3 ? 'left' : fx > 2 / 3 ? 'right' : '';
    if (depth === 'middle' && !side) return 'the middle of the room';
    if (depth === 'middle') return `the ${compassOfDeg(side === 'left' ? 180 : 0, northDegOf(cov.floorPlan))} side`;
    return `the ${depth}${side ? ` ${side}` : ''} of the room`;
}

/** STEP 4: "on the podium" / "by the piano" / "in the middle of the room" — where someone stands, for the AD
 *  (Step 5: "on" only where a person can be). */
export function atPlaceWords(cov: SceneCoverage, p: Point, actorId?: string): string {
    const w = placeWords(cov, p, actorId);
    if (actorId && (cov.floorPlan.pieces ?? []).some((x) => w === theName(x.name) && !canBeOn(x))) return `by ${w}`;
    return /^(?:by|at) /.test(w) || w === 'that spot' ? w : w.endsWith(' room') ? `in ${w}` : `on ${w}`;
}

/** A door / window this close (metres) is where a spot "just inside the door" is. */
export const DOOR_M = 1.5;
/** THE words of a saved spot (the tool's reply AND its Checked line): the piece they are on / at first ("on the bed, by
 *  the window"); "just inside the door" only when no piece is there; else the plan's place words. Never an empty name. */
export function standWords(cov: SceneCoverage, p: Point, actorId?: string): string {
    const plan = cov.floorPlan as FloorPlan;
    const o = plan.walls.length ? (plan.openings ?? []).map((x) => ({ x, d: Math.hypot(openingMid(plan, x).x - p.x, openingMid(plan, x).y - p.y) })).sort((a, b) => a.d - b.d || (a.x.id < b.x.id ? -1 : 1))[0] : undefined;
    const by = o && o.d <= DOOR_M ? theName(o.x.name || o.x.kind) : null;
    const under = (plan.pieces ?? []).find((x) => x.name.trim() && x.w !== undefined && x.d !== undefined && insidePiece(x, p));
    if (under) return `${actorId && !canBeOn(under) ? 'by' : 'on'} ${theName(under.name)}${by ? `, by ${by}` : ''}`;
    const at = atPlaceWords(cov, p, actorId);
    if (!by) return at;
    // an old piece with no size: "on" it by distance; a sized one: right against it
    if ((plan.pieces ?? []).some((x) => x.name.trim() && at === `on ${theName(x.name)}`)) return `${at}, by ${by}`;
    const against = (plan.pieces ?? []).find((x) => x.name.trim() && x.w !== undefined && x.d !== undefined && distToPiece(x, p) <= 0.35);
    return against ? `by ${theName(against.name)}, by ${by}` : `just inside ${by}`;
}

/** Step 5: how the script's lines have this person as the shot starts ("lies in the bed"), and only while their spot is
 *  still there — a hand move always wins. null = the lines say nothing that still holds. */
function stagedNow(cov: SceneCoverage, p: Point, actorId: string, lineId?: string): Pick<StagedAt, 'does' | 'place'> | null {
    const at = (lineId ? cov.ticks?.[lineId]?.[0] : undefined) ?? 0;
    let now = null as Pick<StagedAt, 'does' | 'place'> | null;
    for (const s of cov.scriptStaging ?? []) {
        if (s.who !== actorId || s.tick > at) continue;
        if (s.does === 'moves' || s.does === 'leaves' || s.does === 'enters' || (!s.does && !s.place)) now = null;
        else if (s.does !== 'stays' || s.place) now = { does: s.does, place: s.place ?? now?.place };
    }
    if (!now) return null;
    if (!now.place) return now;
    const plan = cov.floorPlan as FloorPlan, rel = now.place.relation, t = roomThing(plan, now.place.noun);
    const there = t?.pieces ? t.pieces.some((x) => (rel === 'in' || rel === 'on' || rel === 'under' ? insidePiece(x, p) : distToPiece(x, p) <= BY_PIECE_M / 2))
        : t?.opening ? Math.hypot(openingMid(plan, t.opening).x - p.x, openingMid(plan, t.opening).y - p.y) <= DOOR_M : !!t;
    return there ? now : null;
}

/** Step 5: the small word on a person's marker of the plan ("lying"), or null. */
export function postureLabel(cov: SceneCoverage, p: Point, actorId: string, lineId?: string): string | null {
    const does = stagedNow(cov, p, actorId, lineId)?.does;
    return (does && POSTURE[does]) ?? null;
}

/** Step 5: how and where a person is at a shot's start: "lies in the bed" · "stands on the rug, by the window". */
export function personWords(cov: SceneCoverage, p: Point, actorId: string, lineId?: string): string {
    const s = stagedNow(cov, p, actorId, lineId);
    const verb = s?.does === 'lies' || s?.does === 'sits' ? s.does : 'stands';
    return `${verb} ${s?.place && !roomThing(cov.floorPlan as FloorPlan, s.place.noun)?.floor ? placeWordsOf(s.place) : standWords(cov, p, actorId)}`;
}

/** STEP 4: a person's walk in a shot, in places: "walks from the podium to the piano". "by the piano" as an
 *  END reads "to the piano" (you walk TO a thing, and stop by it); as a START it stays "from by …" → "from beside …".
 *  cov-walks: + the walk's shape ("arcs from …", "zigzags from …"). Words stay PLACES (owner 10-29): never a
 *  frame left/right — that is the model's side, later. */
export function walkWords(cov: SceneCoverage, from: Point, to: Point, actorId?: string, opts: { path?: WalkShape } = {}): string {
    const a = placeWords(cov, from, actorId), b = placeWords(cov, to, actorId);
    const fromW = a.startsWith('by ') ? `beside ${a.slice(3)}` : a.replace(/^at /, '');
    const toW = b.replace(/^(?:by|at) /, '');
    if (fromW === toW || a === b) return `moves a few steps ${atPlaceWords(cov, from, actorId)}`;
    const verb = opts.path === 'curve' ? 'arcs' : opts.path === 'zigzag' ? 'zigzags' : 'walks';
    return `${verb} from ${fromW} to ${toW}`;
}

/** The walk words of one shot's walk (its start → its saved end + shape). THE one door: the model words, the
 *  diagram and the AD all read it. */
export function actorWalkWords(cov: SceneCoverage, a: Pick<DanceActor, 'id' | 'start' | 'end'>): string {
    if (!a.end) throw new Error('That character does not walk during this shot.');
    return walkWords(cov, a.start, a.end, a.id, { path: a.end.path });
}

/** "walks …" → "has walked …" (the last frame of a shot). */
export const walkedWords = (w: string): string =>
    `has ${w.replace(/^walks /, 'walked ').replace(/^moves /, 'moved ').replace(/^arcs /, 'arced ').replace(/^zigzags /, 'zigzagged ')}`;

/** Where a move goes: the person (first), group or piece nearest the point it ends up looking at. */
function moveTarget(things: Thing[], aim: Point): Thing | null {
    const rank = { actor: 0, group: 1, piece: 2 } as const;
    const hits = things.map((t) => ({ t, d: Math.hypot(t.at.x - aim.x, t.at.y - aim.y) })).filter((h) => h.d <= TARGET_M);
    hits.sort((a, b) => (a.d < 0.05 && b.d < 0.05 ? rank[a.t.kind] - rank[b.t.kind] : a.d - b.d || rank[a.t.kind] - rank[b.t.kind]));
    return hits[0]?.t ?? null;
}

/** 0..1 across the frame (0 = frame-left) from a pose + lens, or null outside the lens's view / behind. */
function frameXOf(pose: CameraPose, mm: number, p: Point): number | null {
    const off = wrapDeg(bearing(pose, p) - facingOf(pose));
    const half = horizontalFov(mm) / 2;
    if (Math.abs(off) > half || Math.hypot(p.x - pose.x, p.y - pose.y) < 0.3) return null;
    return 0.5 + Math.tan(off * Math.PI / 180) / (2 * Math.tan(half * Math.PI / 180));
}

/** cov-walks: a walk is in the shot when any part of it is in the lens — its start (camera at its start), its end
 *  (camera at its end), or a point along the way (a walk right across a wide shot starts and ends off-frame). */
function walkSeen(camStart: CameraPose, camEnd: CameraPose, mm: number, s: ActorSpot, e: ActorSpot): boolean {
    if (frameXOf(camStart, mm, s) !== null || frameXOf(camEnd, mm, e) !== null) return true;
    const c = e.path === 'curve' ? curveControl(s, e) : { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
    return [0.25, 0.5, 0.75].some((t) => {
        const u = 1 - t, p = { x: u * u * s.x + 2 * u * t * c.x + t * t * e.x, y: u * u * s.y + 2 * u * t * c.y + t * t * e.y };
        return frameXOf(camStart, mm, p) !== null || frameXOf(camEnd, mm, p) !== null;
    });
}

/** "In frame: the horn section in the left third of the frame, the conductor in the centre of the frame." — people and
 *  groups the camera sees when the shot starts, left to right (the proven placement words, THIRD_WORDS). */
function inFrameWords(things: Thing[], cam: DanceCamera, mm: number): string | null {
    const seen = things
        .filter((t) => t.kind !== 'piece')
        .map((t) => ({ t, x: frameXOf(cam.start, mm, t.at), d: Math.hypot(t.at.x - cam.start.x, t.at.y - cam.start.y) }))
        .filter((s): s is { t: Thing; x: number; d: number } => s.x !== null)
        .sort((a, b) => a.x - b.x || a.d - b.d);
    if (!seen.length) return null;
    return `In frame: ${seen.map((s) => `${theName(s.t.name)} in the ${THIRD_WORDS[frameThird(s.x)]}`).join(', ')}.`;
}

/** "Model gets:" — the plain frame words for one shot: size, angle, the move and where it goes, lens; then who is
 *  where in the frame; then the lights. Frame words only (model-dictionary.md) — never a compass word or metres. */
export function shotFrameWords(cov: SceneCoverage, lineId: string, scriptLineIds: readonly string[], shot: FrameWordsInput): string {
    const st = shotStartState(cov, lineId, scriptLineIds);
    const cam = st.cameras.find((c) => c.selected);
    const things = thingsOf(cov, st, shot.groupNames ?? {});
    const parts = [frameSizeLead(shot.framing, { name: shot.name ?? shot.subject ?? null, object: shot.object ?? null })];
    if (shot.angle && shot.angle !== 'eye-level' && shot.angle !== 'none') parts.push(`${shot.angle.replace(/-/g, ' ')} angle`);
    const subj = shot.subject ? `the ${shot.subject.replace(/^the\s+/i, '')}` : undefined;
    let frameMove = '';
    if (cam?.end && cam.path) {
        const t = moveTarget(things, cam.end.aim);
        const mw = `the camera ${moveWords({ start: cam.start, end: cam.end, path: cam.path, term: cam.term, vertical: cam.vertical }, subj, t ? thingWords(t, cov) : undefined)}`;
        if (shot.still) frameMove = shot.still === 'start' ? `This is the first frame, before ${mw}.` : `This is the last frame, after ${mw}.`;
        else parts.push(mw);
    } else if (shot.movement && shot.movement !== 'static') parts.push(`${shot.movement.replace(/-/g, ' ')}${subj ? ` on ${subj}` : ''}`);
    else if (subj) parts.push(`on ${subj}`);
    if (shot.lensMm) parts.push(lensWords(shot.lensMm));
    let text = `${parts.join(', ')}.`;
    if (frameMove) text += ` ${frameMove}`;
    if (cam && shot.still && !sizeInfo(shot.framing).needsObject) {
        // STEP 7: one frame — the walks only (who is where = the staging's words, not said twice)
        const mm = shot.lensMm ?? lensMm(cam.lens);
        const look = cam.end ?? cam.start;
        for (const a of [...st.actors, ...st.offSet]) {   // + whoever comes in during it
            if (!a.end || !walkSeen(cam.start, look, mm, a.start, a.end)) continue;
            const w = actorWalkWords(cov, a);
            const said = shot.still === 'start' ? `then ${w}` : walkedWords(w);
            text += ` ${theName(a.name).replace(/^./, (c) => c.toUpperCase())} ${said}.`;
        }
    } else if (cam && !sizeInfo(shot.framing).needsObject) {
        const seen = inFrameWords(things, cam, shot.lensMm ?? lensMm(cam.lens));
        if (seen) text += ` ${seen}`;
        // STEP 4: who walks during the shot, in places (seen at the start OR the end of the walk)
        const mm = shot.lensMm ?? lensMm(cam.lens);
        const look = cam.end ?? cam.start;
        for (const a of [...st.actors, ...st.offSet]) {   // + whoever comes in during it
            if (!a.end || !walkSeen(cam.start, look, mm, a.start, a.end)) continue;
            text += ` ${theName(a.name).replace(/^./, (c) => c.toUpperCase())} ${actorWalkWords(cov, a)}.`;
        }
    }
    if (cam) {
        const from = shot.still === 'end' ? cam.end ?? cam.start : cam.start;
        const people = st.actors.map((a) => ({ name: a.name.trim(), x: a.start.x, y: a.start.y }));
        const lw = lightsSentence(cov, st.lights, from, { plan: cov.floorPlan, mm: shot.lensMm ?? lensMm(cam.lens), subject: subj ?? null, people });
        if (lw) text += ` ${lw}`;
    }
    return text;
}

/** THE light sentence of one frame: every LIT light (Blocking v2 (a): an off light says nothing), by id, through
 *  lightWords, joined — "A warm soft table lamp glows …; a warm hard desk lamp beam …." '' = nothing lit. */
function lightsSentence(cov: SceneCoverage, lights: readonly RoomLight[] | undefined, from: CameraPose, opts: LightWordsOpts): string {
    const lit = [...(lights ?? [])].filter((l) => !l.off).sort((a, b) => (a.id < b.id ? -1 : 1));
    const lw = lit.map((l) => lightWords(l, from, { ...opts, plan: cov.floorPlan })).filter((w) => w);
    return lw.length ? `${lw.join('; ').replace(/^./, (c) => c.toUpperCase())}.` : '';
}

/** Lights belong to the ROOM, not the script (found live 10-29: a "no lines" shot lost its lights): the light
 *  sentence of a shot that is NOT on the script — the scene's lit lights seen from the shot's SAVED camera (its
 *  setup's spot + lens: the same camera the staging words use), the people at their saved spots. No walks, no
 *  camera move (those need the script order — never guess). No camera placed = '' (the honest empty). PURE. */
export function roomLightWords(cov: SceneCoverage, lineId: string, opts: { lensMm?: number | null; subject?: string | null } = {}): string {
    const line = lineOf(cov, lineId);
    const setup = cov.setups.find((s) => s.id === line.setupId);
    if (!setup || !hasSpot(setup)) return '';
    const people = Object.values(cov.actorPositions)
        .filter((a) => Number.isFinite(a.x) && Number.isFinite(a.y) && !!a.name?.trim())   // an old unnamed spot: never an empty name
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .map((a) => ({ name: a.name.trim(), x: a.x, y: a.y }));
    return lightsSentence(cov, cov.floorPlan.lights, poseOf(setup), { mm: opts.lensMm ?? lensMm(setup.lens), subject: opts.subject ?? null, people });
}

/** A new move for a shot (the menu's Path pick on a still camera): a straight/curve/zigzag move goes 40% of
 *  the way toward what it looks at (a push-in), a circle goes 60° around it, a turn pans 45°. Stays in the room. */
export function newCameraMove(start: CameraPose, path: PathShape, plan: FloorPlan): CameraMove {
    const rot = (p: Point, c: Point, deg: number): Point => {
        const a = deg * Math.PI / 180, dx = p.x - c.x, dy = p.y - c.y;
        return { x: r3(c.x + dx * Math.cos(a) - dy * Math.sin(a)), y: r3(c.y + dx * Math.sin(a) + dy * Math.cos(a)) };
    };
    const clamp = (p: Point): Point => {
        if (!plan.walls.length) return p;
        const r = roomBounds(plan);
        return { x: Math.min(r.maxX, Math.max(r.minX, p.x)), y: Math.min(r.maxY, Math.max(r.minY, p.y)) };
    };
    const s = roundPose(start);
    if (path === 'turn') return { start: s, end: { x: s.x, y: s.y, aim: rot(s.aim, s, 45) }, path };
    if (path === 'circle') return { start: s, end: { ...clamp(rot(s, s.aim, 60)), aim: { ...s.aim } }, path };
    const k = 0.4;
    return { start: s, end: { ...clamp({ x: r3(s.x + (s.aim.x - s.x) * k), y: r3(s.y + (s.aim.y - s.y) * k) }), aim: { ...s.aim } }, path };
}

/* ─── places in words (the AD says "from the front row to the podium") ─── */

export interface PlaceHit { point: Point; name: string; actorId?: string }

/** C16b: "where it is (now)", "from where it is", "starts where it is", "its current spot", "here" — the
 *  camera's OWN spot, not a place in the room. */
export function isHereWords(words: string): boolean {
    const w = String(words ?? '').trim().toLowerCase().replace(/[.!]+$/, '').replace(/^(from|starts?|starting)\s+(from\s+)?/, '');
    return /^(right\s+)?here$/.test(w)
        || /^where\s+(it|the camera|camera\s+\w+)\s+(is|stands|sits)(\s+(now|right now|already))?$/.test(w)
        || /^(its|the camera'?s|the)\s+(current|own|present)\s+(spot|place|position)$/.test(w)
        || /^(its|the)\s+(spot|place|position)\s+now$/.test(w);
}

/** How far inside a door / window a place "at the front door" stands (metres). */
const OPENING_IN_M = 0.8;
const INTO_ROOM: Readonly<Record<RoomOpening['side'], readonly [number, number]>> = { North: [0, 1], East: [-1, 0], South: [0, -1], West: [1, 0] };
const plainWords = (t: string) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const openingName = (o: RoomOpening) => plainWords(o.name).replace(/^the /, '');
const openingKindWord = (k: RoomOpening['kind']) => (k === 'big-window' ? 'window' : k);

/** The door / window / arch the words name: by its name ("the front door"; the longest name wins), else "door" /
 *  "window" / "arch" when the room has exactly one of that kind. null = the words name none. Several → a loud
 *  error (never a guess). ponytail: no compass words ("the east window") — windowFromWords does that for light. */
export function openingOfWords(plan: Pick<FloorPlan, 'openings'>, words: string): RoomOpening | null {
    const w = ` ${plainWords(words)} `;
    const list = plan.openings ?? [];
    const named = list.filter((o) => openingName(o) && w.includes(` ${openingName(o)} `));
    const longest = Math.max(0, ...named.map((o) => openingName(o).length));
    const best = named.filter((o) => openingName(o).length === longest);
    if (best.length === 1) return best[0];
    const kind = /\b(door|doorway)s?\b/.test(w) ? 'door' : /\bwindows?\b/.test(w) ? 'window' : /\b(arch|archway)\b/.test(w) ? 'arch' : null;
    const pool = best.length > 1 ? best : kind ? list.filter((o) => openingKindWord(o.kind) === kind) : [];
    if (pool.length === 1) return pool[0];
    if (pool.length > 1) throw new Error(`"${words}" could be ${pool.map((o) => `the ${o.name}`).join(' or ')} — say which.`);
    return null;
}

/** A place on the plan from plain words: a character or group by name, a light by name, "front" / "back" /
 *  "middle" of the room, or "x,y" in metres. "Where it is now" = `here` (the camera's own spot) — with no
 *  `here` that is a loud error, never a guess. Throws with the places it knows. Step 5: `mover` 'person' = a place FOR A
 *  PERSON: another person is never one (a camera, a light or a thing may go by them). */
export function placeOnPlan(cov: SceneCoverage, words: string, groupNames: Readonly<Record<string, string>> = {}, here?: PlaceHit, mover: 'camera' | 'person' = 'camera'): PlaceHit {
    if (isHereWords(words)) {
        if (!here) throw new Error('That camera has no spot on the floor plan yet, so "where it is now" is not a place. Say where it starts.');
        return here;
    }
    const w = String(words ?? '').trim().toLowerCase().replace(/^(on|at|by|to|toward|towards|from|in|under|behind|beside|near|next to)\s+/, '').replace(/^(the|a)\s+/, '');
    if (!w) throw new Error('Say a place (a character, the front, the back, the middle).');
    const xy = w.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (xy) return { point: { x: Number(xy[1]), y: Number(xy[2]) }, name: 'that spot' };
    const actors = Object.values(cov.actorPositions).sort((a, b) => (a.id < b.id ? -1 : 1));
    const places = [...(cov.floorPlan.pieces ?? []).map((p) => `the ${p.name}`), ...(cov.floorPlan.openings ?? []).map((o) => `the ${openingName(o)}`), ...Object.keys(cov.groupAreas ?? {}).map((g) => groupNames[g]).filter(Boolean), ...(cov.floorPlan.lights ?? []).map((l) => l.name), 'the front', 'the back', 'the middle', 'the North / East / South / West side'];
    const a = actors.find((x) => (mover === 'camera' ? w.includes(x.name.toLowerCase()) : namesIn(w, [x]).length > 0));
    if (a && mover === 'camera') return { point: { x: a.x, y: a.y }, name: a.name, actorId: a.id };
    for (const [gid, area] of Object.entries(cov.groupAreas ?? {}).sort(([x], [y]) => (x < y ? -1 : 1))) {
        const n = groupNames[gid];
        if (n && w.includes(n.toLowerCase())) {
            const c = area.points.reduce((s, p) => ({ x: s.x + p.x / area.points.length, y: s.y + p.y / area.points.length }), { x: 0, y: 0 });
            return { point: c, name: n };
        }
    }
    const piece = (cov.floorPlan.pieces ?? []).find((p) => w.includes(p.name.toLowerCase()));
    if (piece) return { point: { x: piece.x, y: piece.y }, name: `the ${piece.name}` };
    const light = (cov.floorPlan.lights ?? []).find((l) => w.includes(l.name.toLowerCase()));
    if (light) return { point: { x: light.x, y: light.y }, name: light.name };
    if (cov.floorPlan.walls.length) {
        // truth-checks: a named door / window is THAT opening (just inside it) — before "front" matches the front wall
        const door = openingOfWords(cov.floorPlan, w);
        if (door) {
            const m = openingMid(cov.floorPlan, door), [ix, iy] = INTO_ROOM[door.side];
            return { point: { x: r3(m.x + ix * OPENING_IN_M), y: r3(m.y + iy * OPENING_IN_M) }, name: `the ${openingName(door)}` };
        }
        if (a) throw new Error(`${a.name} is a person, not a place — a person is never put by another person. Places: ${places.join(', ')}.`);
        const r = roomBounds(cov.floorPlan as FloorPlan);
        const cx = (r.minX + r.maxX) / 2, inset = Math.min(1, (r.maxY - r.minY) / 6);
        // Back = wall 1 (top of the plan), front = wall 3 (bottom) — plan-words.ts.
        if (/\bfront\b/.test(w)) return { point: { x: cx, y: r.maxY - inset }, name: 'the front' };
        if (/\bback\b/.test(w)) return { point: { x: cx, y: r.minY + inset }, name: 'the back' };
        if (/\b(middle|centre|center)\b/.test(w)) return { point: { x: cx, y: (r.minY + r.maxY) / 2 }, name: 'the middle' };
        // cov-walks: "east", "the West side" — the middle of that side (as the plan shows its compass), 1 m in
        const compass = w.match(/^(north|east|south|west)(?:\s+(?:side|wall|end))?(?:\s+of the room)?$/);
        if (compass) {
            const want = compass[1][0].toUpperCase() + compass[1].slice(1);
            const cy = (r.minY + r.maxY) / 2, inX = Math.min(1, (r.maxX - r.minX) / 6);
            const spots: Point[] = [{ x: r.maxX - inX, y: cy }, { x: cx, y: r.maxY - inset }, { x: r.minX + inX, y: cy }, { x: cx, y: r.minY + inset }];
            const i = [0, 90, 180, 270].findIndex((deg) => compassOfDeg(deg, northDegOf(cov.floorPlan)) === want);
            if (i >= 0) return { point: spots[i], name: `the ${want} side` };
        }
    }
    if (a) throw new Error(`${a.name} is a person, not a place. Places: ${places.join(', ')}.`);
    const known = mover === 'person' ? places : [...actors.map((x) => x.name), ...places];
    throw new Error(`"${words}" is not a place on this floor plan. Places: ${known.join(', ')}.`);
}

/** A camera pose at `p` looking at `target`; a camera told to go TO a person stops short of them. */
export function poseToward(p: Point, target: Point, stopShortM = 0): CameraPose {
    const d = Math.hypot(target.x - p.x, target.y - p.y);
    if (d < 1e-6) return { x: p.x, y: p.y, aim: { x: p.x + 1, y: p.y } };
    const k = stopShortM > 0 ? Math.max(0, (d - stopShortM) / d) : 1;
    const at = stopShortM > 0 ? { x: p.x + (target.x - p.x) * k, y: p.y + (target.y - p.y) * k } : p;
    return { x: at.x, y: at.y, aim: { x: target.x, y: target.y } };
}
