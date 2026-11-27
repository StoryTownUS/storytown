/* ═══════════════════════════════════════════════════════════════
   t_6b49b1b5 — THE 3D SET'S SHARP AREA (what the Main picture saw). PURE.

   Owner (2026-10-31): the 3D set is sharpest where the Main picture looked — in front of the set camera
   (room.camX / camY), inside its view, at middle distance. Behind the camera, far corners and reverse angles
   were never photographed, so they come out soft (1D at 200mm = a soft window).

     sharpZone(room, origin?)        → the Main picture's view cone from (camX, camY) looking North (up the plan,
                                       −y), ±`SHARP_HALF_FOV_DEG` (or ±room.fovDeg/2 when stored), from
                                       `SHARP_NEAR_M` to `SHARP_FAR_M`, clipped to the walls. Plan metres;
                                       `origin` = the plan's room min corner (the set room's origin).
     inSharpZone(zone, pt)           → inside that polygon
     viewSharpness(zone, cam, subj?) → 'good' = camera within `SHARP_CAM_REACH_M` of the set camera AND aim within
                                       ±`SHARP_AIM_TOL_DEG` of North AND its subject (default: the aim point) in the
                                       zone; else 'soft'
     sharpZoneForPlan(plan, set, id) → the zone on THIS plan, or null (the plan is not the set's room / no ready
                                       measured set) — never a guess

   No AI, no network, no randomness: same room = same zone.
   ═══════════════════════════════════════════════════════════════ */

import type { FloorPlan, Point } from '@/lib/coverage/types';
import type { SetRoom } from './measure-room';
import { setRoomId } from '@/lib/coverage/room-apply';

export const SHARP_HALF_FOV_DEG = 35;
export const SHARP_NEAR_M = 1.0;
export const SHARP_FAR_M = 9;
export const SHARP_CAM_REACH_M = 3;
export const SHARP_AIM_TOL_DEG = 60;
/** Arc points per edge (fixed: same zone every time). */
const ARC_STEPS = 12;

/** THE words (shot card / shot row, diagram tooltip). Film words, never code names. */
export const SHARP_ZONE_TITLE = 'Sharpest part of the 3D set';
export const SOFT_VIEW_WORDS = 'Outside the 3D set\'s sharp area — background will be soft.';

export type ViewSharpness = 'good' | 'soft';

export interface SharpZone {
    /** The set camera (where the Main picture was taken), plan metres. */
    cam: Point;
    /** The cone clipped to the walls, plan metres. Empty = the room leaves no sharp area. */
    polygon: Point[];
    /** Its area centre (what staging leans toward among equal choices). */
    middle: Point;
}

const DEG = Math.PI / 180;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6 + 0;

/** Clip a polygon (any shape) to an axis box — Sutherland–Hodgman (the box is convex). */
function clipToBox(poly: Point[], minX: number, minY: number, maxX: number, maxY: number): Point[] {
    const edges: [(p: Point) => boolean, (a: Point, b: Point) => Point][] = [
        [(p) => p.x >= minX, (a, b) => ({ x: minX, y: a.y + ((b.y - a.y) * (minX - a.x)) / (b.x - a.x) })],
        [(p) => p.x <= maxX, (a, b) => ({ x: maxX, y: a.y + ((b.y - a.y) * (maxX - a.x)) / (b.x - a.x) })],
        [(p) => p.y >= minY, (a, b) => ({ x: a.x + ((b.x - a.x) * (minY - a.y)) / (b.y - a.y), y: minY })],
        [(p) => p.y <= maxY, (a, b) => ({ x: a.x + ((b.x - a.x) * (maxY - a.y)) / (b.y - a.y), y: maxY })],
    ];
    let out = poly;
    for (const [inside, cut] of edges) {
        const src = out; out = [];
        for (let i = 0; i < src.length; i++) {
            const a = src[i], b = src[(i + 1) % src.length];
            if (inside(b)) { if (!inside(a)) out.push(cut(a, b)); out.push(b); }
            else if (inside(a)) out.push(cut(a, b));
        }
        if (!out.length) break;
    }
    return out;
}

