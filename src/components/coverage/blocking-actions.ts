/* ═══════════════════════════════════════════════════════════════
   t_6ab5a36b — Blocking v2's light and person gestures as page actions (two doors, one function).
   The diagram (BlockingDiagram.tsx: drag, right-click menu, settings card, keys) and the AD tools
   (ad-coverage-tools.ts) do the SAME edit: the pure step in lib/coverage/blocking-edits.ts, saved through the
   SAME dance-actions / coverage-actions / sequence-actions function the diagram's props call
   (placeLight, removeLight, addLibraryLight, turnActor, setShotActorStart, setShotActorMove).
   Every change = ONE Ctrl+Z step; each throws in plain words when it can't do the job.
   ═══════════════════════════════════════════════════════════════ */

import type { Point, RoomLight, FloorPlan, ActorSpot, WalkShape, DanceActor } from '@/lib/coverage';
import { clampToRoom, duplicateLight, lightPreset } from '@/lib/coverage';
import type { CompassSide } from '@/lib/coverage/compass';
import {
    actorStartDoor, faceDegOf, faceEachOtherDeg, lightAfterDrag, lightByName, lightHung, lightOnSide, lightRenamed,
    lightSwitched, lightWarmed,
} from '@/lib/coverage/blocking-edits';
import { spreadOfLight } from '@/lib/coverage/light-library';
import { coverageStep } from '@/lib/undo/coverage-undo';
import { readSceneCoverage, turnActor } from './coverage-actions';
import { addLibraryLight, placeLight, removeLight, setShotActorMove, shotStartOf } from './dance-actions';
import { setShotActorStart } from './sequence-actions';

function planOf(sceneId: string): FloorPlan {
    const c = readSceneCoverage(sceneId);
    if (!c) throw new Error('This scene has no lined script yet.');
    return c.floorPlan as FloorPlan;
}

/** A light of the scene's room by its name ("the desk lamp"), its ready-made light or its id. Loud. */
export function lightOf(sceneId: string, words: string): RoomLight {
    return lightByName(planOf(sceneId), words);
}

function lightById(sceneId: string, lightId: string): RoomLight {
    const l = (planOf(sceneId).lights ?? []).find((x) => x.id === lightId);
    if (!l) throw new Error('That light is not in this room any more.');
    return l;
}

/** Drag a light's body (an outside light slides round the ring). Loud when it would not move. */
export function moveLight(sceneId: string, lightId: string, at: Point): RoomLight {
    const l = lightById(sceneId, lightId);
    const next = lightAfterDrag(l, 'light', at, planOf(sceneId), { loud: true });
    if (!next) throw new Error(`The ${l.name} is already there.`);
    return placeLight(sceneId, next);
}

/** An outside light (sun, moon, sky) comes "from the West": round the ring to that side, opposite its window. */
export function moveLightToSide(sceneId: string, lightId: string, side: CompassSide): RoomLight {
    return placeLight(sceneId, lightOnSide(planOf(sceneId), lightById(sceneId, lightId), side));
}

/** Drag a beam's aim: it now shines toward `at`. Loud for a light that spreads all round (no beam to turn). */
export function aimLight(sceneId: string, lightId: string, at: Point): RoomLight {
    const l = lightById(sceneId, lightId);
    if (spreadOfLight(l) !== 'beam') throw new Error(`The ${l.name} shines all round — it has no beam to aim. Move it instead.`);
    const next = lightAfterDrag(l, 'lightAim', at, planOf(sceneId));
    if (!next) throw new Error(`The ${l.name} already shines that way.`);
    return placeLight(sceneId, next);
}

/** The menu's / card's On-Off. on left out = the other way. */
export const switchLight = (sceneId: string, lightId: string, on?: boolean): RoomLight =>
    placeLight(sceneId, lightSwitched(lightById(sceneId, lightId), on));

export const setLightWarmth = (sceneId: string, lightId: string, warmth: NonNullable<RoomLight['warmth']>): RoomLight =>
    placeLight(sceneId, lightWarmed(lightById(sceneId, lightId), warmth));

export const hangLight = (sceneId: string, lightId: string, high?: boolean): RoomLight =>
    placeLight(sceneId, lightHung(lightById(sceneId, lightId), high));

export const renameLight = (sceneId: string, lightId: string, name: string): RoomLight =>
    placeLight(sceneId, lightRenamed(lightById(sceneId, lightId), name));

