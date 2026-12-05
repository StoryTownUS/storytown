/* ═══════════════════════════════════════════════════════════════
   previs-2c-steps (owner GO 2026-11-30) — THE actions for a person's STEPS in a shot and a shot's middle CAMERA KEYS.
   One function per action, every door calls it: the room's directing box (right-click at a scrubbed second), the lanes
   under the play bar (drag / right-click a block), 2D Blocking's box AND the AD (addPersonStep / removePersonStep /
   addCameraKey / removeCameraKey). Each change = ONE Ctrl+Z step (coverageStep), read back, loud in plain words.

     personStepsInShot      (read) a person's steps (saved, else derived from today's Action + walk) + "walks fast" ids
     shotStepLanes          (read) every person's steps + the camera keys of a shot (the lanes)
     addPersonStep          a step at a second (movement / walk to / face). At 0 s it CHANGES step 1 (as today).
     movePersonStep         drag a block: the step's new time (snapped 0.1 s). Step 1 stays at 0 s.
     changePersonStep       the box on a block: its movement / walk / facing
     removePersonStep       "Remove" on a block. Step 1 can be changed, not removed.
     addCameraKeyAt         a middle camera key at a second (plan pose + lens + height) — the room's K / the AD
     moveCameraKey / removeCameraKey
   Pure maths: lib/set3d/steps (data + ops), lib/set3d/previs (playing them: previsFrameAt).
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import type { SceneCoverage } from '@/lib/coverage/model';
import type { Point } from '@/lib/coverage/types';
import type { ActorSpot, CameraPose } from '@/lib/coverage/dance';
import type { WalkShape } from '@/lib/coverage/move-direction';
import { coverageStep } from '@/lib/undo/coverage-undo';
import { personBody } from '@/lib/set3d/bodies';
import { movementOf, STAND_MOVEMENT_ID, WALK_MOVEMENT_ID } from '@/lib/set3d/movements';
import { previsLengthOfRow } from '@/lib/shot-lengths';
import { fastStepIds, stepsEndSpot, stepsSpotAt, TRAVEL_SPEED_MPS } from '@/lib/set3d/previs';
import {
    checkSteps, endsSeated, personStepsOf, snapS, SIT_ENTER_ID, SIT_EXIT_ID, SIT_IDLE_ID, STEP_SNAP_S,
    type CameraKey, type PersonStep,
} from '@/lib/set3d/steps';
import { readSceneCoverage } from './coverage-actions';
import { personOfShot, shotStartOf } from './dance-actions';

/** What a step does: a movement, a walk to a floor spot (+ shape), a facing (plan degrees). */
export interface StepWhat { movementId?: string; walkTo?: Point | null; walkShape?: WalkShape; face?: number }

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
const newId = (p: string) => `${p}-${crypto.randomUUID().slice(0, 8)}`;

/** The shot's previs length (lib/shot-lengths previsLengthOfRow — the play bar's). */
export function shotLengthS(sceneId: string, lineId: string): number {
    const line = covOf(sceneId).lines.find((l) => l.id === lineId);
    if (!line) throw new Error('That shot is not on this scene\'s lined script.');
    const row = line.shotId ? project().shotRows.find((r) => r.id === line.shotId) : undefined;
    return previsLengthOfRow(row).seconds;
}

function personIn(sceneId: string, lineId: string, personId: string) {
    const a = personOfShot(sceneId, lineId, personId);
    if (!a) throw new Error('That character is not in the scene when this shot starts.');
    const cov = covOf(sceneId);
    return {
        a, cov, T: shotLengthS(sceneId, lineId), h: personBody(project().bibleEntities.find((e) => e.id === personId)).heightM,
        steps: personStepsOf(cov, lineId, personId, a.end), saved: !!cov.actorSteps?.[lineId]?.[personId]?.length,
    };
}

/** (read) A person's steps in a shot + which walks are too fast for their time (they still arrive). */
export function personStepsInShot(sceneId: string, lineId: string, personId: string): { steps: PersonStep[]; lengthS: number; fast: string[] } {
    const { a, T, h, steps } = personIn(sceneId, lineId, personId);
    return { steps, lengthS: T, fast: fastStepIds(a.start, steps, T, h) };
}

