/* ═══════════════════════════════════════════════════════════════
   Coverage — placing a ready-made light (cov-light-library). light-library.ts is the shelf; this puts one
   on the plan. The button (Blocking → Lights → "+ Light") and the AD (addLibraryLight) both come here
   through dance-actions addLibraryLight, so they save the same light.

     lightFromLibrary(cov, presetId, { at?, point?, side?, windowId?, id? })   the plan light (spot, aim, window …)
     libraryLightProblem(plan, presetId, windowId?)                          why it can't go in this room, or null
     lightPlacement / clampLightPoint / lightAt (re-exported from light-outside.ts): THE rule for which lights may
       stand outside the walls — sun, moon, sky on the ring; street lamp, car headlights, police lights, city glow
       anywhere in the band; every other light inside (the AD asking otherwise = a loud error)

   Natural light from outside (Blocking v2 b, owner: "the sun or street lamps need to be placed outside the floor plan"):
     it stands on the ring OUTSIDE the walls and shines at the middle of the room. Indoors it reaches the room
     through the windows on the side it faces (light-outside.ts windowsLitBy); a picked window still wins (saved).
     Where it starts: the picked window's side · the asked side ("the sun from the West") · its own side (golden sun
     West, moon East) when that side has a window · else the side of the room's first window (by id).
     A room with no window at all = refused indoors. "sun through a window" outdoors = refused. A skylight is indoors only.
   Lamps stand where they are put ("by the piano" = beside it, toward the middle of the room), else the middle.
   PURE: no AI, no network, no randomness. Loud errors, never a made-up light.
   ═══════════════════════════════════════════════════════════════ */

import type { FloorPlan, Point, RoomLight, RoomOpening, RoomSide } from './types';
import type { SceneCoverage } from './model';
import { lightPreset, type LightPreset } from './light-library';
import { isWindow, openingCompass } from './room-apply';
import { placeOnPlan } from './dance';
import { clampLightPoint, clampToRing, openingMid, ringPointOnSide } from './light-outside';
import type { CompassSide } from './compass';

// The outside-the-walls rule (lightPlacement, clampLightPoint, lightAt …) lives in light-outside.ts (exported from index).

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const isOutdoors = (plan: Pick<FloorPlan, 'setting'>) => plan.setting === 'exterior';
const SLOTS: readonly RoomSide[] = ['North', 'East', 'South', 'West'];

/** How far a lamp stands from what it is "by" (a piece, a person), toward the middle of the room. */
const BESIDE_M = 0.8;

function middleOf(plan: FloorPlan): Point {
    if (!plan.walls.length) throw new Error('This scene has no room yet — pick or draw a room on the Floor plan first.');
    const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x]), ys = plan.walls.flatMap((w) => [w.a.y, w.b.y]);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

const aimToward = (from: Point, to: Point): number =>
    (Math.hypot(to.x - from.x, to.y - from.y) < 0.05 ? 90 : ((Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI) % 360 + 360) % 360);

const windowsOf = (plan: FloorPlan): RoomOpening[] => (plan.openings ?? []).filter(isWindow).sort((a, b) => (a.id < b.id ? -1 : 1));

/** The window a natural light comes through: the picked one (must be a window), else the first window by id. */
function windowFor(plan: FloorPlan, p: LightPreset, windowId?: string | null): RoomOpening {
    const openings = plan.openings ?? [];
    if (windowId) {
        const o = openings.find((x) => x.id === windowId);
        if (!o) throw new Error('That window is not in this room.');
        if (!isWindow(o)) throw new Error(`The ${o.name} is not a window — the ${p.name} comes in through a window.`);
        return o;
    }
    const ws = windowsOf(plan);
    if (!ws.length) throw new Error(`The ${p.name} needs a window, and this room has no window. Pick a ready room with windows on the Floor plan, or a lamp.`);
    return ws[0];
}

/** The plan side (North-up slot) that reads as this compass side with the plan's compass turn. */
const slotOfCompass = (plan: FloorPlan, side: CompassSide): RoomSide =>
    SLOTS.find((s) => openingCompass(plan, { side: s }) === side) ?? side;

/** Why this preset can't go in this room (a natural light indoors with no window; sun through a window outdoors;
 *  a skylight outdoors), or null. The picker greys these out with the reason; the same check guards lightFromLibrary. */