/** The menu's Swap: the light goes, a ready-made light stands on its spot. ONE step. */
export function swapLight(sceneId: string, lightId: string, presetId: string): RoomLight {
    const l = lightById(sceneId, lightId);
    const p = lightPreset(presetId);
    return coverageStep('Swap a light', () => {
        removeLight(sceneId, l.id);
        return addLibraryLight(sceneId, p.id, { point: { x: l.x, y: l.y } });
    });
}

/** Duplicate (menu / Ctrl+D): a copy of each light beside it, inside the room. ONE step. */
export function duplicateLights(sceneId: string, lightIds: readonly string[]): RoomLight[] {
    const plan = planOf(sceneId);
    const ls = lightIds.map((id) => lightById(sceneId, id));
    if (!ls.length) throw new Error('Say which light to copy.');
    const taken = (plan.lights ?? []).map((l) => l.id);
    const made: RoomLight[] = [];
    for (const l of ls) made.push(duplicateLight(l, [...taken, ...made.map((m) => m.id)], (p) => clampToRoom(plan, p)));
    return coverageStep(made.length > 1 ? `Duplicate ${made.length} lights` : 'Duplicate a light', () => made.map((d) => placeLight(sceneId, d)));
}

/* ─── people, in ONE shot ─── */

function actorInShot(sceneId: string, lineId: string, actorId: string): DanceActor {
    const a = shotStartOf(sceneId, lineId).actors.find((x) => x.id === actorId);
    if (!a) throw new Error('That character is not in the scene when this shot starts — put them in first.');
    return a;
}

/** A person's facing at the START of this shot, through the right door (the diagram's turnActorTo). */
export function turnPersonInShot(sceneId: string, lineId: string, actorId: string, deg: number): void {
    const a = actorInShot(sceneId, lineId, actorId);
    const f = Math.round(deg * 1000) / 1000;
    if (actorStartDoor(a) === 'scene') turnActor(sceneId, a.id, f);
    else setShotActorStart(sceneId, lineId, a.id, { x: a.start.x, y: a.start.y, facingDeg: f });
}

/** "Face the camera" / "away from the camera" / another person (their id), or 'each' = face each other. */
export function facePeople(sceneId: string, lineId: string, actorIds: readonly string[], target: 'camera' | 'away' | 'each' | string): number {
    const st = shotStartOf(sceneId, lineId);
    const people = actorIds.map((id) => actorInShot(sceneId, lineId, id));
    const cam = st.cameras.find((c) => c.selected)?.start ?? null;
    const turns: { id: string; deg: number }[] = [];
    for (const a of people) {
        let deg: number | null;
        if (target === 'each') deg = faceEachOtherDeg({ id: a.id, at: a.start }, people.map((o) => ({ id: o.id, at: o.start })));
        else if (target === 'camera' || target === 'away') {
            deg = faceDegOf(a.start, target, cam);
            if (deg === null) throw new Error('This shot has no camera on the floor plan yet — place it first.');
        } else {
            const o = st.actors.find((x) => x.id === target);
            if (!o) throw new Error('The person to face is not in the scene when this shot starts.');
            if (o.id === a.id) throw new Error(`${a.name} can't face themselves.`);
            deg = faceDegOf(a.start, o.start, null);
        }
        if (deg !== null) turns.push({ id: a.id, deg });
    }
    if (!turns.length) throw new Error('Nobody to turn (face each other needs two people).');
    coverageStep(turns.length > 1 ? 'Turn them' : 'Turn', () => { for (const t of turns) turnPersonInShot(sceneId, lineId, t.id, t.deg); });
    return turns.length;
}

/** The walk shape of a person who walks in this shot (menu / card / sheet). Loud when they don't walk. */
export function setWalkShape(sceneId: string, lineId: string, actorId: string, shape: WalkShape): ActorSpot {
    const a = actorInShot(sceneId, lineId, actorId);
    if (!a.end) throw new Error(`${a.name} does not walk in this shot — say where they walk first.`);
    const to: ActorSpot = { x: a.end.x, y: a.end.y, facingDeg: a.end.facingDeg, path: shape };
    setShotActorMove(sceneId, lineId, a.id, to);
    return to;
}

/** "Stays put": the person's walk in this shot goes (menu / card / Alt-click the faint copy). */
export function staysPut(sceneId: string, lineId: string, actorId: string): void {
    const a = actorInShot(sceneId, lineId, actorId);
    if (!a.end) throw new Error(`${a.name} already stays put in this shot.`);
    setShotActorMove(sceneId, lineId, a.id, null);
}
