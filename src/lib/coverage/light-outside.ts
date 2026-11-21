/* ═══════════════════════════════════════════════════════════════
   Coverage — lights OUTSIDE the room (Blocking v2 b, owner 2026-10-29: "the lights, especially the sun or
   street lamps, need to be placed outside the floor plan").

     outsideBandOf / outsideRingOf     t_0f8c7b74: the SLIM ring round the walls (8% of the room's short side,
                                       0.3–1.2 m) and the line in its middle the sun / moon / sky stand on
     OUTSIDE_BAND_M                    the farthest out a SAVED light may stand (3 m — old saves stood up to there)
     lightPlacement(l)                 'ring' (sun, moon, sky: on the ring) · 'band' (street lamp, car headlights,
                                       police lights, city glow: anywhere in the band or inside) · 'inside'
     clampLightPoint(plan, l, p)       where a dragged light lands (the ring / the band / the room)
     lightAt(plan, l, p, {loud})       the light moved there (ring lights aim at the middle and drop a saved window);
                                       loud = the AD's door: a room-only lamp asked to stand outside is an error
     outsideSideOf(plan, p)            the side of the room a spot outside faces (North-up slot)
     ringPointOnSide(plan, side, at?)  the ring spot facing one side (opposite a window: `at` = along that side)
     windowsLitBy(plan, l)             indoors: the windows a ring light reaches (its saved window wins; else the
                                       windows on the side it faces)
     windowShafts(plan, l)             the light shafts through those windows (long when low, short when high)
     outsideLightWarning(plan, l)      "no window on that side" (the Bell), or null

   PURE: no AI, no network, no randomness. The light library (spread) decides; this does the geometry.
   ═══════════════════════════════════════════════════════════════ */

import type { FloorPlan, Point, RoomLight, RoomOpening, RoomSide } from './types';
import { presetOfLight, spreadOfLight } from './light-library';

/** The farthest out a SAVED light may stand, metres (the old 3 m band — saves from then stay valid). */
export const OUTSIDE_BAND_M = 3;
/** Light shafts through a window: long for a low light (golden sun, moonlight), short for a high one (noon). */
export const SHAFT_LONG_M = 4;
export const SHAFT_SHORT_M = 1.5;

/** Lamps that may stand outdoors in the band (or inside): the street lamp, car headlights, police lights, city glow. */
export const BAND_LIGHT_IDS: readonly string[] = ['street-lamp', 'car-headlights', 'police-lights', 'city-glow'];

export type LightPlacement = 'ring' | 'band' | 'inside';

interface Box { minX: number; minY: number; maxX: number; maxY: number }

function boxOf(plan: Pick<FloorPlan, 'walls'>): Box {
    if (!plan.walls.length) throw new Error('This scene has no room yet — pick or draw a room on the Floor plan first.');
    const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x]), ys = plan.walls.flatMap((w) => [w.a.y, w.b.y]);
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** t_0f8c7b74: the slim outside ring round the walls, metres — just wide enough for the sun / moon / sky (owner: the
 *  big OUTSIDE box wasted the panel). 8% of the room's short side, never under 0.3 m or over 1.2 m. */
export function outsideBandOf(plan: Pick<FloorPlan, 'walls'>): number {
    const b = boxOf(plan);
    return r3(Math.min(1.2, Math.max(0.3, 0.08 * Math.min(b.maxX - b.minX, b.maxY - b.minY))));
}
/** The line the sun / moon / sky stand on: the middle of the ring. */
export function outsideRingOf(plan: Pick<FloorPlan, 'walls'>): number {
    return r3(outsideBandOf(plan) / 2);
}
const mid = (b: Box): Point => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });
const norm360 = (a: number) => ((a % 360) + 360) % 360;

/** THE one rule for where a light may stand (the drag, the AD, the save all ask this). */
export function lightPlacement(l: Pick<RoomLight, 'preset' | 'kind'>): LightPlacement {
    const p = presetOfLight(l);
    if (p && BAND_LIGHT_IDS.includes(p.id)) return 'band';
    if (!p && l.kind === 'streetlight') return 'band';
    return spreadOfLight(l) === 'outside' ? 'ring' : 'inside';
}

/** Plain words for the room-only rule (the AD's loud error). */
export const OUTSIDE_RULE_WORDS = 'Only the sun, moon, sky, lightning, city glow, street lamps, car headlights and police lights stand outside the room.';

