/* ═══════════════════════════════════════════════════════════════
   Job 17a — editing doors, windows and arches on the Floor plan (PURE: no React, no stores).
   An opening lives on one side (RoomOpening.side = the plan's slot, North-up frame) at `at` metres from that
   side's clockwise start corner (North: from the West corner, East: from the North, South: from the East,
   West: from the South) — `at` is its MIDDLE, `w` its width.
     snapOpeningToWall   a dragged point → the nearest side + `at` (kept inside the wall, ≥ 0.05 m from the corners)
     resizeOpening       drag one end; the other end stays put; a door/arch is at least 0.5 m, a window 0.3 m
     moveGroup           several pieces moved by the same step (kept inside the room when a box is given)
     openingProblem      why an opening does not fit its wall (plain words), or null
     setOpeningOp        replace ONE opening by id (throws in plain words)
     openingWords        "front door · North side · 0.9 m wide · 2.4 m from the West corner"
     slotOfCompass       a compass side the director says ("East") → the plan slot it is on now
   ═══════════════════════════════════════════════════════════════ */

import type { Point, RoomOpening, RoomSide, RoomOpeningKind } from './types';
import type { SceneCoverage } from './model';
import type { CompassSide, Box } from './compass';
import { openingCompass, sideLength } from './room-apply';
import { roomBounds } from './blocking';

/** Space kept between an opening and a corner (metres). */
export const OPENING_CORNER_GAP_M = 0.05;
/** Narrowest a door / arch may be resized to (metres). */
export const MIN_DOOR_W = 0.5;
/** Narrowest a window may be resized to (metres). */
export const MIN_WINDOW_W = 0.3;

export const ROOM_SIDES: readonly RoomSide[] = ['North', 'East', 'South', 'West'];

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const minOpeningWidth = (kind: RoomOpeningKind): number => (kind === 'window' || kind === 'big-window' ? MIN_WINDOW_W : MIN_DOOR_W);

/** Metres along a side from its clockwise start corner for a point (projected onto that side, not clamped). */
export function alongSide(box: Box, side: RoomSide, p: Point): number {
    switch (side) {
        case 'North': return p.x - box.minX;
        case 'East': return p.y - box.minY;
        case 'South': return box.maxX - p.x;
        default: return box.maxY - p.y;
    }
}

/** How far a point is from a side's line segment (metres). */
function distToSide(box: Box, side: RoomSide, p: Point): number {
    const cx = clamp(p.x, box.minX, box.maxX), cy = clamp(p.y, box.minY, box.maxY);
    switch (side) {
        case 'North': return Math.hypot(p.x - cx, p.y - box.minY);
        case 'East': return Math.hypot(p.x - box.maxX, p.y - cy);
        case 'South': return Math.hypot(p.x - cx, p.y - box.maxY);
        default: return Math.hypot(p.x - box.minX, p.y - cy);
    }
}

/** Keep an opening of width w inside a side of length L, ≥ the corner gap from both corners (a too-wide one sits in the middle). */
function clampAt(at: number, w: number, L: number): number {
    const lo = w / 2 + OPENING_CORNER_GAP_M, hi = L - w / 2 - OPENING_CORNER_GAP_M;
    return lo > hi ? L / 2 : clamp(at, lo, hi);
}

/** A dragged opening (its middle at `point`) → the nearest side and where along it, kept inside the wall. */
export function snapOpeningToWall(box: Box, point: Point, w: number): { side: RoomSide; at: number } {
    let side: RoomSide = 'North', best = Infinity;
    for (const s of ROOM_SIDES) {
        const d = distToSide(box, s, point);
        if (d < best - 1e-9) { best = d; side = s; }
    }
    return { side, at: r3(clampAt(alongSide(box, side, point), w, sideLength(box, side))) };
}

/** Drag ONE end of an opening ('a' = the end nearer its side's start corner, 'b' = the far end) to `point`.
 *  The other end stays put; never narrower than the kind's minimum; never past the corner gap. */
