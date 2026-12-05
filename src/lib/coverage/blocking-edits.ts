/* Blocking v2 edits: the pure math behind each diagram gesture that changes a light or a person.
   ONE function per gesture: the diagram (BlockingDiagram.tsx) and the AD (blocking-actions.ts → ad-coverage-tools.ts)
   both call these, so a drag and a sentence give the SAME saved light / facing. Pure: no store, no AI, no randomness. */

import type { FloorPlan, Point, RoomLight } from './types';
import type { CompassSide } from './compass';
import { bearing } from './geometry';
import { spreadOfLight } from './light-library';
import { lightAt, ringPointOnSide, lightPlacement } from './light-outside';
import { openingCompass, isWindow } from './room-apply';
import { openingMid } from './light-outside';

const f3 = (n: number) => Math.round(n * 1000) / 1000;
const wrap = (d: number) => ((d % 360) + 360) % 360;

/** Which door a person's START goes through: 'scene' = their scene spot (the scene's first shot, nobody before
 *  them, never set by hand) → moveActor / turnActor; 'shot' = this shot's own start → setShotActorStart. */
export function actorStartDoor(a: { from?: unknown; byHand?: boolean; comesInBy?: unknown }): 'scene' | 'shot' {
    return a.from || a.byHand || a.comesInBy ? 'shot' : 'scene';
}

/** §1d: a light drag → the light to save, or null when it did not really move (a click is not a drag: no undo step).
 *  'light' = the body moved to `at`; 'lightAim' = it now shines toward `at`. */
export function lightAfterDrag(l: RoomLight, kind: 'light' | 'lightAim', at: Point, plan?: FloorPlan, opts: { loud?: boolean } = {}): RoomLight | null {
    if (kind === 'light') {
        // Blocking v2 (b): sun / moon / sky slide round the ring outside (and aim at the middle); band lamps may stand outside
        const next = plan && plan.walls.length ? lightAt(plan, l, at, opts) : { ...l, x: f3(at.x), y: f3(at.y) };
        return Math.hypot(next.x - l.x, next.y - l.y) < 0.05 ? null : next;
    }
    if (spreadOfLight(l) !== 'beam') return null;   // only a beam has an aim to turn
    if (Math.hypot(at.x - l.x, at.y - l.y) < 0.05) return null;
    const aimDeg = Math.round(wrap(bearing(l, at)) * 10) / 10;
    return Math.abs(aimDeg - l.aimDeg) < 0.05 ? null : { ...l, aimDeg };
}

/** The light switched on (true) or off (false); leave out = the other way (the menu's On / Off item). */
export function lightSwitched(l: RoomLight, on?: boolean): RoomLight {
    const want = on ?? !!l.off;
    const { off: _off, ...lit } = l;
    void _off;
    return want ? lit : { ...l, off: true };
}

export const lightWarmed = (l: RoomLight, warmth: NonNullable<RoomLight['warmth']>): RoomLight => ({ ...l, warmth });

/** Hung high (true) or on the floor/table (false); leave out = the other way. */
export const lightHung = (l: RoomLight, high?: boolean): RoomLight => ({ ...l, above: high ?? !l.above });

export const lightRenamed = (l: RoomLight, name: string): RoomLight => ({ ...l, name: name.trim() || l.name });

/** A light from outside standing on the ring facing a compass side ("the sun from the West"), opposite that side's
 *  window when it has one. Loud when the light stands in the room. */
export function lightOnSide(plan: FloorPlan, l: RoomLight, side: CompassSide): RoomLight {
    if (lightPlacement(l) !== 'ring') throw new Error(`The ${l.name} stands in the room, not outside — say where in the room it goes.`);
    const slot = (['North', 'East', 'South', 'West'] as const).find((s) => openingCompass(plan, { side: s }) === side) ?? side;
    const w = (plan.openings ?? []).find((o) => o.side === slot && isWindow(o));
    return lightAt(plan, l, ringPointOnSide(plan, slot, w ? openingMid(plan, w) : undefined));
}

/** Which way a person turns to face: the camera, away from it, or another spot (a person). null = no camera. */
export function faceDegOf(from: Point, target: 'camera' | 'away' | Point, camera: Point | null): number | null {
    if (target === 'camera') return camera ? f3(wrap(bearing(from, camera))) : null;
    if (target === 'away') return camera ? f3(wrap(bearing(from, camera) + 180)) : null;
    return f3(wrap(bearing(from, target)));
}

/** "Face each other": each person turns to the middle of the others (alone = no turn, null). */
export function faceEachOtherDeg(me: { id: string; at: Point }, all: readonly { id: string; at: Point }[]): number | null {
    const others = all.filter((o) => o.id !== me.id);
    if (!others.length) return null;
    const mid = { x: others.reduce((s, o) => s + o.at.x, 0) / others.length, y: others.reduce((s, o) => s + o.at.y, 0) / others.length };
    return faceDegOf(me.at, mid, null);
}

const plain = (s: string) => s.toLowerCase().replace(/^(the|a|an)\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** A light of the room by its name ("the desk lamp"), its ready-made light ("table lamp") or its id. Loud: none /
 *  more than one (says which). Identity is the id; the name is only how a person says it. */
export function lightByName(plan: Pick<FloorPlan, 'lights'>, words: string): RoomLight {
    const lights = plan.lights ?? [];
    const w = plain(String(words ?? ''));
    if (!w) throw new Error('Say which light (its name, like "the desk lamp").');
    const byId = lights.find((l) => l.id === String(words).trim());
    if (byId) return byId;
    const exact = lights.filter((l) => plain(l.name) === w);
    const hits = exact.length ? exact : lights.filter((l) => plain(l.name).includes(w) || (l.preset ? plain(l.preset) === w : false));
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) throw new Error(`There are ${hits.length} lights called that (${hits.map((l) => l.name).join(', ')}) — say which one.`);
    throw new Error(`There is no light "${words}" in this room (it has ${lights.map((l) => l.name).join(', ') || 'no lights'}).`);
}