export function libraryLightProblem(plan: FloorPlan, presetId: string, windowId?: string | null): string | null {
    try {
        const p = lightPreset(presetId);
        if (p.indoorsOnly) return isOutdoors(plan) ? `A ${p.name} is indoors only, and this scene is outdoors.` : null;
        if (p.shelf !== 'natural') return null;
        if (isOutdoors(plan)) {
            if (p.via === 'window') return `The ${p.name} needs a window, and this scene is outdoors.`;
            return null;
        }
        windowFor(plan, p, windowId);
        return null;
    } catch (e) {
        return e instanceof Error ? e.message : String(e);
    }
}

export interface LibraryLightOpts {
    /** Where it stands, in plain words ("by the piano", "the back", "Maya") — placeOnPlan. A light from outside
     *  stands on the ring in that direction. */
    at?: string | null;
    /** Blocking v2 (a): the exact spot (right-click the floor → Add a light here). Wins over `at`. Kept where the light
     *  may stand (the ring / the band / the room). */
    point?: Point | null;
    /** Blocking v2 (b): a light from outside comes from this compass side ("the sun from the West"). */
    side?: CompassSide | null;
    /** The window a natural light comes through (an opening id). Saved: it wins over the side it stands on. */
    windowId?: string | null;
    /** The new light's id (dance-actions picks a free `light-<preset>` id). */
    id?: string;
    /** Bible group names for placeOnPlan ("the choir"). */
    groupNames?: Readonly<Record<string, string>>;
}

/** The plan light for a preset in this scene. Loud when it can't go here (libraryLightProblem). */
export function lightFromLibrary(cov: SceneCoverage, presetId: string, opts: LibraryLightOpts = {}): RoomLight {
    const plan = cov.floorPlan as FloorPlan;
    const p = lightPreset(presetId);
    const problem = libraryLightProblem(plan, presetId, opts.windowId);
    if (problem) throw new Error(problem);
    const mid = middleOf(plan);
    const base = {
        id: opts.id ?? `light-${p.id}`, name: p.name, preset: p.id, kind: p.kind, warmth: p.warmth, quality: p.quality,
    };
    const high = p.above ? { above: true } : {};
    if (p.spread === 'outside') {
        if (opts.windowId && isOutdoors(plan)) throw new Error(`This scene is outdoors: the ${p.name} needs no window.`);
        let at: Point, windowId: string | null = null;
        if (opts.windowId) {
            const o = windowFor(plan, p, opts.windowId);
            at = ringPointOnSide(plan, o.side, openingMid(plan, o));
            windowId = o.id;
        } else if (opts.point) {
            at = clampToRing(plan, opts.point);
        } else if (opts.side) {
            const slot = slotOfCompass(plan, opts.side);
            const w = windowsOf(plan).find((o) => o.side === slot);
            at = ringPointOnSide(plan, slot, w ? openingMid(plan, w) : undefined);
        } else if (opts.at && opts.at.trim()) {
            at = clampToRing(plan, placeOnPlan(cov, opts.at, opts.groupNames ?? {}).point);
        } else if (isOutdoors(plan)) {
            at = p.outdoorSide ? ringPointOnSide(plan, slotOfCompass(plan, p.outdoorSide)) : clampToRing(plan, mid);
        } else {
            const ws = windowsOf(plan);
            const own = p.outdoorSide ? ws.find((o) => openingCompass(plan, o) === p.outdoorSide) : undefined;
            const o = own ?? windowFor(plan, p);
            at = ringPointOnSide(plan, o.side, openingMid(plan, o));
        }
        return { ...base, x: r3(at.x), y: r3(at.y), aimDeg: r3(aimToward(at, mid)), ...high, ...(windowId ? { windowId } : {}) };
    }
    if (opts.windowId) throw new Error(`The ${p.name} does not come through a window.`);
    let at: Point;
    if (opts.point) {
        at = clampLightPoint(plan, { preset: p.id, kind: p.kind }, opts.point);
    } else if (opts.at && opts.at.trim()) {
        const hit = placeOnPlan(cov, opts.at, opts.groupNames ?? {});
        at = hit.point;
        if (p.shelf === 'lamp' && !/^(that spot|the (front|back|middle|north side|east side|south side|west side))$/i.test(hit.name)) {
            // beside the piece / person, toward the middle of the room (not on top of it)
            const d = Math.hypot(mid.x - at.x, mid.y - at.y);
            if (d > 1e-6) at = { x: at.x + (mid.x - at.x) / d * Math.min(BESIDE_M, d), y: at.y + (mid.y - at.y) / d * Math.min(BESIDE_M, d) };
        }
    } else {
        at = mid;
    }
    const aimDeg = p.aim === 'down' ? 90 : aimToward(at, mid);
    return { ...base, x: r3(at.x), y: r3(at.y), aimDeg: r3(aimDeg), ...high };
}