/** (read) The lanes: every person of the shot with their steps, and the camera's middle keys. */
export function shotStepLanes(sceneId: string, lineId: string): { lengthS: number; people: { id: string; name: string; steps: PersonStep[]; fast: string[] }[]; cameraKeys: CameraKey[] } {
    const T = shotLengthS(sceneId, lineId);
    const people = [...shotStartOf(sceneId, lineId).actors, ...shotStartOf(sceneId, lineId).offSet.filter((o) => o.end)].map((a) => ({ id: a.id, name: a.name, ...personStepsInShot(sceneId, lineId, a.id) }));
    return { lengthS: T, people, cameraKeys: covOf(sceneId).cameraKeys?.[lineId] ?? [] };
}

/** Save a person's steps INSIDE a step (no undo of its own): + their final spot (the 2D's walk end, continuity) +
 *  step 1's movement as their Action. Reads back (ids + times). Used by dance-actions' Action / walk doors too. */
export function saveStepsInside(sceneId: string, lineId: string, personId: string, steps: PersonStep[]): PersonStep[] {
    const { a, T, h } = personIn(sceneId, lineId, personId);
    const ok = checkSteps(steps, T);
    const walks = ok.filter((s) => s.walkTo);
    const last = walks[walks.length - 1];
    const fin = last ? { ...stepsEndSpot(a.start, ok, T, h), ...(last.walkShape ? { path: last.walkShape } : {}) } : null;
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const finalSpot: ActorSpot | null = fin ? { ...fin, x: r3(fin.x), y: r3(fin.y), facingDeg: r3(fin.facingDeg) } : null;
    useProjectStore.getState().setCoverageActorSteps(sceneId, lineId, personId, ok, T, finalSpot);
    const got = covOf(sceneId).actorSteps?.[lineId]?.[personId] ?? [];
    if (got.map((s) => `${s.id}@${s.atS}:${s.movementId}`).join() !== ok.map((s) => `${s.id}@${s.atS}:${s.movementId}`).join()) throw new Error('The character\'s steps did not save.');
    return got;
}

/** True when a person's steps in a shot are saved as a list (not derived). */
export function hasSavedSteps(sceneId: string, lineId: string, personId: string): boolean {
    return !!readSceneCoverage(sceneId)?.actorSteps?.[lineId]?.[personId]?.length;
}

/** The step a `what` makes of `base` (a movement that doesn't travel drops a later step's walk). */
function merged(base: PersonStep, what: StepWhat, keepWalk: boolean): PersonStep {
    if (what.movementId !== undefined && !movementOf(what.movementId)) throw new Error(`"${what.movementId}" is not a movement in the library.`);
    const out: PersonStep = { ...base, ...(what.movementId ? { movementId: what.movementId } : {}) };
    if (what.face !== undefined) {
        if (!Number.isFinite(what.face)) throw new Error('Facing needs a direction in degrees.');
        out.face = ((what.face % 360) + 360) % 360;
    }
    if (what.walkTo) {
        out.walkTo = { x: Math.round(what.walkTo.x * 1000) / 1000, y: Math.round(what.walkTo.y * 1000) / 1000 };
        if (what.walkShape && what.walkShape !== 'straight') out.walkShape = what.walkShape; else delete out.walkShape;
        if (!what.movementId && !TRAVEL_SPEED_MPS[out.movementId] && base.atS > 0) out.movementId = WALK_MOVEMENT_ID;
    } else if (what.walkTo === null || (what.movementId && !TRAVEL_SPEED_MPS[what.movementId] && !keepWalk)) {
        delete out.walkTo; delete out.walkShape;
    }
    return out;
}

/** What a new step does when only a walk / facing was said: walk = Walk; facing = keep doing what they do (a one-off
 *  becomes its resting loop: Sit down → Sitting, Stand up / a walk → Stand). */
function restingAfter(movementId: string, walking: boolean): string {
    if (walking) return STAND_MOVEMENT_ID;
    if (movementId === SIT_ENTER_ID) return SIT_IDLE_ID;
    if (movementId === SIT_EXIT_ID) return STAND_MOVEMENT_ID;
    if (endsSeated(movementId)) return movementId;
    return movementOf(movementId)?.loops ? movementId : STAND_MOVEMENT_ID;
}