function areaCentre(poly: readonly Point[]): Point {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length];
        const k = p.x * q.y - q.x * p.y;
        a += k; cx += (p.x + q.x) * k; cy += (p.y + q.y) * k;
    }
    if (Math.abs(a) < 1e-12) {
        const n = Math.max(1, poly.length);
        return { x: poly.reduce((s, p) => s + p.x, 0) / n, y: poly.reduce((s, p) => s + p.y, 0) / n };
    }
    return { x: cx / (3 * a), y: cy / (3 * a) };
}

/** The Main picture's sharp area on the plan. `room.fovDeg` (when a set ever stores it) = the full horizontal view. */
export function sharpZone(room: Pick<SetRoom, 'w' | 'd' | 'camX' | 'camY'> & { fovDeg?: number }, origin: Point = { x: 0, y: 0 }): SharpZone {
    const cam = { x: origin.x + room.camX, y: origin.y + room.camY };
    const half = (room.fovDeg && room.fovDeg > 0 && room.fovDeg < 180 ? room.fovDeg / 2 : SHARP_HALF_FOV_DEG) * DEG;
    // North = −y; θ measured from North, + = East.
    const at = (r: number, t: number): Point => ({ x: cam.x + r * Math.sin(t), y: cam.y - r * Math.cos(t) });
    const ring: Point[] = [];
    for (let i = 0; i <= ARC_STEPS; i++) ring.push(at(SHARP_FAR_M, -half + (2 * half * i) / ARC_STEPS));
    for (let i = ARC_STEPS; i >= 0; i--) ring.push(at(SHARP_NEAR_M, -half + (2 * half * i) / ARC_STEPS));
    const polygon = clipToBox(ring, origin.x, origin.y, origin.x + room.w, origin.y + room.d).map((p) => ({ x: r6(p.x), y: r6(p.y) }));
    const m = polygon.length ? areaCentre(polygon) : cam;
    return { cam: { x: r6(cam.x), y: r6(cam.y) }, polygon, middle: { x: r6(m.x), y: r6(m.y) } };
}

/** Inside the sharp area (ray casting; on the edge may go either way). */
export function inSharpZone(zone: Pick<SharpZone, 'polygon'>, pt: Point): boolean {
    const P = zone.polygon;
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const a = P[i], b = P[j];
        if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

/** Will this camera's background come from the sharp part of the set? `subject` defaults to the aim point. */
export function viewSharpness(zone: SharpZone, camera: Point & { aim: Point }, subject?: Point): ViewSharpness {
    if (Math.hypot(camera.x - zone.cam.x, camera.y - zone.cam.y) > SHARP_CAM_REACH_M + 1e-9) return 'soft';
    const hx = camera.aim.x - camera.x, hy = camera.aim.y - camera.y;
    const len = Math.hypot(hx, hy);
    if (len < 1e-9) return 'soft';
    const offNorth = Math.acos(Math.max(-1, Math.min(1, -hy / len))) / DEG;
    if (offNorth > SHARP_AIM_TOL_DEG + 1e-9) return 'soft';
    return inSharpZone(zone, subject ?? camera.aim) ? 'good' : 'soft';
}

/** The sharp area on THIS plan: only when the plan is the location's own set room and the set is ready + measured. */
export function sharpZoneForPlan(
    plan: Pick<FloorPlan, 'walls' | 'roomId'>,
    set: { status?: string; room?: Pick<SetRoom, 'w' | 'd' | 'camX' | 'camY'> & { fovDeg?: number } } | undefined,
    locationId: string | null | undefined,
): SharpZone | null {
    if (!set || set.status !== 'ready' || !set.room || !locationId || !plan.walls.length) return null;
    if (plan.roomId !== setRoomId(locationId)) return null;
    const o = { x: Math.min(...plan.walls.flatMap((w) => [w.a.x, w.b.x])), y: Math.min(...plan.walls.flatMap((w) => [w.a.y, w.b.y])) };
    return sharpZone(set.room, o);
}