const insideBox = (b: Box, p: Point, grow = 0) =>
    p.x >= b.minX - grow - 1e-9 && p.x <= b.maxX + grow + 1e-9 && p.y >= b.minY - grow - 1e-9 && p.y <= b.maxY + grow + 1e-9;
const clampBox = (b: Box, p: Point, grow = 0): Point => ({
    x: Math.min(b.maxX + grow, Math.max(b.minX - grow, p.x)), y: Math.min(b.maxY + grow, Math.max(b.minY - grow, p.y)),
});

/** The ring spot in the direction of `p` from the middle of the room (drag = slides round the ring). */
export function clampToRing(plan: Pick<FloorPlan, 'walls'>, p: Point): Point {
    const b = boxOf(plan), c = mid(b);
    let dx = p.x - c.x, dy = p.y - c.y;
    if (Math.hypot(dx, dy) < 1e-6) { dx = 0; dy = -1; }   // dead centre: the North side
    const ring = outsideRingOf(plan);
    const hw = (b.maxX - b.minX) / 2 + ring, hh = (b.maxY - b.minY) / 2 + ring;
    const t = Math.min(Math.abs(dx) > 1e-9 ? hw / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-9 ? hh / Math.abs(dy) : Infinity);
    return { x: r3(c.x + dx * t), y: r3(c.y + dy * t) };
}

/** Is this spot on the ring (within a centimetre)? */
export function onRing(plan: Pick<FloorPlan, 'walls'>, p: Point): boolean {
    const q = clampToRing(plan, p);
    return Math.hypot(q.x - p.x, q.y - p.y) < 0.011;
}

/** Where a dragged light lands: ring lights on the ring, band lights in the band (or inside), the rest inside. */
export function clampLightPoint(plan: Pick<FloorPlan, 'walls'>, l: Pick<RoomLight, 'preset' | 'kind'>, p: Point): Point {
    const how = lightPlacement(l), b = boxOf(plan);
    if (how === 'ring') return clampToRing(plan, p);
    if (how === 'band') return clampBox(b, p, outsideBandOf(plan));
    return clampBox(b, p);
}

/** May this light stand at this spot (the save's check)? */
export function lightSpotProblem(plan: Pick<FloorPlan, 'walls'>, l: Pick<RoomLight, 'preset' | 'kind' | 'name' | 'windowId'> & Point): string | null {
    const how = lightPlacement(l), b = boxOf(plan);
    if (insideBox(b, l)) return null;               // inside the room: every light may (old saves stand inside)
    if (how === 'inside') return `The ${l.name} can't go outside the room. ${OUTSIDE_RULE_WORDS}`;
    if (!insideBox(b, l, OUTSIDE_BAND_M)) return `The ${l.name} is too far out: lights stand at most ${OUTSIDE_BAND_M} m outside the walls.`;
    return null;
}

/** The light moved to `p`: kept where it may stand. Ring lights aim at the middle of the room and drop a saved window
 *  (where the sun stands now decides the windows). `loud` (the AD): a room-only light asked outside = an error. */
export function lightAt(plan: FloorPlan, l: RoomLight, p: Point, opts: { loud?: boolean } = {}): RoomLight {
    const b = boxOf(plan);
    if (opts.loud && lightPlacement(l) === 'inside' && !insideBox(b, p)) throw new Error(`The ${l.name} can't go outside the room. ${OUTSIDE_RULE_WORDS}`);
    const q = clampLightPoint(plan, l, p);
    if (lightPlacement(l) !== 'ring') return { ...l, x: r3(q.x), y: r3(q.y) };
    const c = mid(b);
    const { windowId: _w, ...rest } = l;
    void _w;
    return { ...rest, x: q.x, y: q.y, aimDeg: r3(norm360(Math.atan2(c.y - q.y, c.x - q.x) * 180 / Math.PI)) };
}

/** The side of the room a spot faces (North-up slot: North = the top of the plan). Inside = the nearest wall. */
export function outsideSideOf(plan: Pick<FloorPlan, 'walls'>, p: Point): RoomSide {
    const b = boxOf(plan), c = mid(b);
    const hw = Math.max((b.maxX - b.minX) / 2, 1e-6), hh = Math.max((b.maxY - b.minY) / 2, 1e-6);
    const dx = (p.x - c.x) / hw, dy = (p.y - c.y) / hh;
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'East' : 'West';
    return dy >= 0 ? 'South' : 'North';
}

/** Is a spot outside the walls? */
export const standsOutside = (plan: Pick<FloorPlan, 'walls'>, p: Point): boolean => !insideBox(boxOf(plan), p);