/** A step at `atS` seconds: a movement, a walk to a floor spot, and/or a facing. At 0 s it CHANGES step 1 (as today);
 *  a step already at that second is changed. ONE Ctrl+Z step. Returns the saved step. */
export function addPersonStep(sceneId: string, lineId: string, personId: string, atS: number, what: StepWhat): PersonStep {
    if (!Number.isFinite(atS)) throw new Error('Say when, in seconds into the shot.');
    if (!what.movementId && !what.walkTo && what.face === undefined) throw new Error('Say what they do — an action, a walk to a spot, or which way they face.');
    return coverageStep('Add a step for a character', () => {
        const { steps, T } = personIn(sceneId, lineId, personId);
        const t = Math.max(0, Math.min(T, snapS(atS)));
        if (t < STEP_SNAP_S / 2) return changeFirst(sceneId, lineId, personId, what);
        const same = steps.find((s) => Math.abs(s.atS - t) < 1e-6);
        if (same) return changeInside(sceneId, lineId, personId, same.id, what);
        const before = [...steps].reverse().find((s) => s.atS < t)!;
        const base: PersonStep = { id: newId('step'), atS: t, movementId: what.walkTo && !what.movementId ? WALK_MOVEMENT_ID : restingAfter(before.movementId, !!before.walkTo) };
        const step = merged(base, what, false);
        const got = saveStepsInside(sceneId, lineId, personId, [...steps, step]);
        return got.find((s) => s.id === step.id)!;
    });
}

/** Step 1 changed (at 0 s): with no saved list, today's own doors (the Action row / the walk end) so old data keeps
 *  its shape; else the list's first step. Inside a step. */
function changeFirst(sceneId: string, lineId: string, personId: string, what: StepWhat): PersonStep {
    const { saved, steps } = personIn(sceneId, lineId, personId);
    if (!saved && what.face === undefined) {
        if (what.movementId) useProjectStore.getState().setCoverageActorAction(sceneId, lineId, personId, what.movementId);
        if (what.walkTo !== undefined) {
            const a = personOfShot(sceneId, lineId, personId)!;
            const to = what.walkTo;
            useProjectStore.getState().setCoverageActorMove(sceneId, lineId, personId, to ? {
                x: to.x, y: to.y, facingDeg: Math.atan2(to.y - a.start.y, to.x - a.start.x) * 180 / Math.PI, ...(what.walkShape && what.walkShape !== 'straight' ? { path: what.walkShape } : {}),
            } : null);
        }
        const now = personIn(sceneId, lineId, personId).steps[0];
        if (what.movementId && now.movementId !== what.movementId) throw new Error('The character\'s action did not save.');
        return now;
    }
    return changeInside(sceneId, lineId, personId, steps[0].id, what, true);
}

function changeInside(sceneId: string, lineId: string, personId: string, stepId: string, what: StepWhat, first = false): PersonStep {
    const { steps } = personIn(sceneId, lineId, personId);
    const i = steps.findIndex((s) => s.id === stepId);
    if (i < 0) throw new Error('That step is not in this character\'s list any more.');
    const next = steps.map((s, k) => (k === i ? merged(s, what, first || k === 0) : s));
    return saveStepsInside(sceneId, lineId, personId, next).find((s) => s.id === stepId)!;
}

/** The box on a block: its movement / walk / facing. ONE Ctrl+Z step. */
export function changePersonStep(sceneId: string, lineId: string, personId: string, stepId: string, what: StepWhat): PersonStep {
    return coverageStep('Change a character\'s step', () => {
        const first = personIn(sceneId, lineId, personId).steps[0];
        return first.id === stepId ? changeFirst(sceneId, lineId, personId, what) : changeInside(sceneId, lineId, personId, stepId, what);
    });
}