export function resizeOpening(box: Box, o: Pick<RoomOpening, 'side' | 'at' | 'w' | 'kind'>, end: 'a' | 'b', point: Point): { at: number; w: number } {
    const L = sideLength(box, o.side), min = minOpeningWidth(o.kind);
    const t = alongSide(box, o.side, point);
    if (end === 'b') {
        const fixed = o.at - o.w / 2;
        const b = Math.max(fixed + min, Math.min(t, L - OPENING_CORNER_GAP_M));
        return { at: r3((fixed + b) / 2), w: r3(b - fixed) };
    }
    const fixed = o.at + o.w / 2;
    const a = Math.min(fixed - min, Math.max(t, OPENING_CORNER_GAP_M));
    return { at: r3((a + fixed) / 2), w: r3(fixed - a) };
}

/** Move several things by the same step. With a box, the step is cut so every one stays inside the room. */
export function moveGroup<T extends { x: number; y: number }>(items: readonly T[], dx: number, dy: number, box?: Box): T[] {
    if (box && items.length) {
        const xs = items.map((i) => i.x), ys = items.map((i) => i.y);
        dx = clamp(dx, box.minX - Math.min(...xs), box.maxX - Math.max(...xs));
        dy = clamp(dy, box.minY - Math.min(...ys), box.maxY - Math.max(...ys));
    }
    return items.map((i) => ({ ...i, x: r3(i.x + dx), y: r3(i.y + dy) }));
}

/** Why an opening does not fit its wall, in plain words — or null when it fits. */
export function openingProblem(box: Box, o: Pick<RoomOpening, 'side' | 'at' | 'w' | 'name'>): string | null {
    if (!ROOM_SIDES.includes(o.side)) return `The ${o.name} needs a side: North, East, South or West.`;
    if (!Number.isFinite(o.at) || !Number.isFinite(o.w)) return `The ${o.name} needs a place on its side and a width in metres.`;
    if (o.w <= 0) return `The ${o.name} needs a width of more than 0 m.`;
    const L = sideLength(box, o.side), eps = 1e-6;
    if (o.at - o.w / 2 < -eps || o.at + o.w / 2 > L + eps) {
        return `The ${o.name} does not fit there: it would run past the corner (that side is ${r3(L)} m long, the ${o.name} is ${r3(o.w)} m wide).`;
    }
    return null;
}

/** Replace ONE opening (found by id). Throws in plain words when the id is not in the room or it falls outside its wall. */
export function setOpeningOp(cov: SceneCoverage, opening: RoomOpening): SceneCoverage {
    const box = roomBounds(cov.floorPlan);
    const list = cov.floorPlan.openings ?? [];
    const was = list.find((o) => o.id === opening.id);
    if (!was) throw new Error(`There is no door or window "${opening.name || opening.id}" in this room.`);
    const next: RoomOpening = { ...was, ...opening, at: r3(opening.at), w: r3(opening.w), name: String(opening.name ?? was.name).trim() || was.name };
    const why = openingProblem(box, next);
    if (why) throw new Error(why);
    return { ...cov, floorPlan: { ...cov.floorPlan, openings: list.map((o) => (o.id === opening.id ? next : o)) } };
}

/** The side whose clockwise end is this side's START corner (North starts at the West corner …). */
const startCornerSlot = (side: RoomSide): RoomSide => ROOM_SIDES[(ROOM_SIDES.indexOf(side) + 3) % 4];
const oneDec = (n: number) => String(Math.round(n * 10) / 10);

/** The corner an opening's `at` is measured from, in compass words ("West"). */
export const openingCornerName = (plan: { northDeg?: number }, side: RoomSide): CompassSide => openingCompass(plan, { side: startCornerSlot(side) });

/** One opening in plain words: "front door · North side · 0.9 m wide · 2.4 m from the West corner". */
export function openingWords(plan: { northDeg?: number }, o: Pick<RoomOpening, 'side' | 'at' | 'w' | 'name'>): string {
    return `${o.name} · ${openingCompass(plan, o)} side · ${oneDec(o.w)} m wide · ${oneDec(o.at)} m from the ${openingCornerName(plan, o.side)} corner`;
}

/** The plan slot a compass side is on now (the compass may be turned). */
export function slotOfCompass(plan: { northDeg?: number }, compass: string): RoomSide | null {
    const want = compass.trim().toLowerCase().replace(/^the\s+/, '').replace(/\s+(side|wall)$/, '');
    return ROOM_SIDES.find((s) => openingCompass(plan, { side: s }).toLowerCase() === want) ?? null;
}
