/* ═══════════════════════════════════════════════════════════════
   Coverage C11: where something is on the floor plan, in FILM words (no coordinates).

     placeNounOf   "INT. CONCERT HALL - NIGHT" → "concert hall" (what we call the room)
     spotWords     one spot  → "by the West side" / "the corner of North and East" / "the middle of the hall"
     areaWords     an area   → "the back half of the concert hall, by the North side"
     pathWords     a walk    → "from the West side to the East side, across the front of the hall"

   The AD reads these back to the director (its voice rules forbid "(1,1) to (7,2.7)").
   "Back" = the top of the plan (wall 1 side), "front" = the camera side (wall 3), as on a stage.
   Side names come from compass.ts `sideLabel` — one text source. PURE, same input = same words.
   ═══════════════════════════════════════════════════════════════ */

import type { FloorPlan, Point } from './types';
import { roomBounds } from './blocking';
import { PLAN_WORDS, planSettingOf, sideLabel, type CompassSide } from './compass';

/** The room's own noun from the scene heading ("concert hall"); a plain fallback if it has none. */
export function placeNounOf(plan: FloorPlan, heading?: string | null): string {
    const fallback = planSettingOf(plan) === 'exterior' ? 'location' : 'room';
    const h = String(heading ?? '').trim();
    if (!h) return fallback;
    const place = h.replace(/^(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\/E\.?|INT\.?|EXT\.?)\s*/i, '').split(/\s+-\s+/)[0].trim();
    if (!place) return fallback;
    // "CONCERT HALL, BACKSTAGE" → the last part is where we are
    const last = place.split(',').map((s) => s.trim()).filter(Boolean).pop() ?? place;
    return last.toLowerCase();
}

type Edge = 0 | 1 | 2 | 3; // top (back), right, bottom (front), left

/** The wall / side on each edge of the plan, by where it is (never by array position). */
function edgeWallIds(plan: FloorPlan): Record<Edge, string | null> {
    const r = roomBounds(plan);
    const out: Record<Edge, string | null> = { 0: null, 1: null, 2: null, 3: null };
    for (const w of [...plan.walls].sort((a, b) => (a.id < b.id ? -1 : 1))) {
        const mx = (w.a.x + w.b.x) / 2, my = (w.a.y + w.b.y) / 2;
        const d = [my - r.minY, r.maxX - mx, r.maxY - my, mx - r.minX];
        const e = d.indexOf(Math.min(...d)) as Edge;
        if (out[e] === null) out[e] = w.id;
    }
    return out;
}

const wallWords = (plan: FloorPlan, e: Edge, edges: Record<Edge, string | null>): CompassSide | null => {
    const id = edges[e];
    return id ? sideLabel(plan, id) : null;
};

/** "near" a wall = within this share of the room's size (or 1.2 m, whichever is bigger). */
const NEAR_SHARE = 0.18;
const NEAR_MIN_M = 1.2;

/** One spot on the plan in words. */
export function spotWords(plan: FloorPlan, p: Point, place = 'room'): string {
    const r = roomBounds(plan);
    const W = r.maxX - r.minX, D = r.maxY - r.minY;
    const nearX = Math.max(W * NEAR_SHARE, Math.min(NEAR_MIN_M, W / 3)), nearY = Math.max(D * NEAR_SHARE, Math.min(NEAR_MIN_M, D / 3));
    const edges = edgeWallIds(plan);
    const near: Edge[] = [];
    if (p.y - r.minY <= nearY) near.push(0);
    else if (r.maxY - p.y <= nearY) near.push(2);
    if (r.maxX - p.x <= nearX) near.push(1);
    else if (p.x - r.minX <= nearX) near.push(3);
    const names = near.map((e) => wallWords(plan, e, edges)).filter((x): x is CompassSide => !!x);
    if (names.length === 2) return `the corner of ${names[0]} and ${names[1]}`;
    if (names.length === 1) return `by ${PLAN_WORDS.sideName(names[0])}`;
    const fy = (p.y - r.minY) / D;
    const depth = fy < 0.4 ? 'toward the back' : fy > 0.6 ? 'toward the front' : '';
    return `the middle of the ${place}${depth ? `, ${depth}` : ''}`;
}

/** An area (3+ corners) in words: how much of the room, where, and the walls it lies along. */
export function areaWords(plan: FloorPlan, points: readonly Point[], place = 'room'): string {
    if (points.length === 0) return `nowhere on the ${place}`;
    const r = roomBounds(plan);
    const W = r.maxX - r.minX, D = r.maxY - r.minY;
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const a = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    // the smallest band of the room that holds the whole area: back third / half, middle, front half / third
    const TOL = 0.05;
    const t0 = (a.minY - r.minY) / D, t1 = (a.maxY - r.minY) / D;
    const s0 = (a.minX - r.minX) / W, s1 = (a.maxX - r.minX) / W;
    const band =
        t1 <= 1 / 3 + TOL ? 'the back third' :
        t1 <= 1 / 2 + TOL ? 'the back half' :
        t0 >= 2 / 3 - TOL ? 'the front third' :
        t0 >= 1 / 2 - TOL ? 'the front half' :
        t0 >= 1 / 3 - TOL && t1 <= 2 / 3 + TOL ? 'the middle' : null;
    const oneSide = s1 <= 1 / 2 + TOL || s0 >= 1 / 2 - TOL;
    const what = band ? `${band} of the ${place}` : oneSide ? `one side of the ${place}` : `most of the ${place}`;
    // walls the area lies along (an area that spans the room from one side to the other names neither)
    const edges = edgeWallIds(plan);
    const gapX = W * 0.2, gapY = D * 0.2;
    const along: Edge[] = [];
    const top = a.minY - r.minY <= gapY, bottom = r.maxY - a.maxY <= gapY;
    const left = a.minX - r.minX <= gapX, right = r.maxX - a.maxX <= gapX;
    if (top !== bottom) along.push(top ? 0 : 2);
    if (left !== right) along.push(right ? 1 : 3);
    const names = along.map((e) => wallWords(plan, e, edges)).filter((x): x is CompassSide => !!x);
    if (names.length === 2) return `${what}, by the ${names[0]} and ${names[1]} sides`;
    return names.length ? `${what}, by ${PLAN_WORDS.sideName(names[0])}` : what;
}

/** A walk-through in words: where it starts and ends, and the part of the room it crosses. */
export function pathWords(plan: FloorPlan, start: Point, end: Point, place = 'room'): string {
    const r = roomBounds(plan);
    const D = r.maxY - r.minY;
    const fy = ((start.y + end.y) / 2 - r.minY) / D;
    const band = fy < 0.4 ? 'the back' : fy > 0.6 ? 'the front' : 'the middle';
    return `from ${bare(spotWords(plan, start, place))} to ${bare(spotWords(plan, end, place))}, across ${band} of the ${place}`;
}

/** A spot's words after "toward" / "from" / "to": "by the South side" → "the South side". */
export const bare = (s: string) => s.replace(/^(?:by|at|on|in) /, '');