/** Drag a block: the step's new time (snapped 0.1 s, inside the shot). Step 1 stays at 0 s. ONE Ctrl+Z step. */
export function movePersonStep(sceneId: string, lineId: string, personId: string, stepId: string, atS: number): PersonStep {
    if (!Number.isFinite(atS)) throw new Error('A step needs a time in seconds.');
    return coverageStep('Move a character\'s step in time', () => {
        const { steps, T } = personIn(sceneId, lineId, personId);
        const i = steps.findIndex((s) => s.id === stepId);
        if (i < 0) throw new Error('That step is not in this character\'s list any more.');
        if (i === 0) throw new Error('The first step is what they do from the start — it stays at 0 s.');
        const t = Math.max(STEP_SNAP_S, Math.min(T, snapS(atS)));
        if (steps.some((s) => s.id !== stepId && Math.abs(s.atS - t) < 1e-6)) throw new Error(`Another step is already at ${t.toFixed(1)} s.`);
        return saveStepsInside(sceneId, lineId, personId, steps.map((s) => (s.id === stepId ? { ...s, atS: t } : s))).find((s) => s.id === stepId)!;
    });
}

/** "Remove" on a block. Step 1 can be changed, not removed. ONE Ctrl+Z step. */
export function removePersonStep(sceneId: string, lineId: string, personId: string, stepId: string): void {
    coverageStep('Remove a character\'s step', () => {
        const { steps } = personIn(sceneId, lineId, personId);
        const i = steps.findIndex((s) => s.id === stepId);
        if (i < 0) throw new Error('That step is not in this character\'s list any more.');
        if (i === 0) throw new Error('The first step is what they do from the start — change it instead of removing it.');
        saveStepsInside(sceneId, lineId, personId, steps.filter((s) => s.id !== stepId));
        if (covOf(sceneId).actorSteps?.[lineId]?.[personId]?.some((s) => s.id === stepId)) throw new Error('The step was not removed.');
    });
}

/** The step a lane block / the AD names: its id, or its time ("2", "2 s", "2.0"). */
export function stepIdOf(sceneId: string, lineId: string, personId: string, ref: string): string {
    const { steps } = personIn(sceneId, lineId, personId);
    const want = String(ref ?? '').trim();
    if (steps.some((s) => s.id === want)) return want;
    const t = parseFloat(want);
    const hit = Number.isFinite(t) ? steps.find((s) => Math.abs(s.atS - snapS(t)) < 1e-6) : undefined;
    if (!hit) throw new Error(`No step of theirs starts at "${want}" — their steps start at ${steps.map((s) => `${s.atS.toFixed(1)} s`).join(', ')}.`);
    return hit.id;
}

/* ─── camera keys ─── */

function saveKeys(sceneId: string, lineId: string, keys: CameraKey[]): CameraKey[] {
    useProjectStore.getState().setCoverageCameraKeys(sceneId, lineId, keys, shotLengthS(sceneId, lineId));
    const got = covOf(sceneId).cameraKeys?.[lineId] ?? [];
    if (got.map((k) => k.id).sort().join() !== keys.map((k) => k.id).sort().join()) throw new Error('The camera keys did not save.');
    return got;
}

/** A middle camera key at `atS` (strictly inside the shot): where it stands + looks (plan), lens, height. A key already
 *  at that second is replaced. ONE Ctrl+Z step. */
export function addCameraKeyAt(sceneId: string, lineId: string, atS: number, key: { pose: CameraPose; lensMm: number; heightM: number }): CameraKey {
    return coverageStep('Add a camera key', () => {
        const T = shotLengthS(sceneId, lineId);
        const t = snapS(atS);
        if (!(t > 0 && t < T)) throw new Error(`A camera key goes between the start and the end (0.1–${(T - 0.1).toFixed(1)} s) — Set start (1) / Set end (2) are the ends.`);
        const keys = (covOf(sceneId).cameraKeys?.[lineId] ?? []).filter((k) => Math.abs(k.atS - t) > 1e-6);
        const k: CameraKey = { id: newId('ckey'), atS: t, ...key };
        return saveKeys(sceneId, lineId, [...keys, k]).find((x) => x.id === k.id)!;
    });
}