/** The middle of an opening on its wall (RoomOpening.at: North from the West corner, East from the North corner,
 *  South from the East corner, West from the South corner). */
export function openingMid(plan: Pick<FloorPlan, 'walls'>, o: Pick<RoomOpening, 'side' | 'at'>): Point {
    const b = boxOf(plan);
    switch (o.side) {
        case 'North': return { x: b.minX + o.at, y: b.minY };
        case 'East': return { x: b.maxX, y: b.minY + o.at };
        case 'South': return { x: b.maxX - o.at, y: b.maxY };
        default: return { x: b.minX, y: b.maxY - o.at };
    }
}

/** The ring spot facing one side; `along` = a spot on that wall to stand opposite (a window), else its middle. */
export function ringPointOnSide(plan: Pick<FloorPlan, 'walls'>, side: RoomSide, along?: Point): Point {
    const b = boxOf(plan), c = mid(b), a = along ?? c, OUTSIDE_RING_M = outsideRingOf(plan);
    switch (side) {
        case 'North': return { x: r3(a.x), y: r3(b.minY - OUTSIDE_RING_M) };
        case 'East': return { x: r3(b.maxX + OUTSIDE_RING_M), y: r3(a.y) };
        case 'South': return { x: r3(a.x), y: r3(b.maxY + OUTSIDE_RING_M) };
        default: return { x: r3(b.minX - OUTSIDE_RING_M), y: r3(a.y) };
    }
}

const isWin = (o: Pick<RoomOpening, 'kind'>) => o.kind === 'window' || o.kind === 'big-window';

/** Indoors: the windows a ring light reaches. Its saved window wins (old saves, the window pick); a light standing
 *  outside reaches the windows on the side it faces (by id). Not a ring light / outdoors / inside = []. */
export function windowsLitBy(plan: FloorPlan, l: RoomLight): RoomOpening[] {
    const openings = plan.openings ?? [];
    if (l.windowId) {
        const o = openings.find((x) => x.id === l.windowId);
        return o && isWin(o) ? [o] : [];
    }
    if (plan.setting === 'exterior' || spreadOfLight(l) !== 'outside' || !plan.walls.length || !standsOutside(plan, l)) return [];
    const side = outsideSideOf(plan, l);
    return openings.filter((o) => isWin(o) && o.side === side).sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** A ring light indoors with no window on its side: it does not reach the room (the Bell says so; the words say
 *  nothing about it). Null = fine. */
export function outsideLightWarning(plan: FloorPlan, l: RoomLight): string | null {
    if (l.off || plan.setting === 'exterior' || !plan.walls.length || spreadOfLight(l) !== 'outside' || l.windowId) return null;
    if (!standsOutside(plan, l)) return null;
    if (presetOfLight(l)?.indoorsOnly) return null;
    if (windowsLitBy(plan, l).length) return null;
    const side = outsideSideOf(plan, l);
    return `The ${l.name} is on the ${side} side, and there is no window on that side — it does not light the room. Move it round to a side with a window.`;
}

export interface LightShaft { windowId: string; points: Point[] }

/** The shafts of light through each window it reaches: the window's width on the wall, carried into the room along
 *  the light's direction — long when the light is low, short when high. Kept inside the room. */
export function windowShafts(plan: FloorPlan, l: RoomLight): LightShaft[] {
    const ws = windowsLitBy(plan, l);
    if (!ws.length) return [];
    const b = boxOf(plan), c = mid(b);
    const len = l.above ? SHAFT_SHORT_M : SHAFT_LONG_M;
    return ws.map((o) => {
        const m = openingMid(plan, o);
        const along = o.side === 'North' || o.side === 'South' ? { x: 1, y: 0 } : { x: 0, y: 1 };
        const from = standsOutside(plan, l) ? { x: l.x, y: l.y } : null;
        let dx = from ? m.x - from.x : c.x - m.x, dy = from ? m.y - from.y : c.y - m.y;
        const d = Math.hypot(dx, dy) || 1;
        dx /= d; dy /= d;
        const half = o.w / 2;
        const a = { x: m.x - along.x * half, y: m.y - along.y * half }, z = { x: m.x + along.x * half, y: m.y + along.y * half };
        const far = (p: Point) => clampBox(b, { x: p.x + dx * len, y: p.y + dy * len });
        return { windowId: o.id, points: [a, z, far(z), far(a)].map((p) => ({ x: r3(p.x), y: r3(p.y) })) };
    });
}
