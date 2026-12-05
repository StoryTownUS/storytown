/* ═══════════════════════════════════════════════════════════════
   previs-2c-steps (owner GO 2026-11-30) — "these actions add up: someone sits, at a certain time stands up, a certain
   time later walks — all these are keyframes." PURE data + ops (no three.js, no store):

     PersonStep         one step of one person in one shot { id, atS, movementId, walkTo?, walkShape?, face? }
     CameraKey          a middle camera key { id, atS, pose (plan), lensMm, heightM } between the move's START and END
     personStepsOf      a person's steps: the saved list, else DERIVED from today's data (step 1 at 0 s = their Action,
                        + their walk end — exactly what Play did before 2c)
     setPersonStepsOp   save a list (validated, sorted by time) + keep actorActions (step 1) / actorMoves (final spot) in
                        step, so the 2D Blocking and continuity into the next shot stay true
     setCameraKeysOp    save a shot's middle camera keys
   Play / Print = lib/set3d/previs previsFrameAt (personStepAt, camera through the keys).
   ═══════════════════════════════════════════════════════════════ */

import type { SceneCoverage } from '@/lib/coverage/model';
import type { Point } from '@/lib/coverage/types';
import type { ActorSpot, CameraPose } from '@/lib/coverage/dance';
import type { WalkShape } from '@/lib/coverage/move-direction';
import { movementOf, personMovement } from './movements';

export interface PersonStep {
    /** Identity (never the list position). The derived first step is `FIRST_STEP_ID`. */
    id: string;
    /** Seconds into the shot this step starts (the first step is always 0). */
    atS: number;
    /** What they do (lib/set3d/movements id). A walk step's clip (a clip that doesn't travel → Walk). */
    movementId: string;
    /** A walk step: where they walk to (plan metres), from where the step before left them. */
    walkTo?: Point;
    /** The walk's shape (the 2D's straight / curve / zigzag); absent = straight. */
    walkShape?: WalkShape;
    /** Plan facing (degrees) they end this step on. Absent = keep facing (a walk: along the path). */
    face?: number;
}

export interface CameraKey {
    id: string;
    /** Seconds into the shot (strictly between 0 and the shot's end: START / END are the move's own keys). */
    atS: number;
    /** Where the camera stands + looks (plan metres, like the move's START / END). */
    pose: CameraPose;
    lensMm: number;
    heightM: number;
}

export const FIRST_STEP_ID = 'step-1';
/** A dragged step / key snaps to this (seconds). */
export const STEP_SNAP_S = 0.1;
/** Clips crossfade this long when one step's clip gives way to the next (AnimationMixer weights). */
export const STEP_FADE_S = 0.25;
/** Plain warning on a walk that can't be walked at a normal pace in its time. */
export const WALKS_FAST_WORDS = 'Walks fast — give it more time';

/** Sitting clips (lib/set3d/movements ids) and their lengths in the file (s) — measured from
 *  public/motion/quaternius-ual-standard.glb; the lock test measures them again. */
export const SIT_ENTER_ID = 'ual:Sitting_Enter';
export const SIT_EXIT_ID = 'ual:Sitting_Exit';
export const SIT_IDLE_ID = 'ual:Sitting_Idle_Loop';
export const CLIP_LENGTH_S: Readonly<Record<string, number>> = { [SIT_ENTER_ID]: 1.3, [SIT_EXIT_ID]: 1.033 };
/** Movements that leave the person seated. */
const SEATED = new Set([SIT_ENTER_ID, SIT_IDLE_ID, 'ual:Sitting_Talking_Loop']);
export const endsSeated = (movementId: string) => SEATED.has(movementId);