/** Drag a camera block: its new time. ONE Ctrl+Z step. */
export function moveCameraKey(sceneId: string, lineId: string, keyId: string, atS: number): CameraKey {
    return coverageStep('Move a camera key in time', () => {
        const keys = covOf(sceneId).cameraKeys?.[lineId] ?? [];
        if (!keys.some((k) => k.id === keyId)) throw new Error('That camera key is not there any more.');
        const t = snapS(atS);
        if (keys.some((k) => k.id !== keyId && Math.abs(k.atS - t) < 1e-6)) throw new Error(`Another camera key is already at ${t.toFixed(1)} s.`);
        return saveKeys(sceneId, lineId, keys.map((k) => (k.id === keyId ? { ...k, atS: t } : k))).find((k) => k.id === keyId)!;
    });
}

/** Remove a camera key. ONE Ctrl+Z step. */
export function removeCameraKey(sceneId: string, lineId: string, keyId: string): void {
    coverageStep('Remove a camera key', () => {
        const keys = covOf(sceneId).cameraKeys?.[lineId] ?? [];
        if (!keys.some((k) => k.id === keyId)) throw new Error('That camera key is not there any more.');
        saveKeys(sceneId, lineId, keys.filter((k) => k.id !== keyId));
    });
}

/** The camera key a block / the AD names: its id or its time. */
export function cameraKeyIdOf(sceneId: string, lineId: string, ref: string): string {
    const keys = covOf(sceneId).cameraKeys?.[lineId] ?? [];
    const want = String(ref ?? '').trim();
    if (keys.some((k) => k.id === want)) return want;
    const t = parseFloat(want);
    const hit = Number.isFinite(t) ? keys.find((k) => Math.abs(k.atS - snapS(t)) < 1e-6) : undefined;
    if (!hit) throw new Error(keys.length ? `No camera key at "${want}" — the keys are at ${keys.map((k) => `${k.atS.toFixed(1)} s`).join(', ')}.` : 'This shot has no middle camera keys.');
    return hit.id;
}


/** The walk-end doors (2D faint-copy drag, Alt-drag in the room, "Stays put", the AD's walk tools) on a person whose
 *  steps are a saved list: `to` moves their LAST walk's end (none yet = a walk step 1 s after their last step);
 *  null = no walks (step 1 keeps its Action, later walk steps go). Inside a step. */
export function walkEndOfSteps(sceneId: string, lineId: string, personId: string, to: ActorSpot | null): void {
    const { steps, T } = personIn(sceneId, lineId, personId);
    if (to === null) {
        saveStepsInside(sceneId, lineId, personId, steps.filter((s, i) => i === 0 || !s.walkTo).map(({ walkTo: _w, walkShape: _s, ...s }) => s));
        return;
    }
    const lastWalk = [...steps].reverse().find((s) => s.walkTo);
    const what: StepWhat = { walkTo: { x: to.x, y: to.y }, ...(to.path ? { walkShape: to.path } : { walkShape: 'straight' }), face: to.facingDeg };
    if (lastWalk) { saveStepsInside(sceneId, lineId, personId, steps.map((s) => (s.id === lastWalk.id ? merged(s, what, true) : s))); return; }
    const t = Math.min(T, snapS(steps[steps.length - 1].atS + 1));
    if (t <= steps[steps.length - 1].atS) throw new Error('Their last step is at the very end of the shot — move it earlier first, then add the walk.');
    saveStepsInside(sceneId, lineId, personId, [...steps, merged({ id: newId('step'), atS: t, movementId: WALK_MOVEMENT_ID }, what, true)]);
}

/** 2D Blocking's directing box (it has no clock): a step 1 s after the person's last step (addPersonStep). ONE Ctrl+Z. */
export function addPersonStepAtEnd(sceneId: string, lineId: string, personId: string, what: StepWhat): PersonStep {
    const { steps, T } = personIn(sceneId, lineId, personId);
    const last = steps[steps.length - 1].atS;
    const t = Math.min(T - STEP_SNAP_S, snapS(last + 1));
    if (t <= last) throw new Error('Their last step is at the very end of the shot — drag it earlier in the room\'s lanes, or make the shot longer.');
    return addPersonStep(sceneId, lineId, personId, t, what);
}

/** (read) Where a person stands + faces at `atS` in the shot, by their steps (plan metres / degrees). */
export function personSpotAt(sceneId: string, lineId: string, personId: string, atS: number): ActorSpot {
    const { a, T, h, steps } = personIn(sceneId, lineId, personId);
    return stepsSpotAt(a.start, steps, atS, T, h);
}