export const snapS = (s: number) => Math.round(s / STEP_SNAP_S) * STEP_SNAP_S;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** A person's steps in a shot: the saved list, else derived from today's data — step 1 at 0 s = their Action (the
 *  automatic default when none), and their walk end (`end` = shotStartState's actor end) as that step's walk. */
export function personStepsOf(cov: SceneCoverage, lineId: string, actorId: string, end?: ActorSpot): PersonStep[] {
    const saved = cov.actorSteps?.[lineId]?.[actorId];
    if (saved?.length) return saved;
    const action = personMovement(cov.actorActions?.[lineId]?.[actorId], !!end);
    return [{
        id: FIRST_STEP_ID, atS: 0, movementId: action.id,
        ...(end ? { walkTo: { x: end.x, y: end.y }, face: end.facingDeg, ...(end.path ? { walkShape: end.path } : {}) } : {}),
    }];
}

/** A list made safe to save: sorted by time, the first at 0, times snapped, ids unique, movements real. Loud. */
export function checkSteps(steps: readonly PersonStep[], lengthS: number): PersonStep[] {
    if (!steps.length) throw new Error('A person needs at least one step (what they do at the start).');
    const ids = new Set<string>();
    const out = steps.map((s) => {
        if (!s.id || ids.has(s.id)) throw new Error('Two steps have the same id.');
        ids.add(s.id);
        if (!movementOf(s.movementId)) throw new Error(`"${s.movementId}" is not a movement in the library.`);
        if (!Number.isFinite(s.atS)) throw new Error('A step needs a time in seconds.');
        if (s.walkTo && !(Number.isFinite(s.walkTo.x) && Number.isFinite(s.walkTo.y))) throw new Error('A walk step needs a spot on the floor.');
        return { ...s, atS: r3(Math.max(0, Math.min(lengthS, snapS(s.atS)))) };
    }).sort((a, b) => a.atS - b.atS || (a.id < b.id ? -1 : 1));
    if (out[0].atS !== 0) out[0] = { ...out[0], atS: 0 };
    for (let i = 1; i < out.length; i++) if (out[i].atS === 0) throw new Error('Only the first step starts at 0 s — give it a later time.');
    return out;
}

/** Save a person's steps (null = back to the derived list) + keep the other readers true in the same op:
 *  actorActions = step 1's movement; actorMoves = `finalSpot` (where the last walk leaves them; null = no walk). */
export function setPersonStepsOp(
    cov: SceneCoverage, lineId: string, actorId: string, steps: readonly PersonStep[] | null, lengthS: number, finalSpot: ActorSpot | null,
): SceneCoverage {
    if (!cov.lines.some((l) => l.id === lineId)) throw new Error('That shot is not on this scene\'s lined script.');
    if (!cov.actorPositions[actorId]) throw new Error('That character has no spot in this scene yet.');
    const mine = { ...(cov.actorSteps?.[lineId] ?? {}) };
    const acts = { ...(cov.actorActions?.[lineId] ?? {}) };
    const moves = { ...(cov.actorMoves?.[lineId] ?? {}) };
    if (steps === null) delete mine[actorId];
    else {
        const ok = checkSteps(steps, lengthS);
        mine[actorId] = ok;
        acts[actorId] = ok[0].movementId;
        if (finalSpot) moves[actorId] = finalSpot; else delete moves[actorId];
    }
    const put = <T,>(all: Record<string, Record<string, T>> | undefined, rec: Record<string, T>) => {
        const o = { ...(all ?? {}) };
        if (Object.keys(rec).length) o[lineId] = rec; else delete o[lineId];
        return o;
    };
    return { ...cov, actorSteps: put(cov.actorSteps, mine), actorActions: put(cov.actorActions, acts), actorMoves: put(cov.actorMoves, moves) };
}

/** Save a shot's middle camera keys (empty = none), sorted, inside (0, length). Loud. */
export function setCameraKeysOp(cov: SceneCoverage, lineId: string, keys: readonly CameraKey[], lengthS: number): SceneCoverage {
    if (!cov.lines.some((l) => l.id === lineId)) throw new Error('That shot is not on this scene\'s lined script.');
    const ids = new Set<string>();
    const ok = keys.map((k) => {
        if (!k.id || ids.has(k.id)) throw new Error('Two camera keys have the same id.');
        ids.add(k.id);
        const t = r3(snapS(k.atS));
        if (!(t > 0 && t < lengthS)) throw new Error(`A camera key goes between the start and the end (0–${lengthS.toFixed(1)} s) — Set start (1) / Set end (2) are the ends.`);
        if (![k.pose?.x, k.pose?.y, k.pose?.aim?.x, k.pose?.aim?.y, k.lensMm, k.heightM].every(Number.isFinite)) throw new Error('A camera key needs a spot, an aim, a lens and a height.');
        return { ...k, atS: t };
    }).sort((a, b) => a.atS - b.atS || (a.id < b.id ? -1 : 1));
    const all = { ...(cov.cameraKeys ?? {}) };
    if (ok.length) all[lineId] = ok; else delete all[lineId];
    return { ...cov, cameraKeys: all };
}
