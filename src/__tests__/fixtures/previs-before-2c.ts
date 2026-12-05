/* FROZEN COPY of src/lib/set3d/previs.ts as it was BEFORE previs-2c-steps (git 17e73e21) — previs-steps-lock proves an
   old shot (no step list, no camera keys) plays identically. Never edit. */
/* ═══════════════════════════════════════════════════════════════
   previs-2-play (owner GO 2026-11-30) — THE pose of everything in a shot at time t. PURE: no three.js, no store, no
   clock, no randomness — same input = same output, so Play (the set viewer) and Print (piece 3, frame by frame) draw
   the SAME shot.

     previsFrameAt(cov, lineId, tS, ctx)   camera {pos, aim, lensMm, heightM} + each person {pos, facing, movementId,
                                           clipTimeS} at tS seconds into the shot (clamped to 0..length)
     previsLengthOf(ctx)                   the shot's length (its row's seconds; none = 5 s, `set: false`)
     clipRateOf(groundMps, clip, heightM)  a walk clip's speed so the feet keep up with the floor (clamped 0.6–1.6)

   Reads what the Blocking saved, never writes: the camera START → END (dance.ts cameraMoveOf, the 2D path shapes:
   straight / curve / circle around / zigzag / turn in place), each person's start → end walk (shotStartState, walk
   shape kept: the 2D's curveControl / zigzagPoints), their Action (personMovement). Plan → set world only through
   lib/coverage/set-view (setCameraFor = the SAME camera as the shot's background / the room's "Back to the shot").
   easeInOut is lifted from components/blocking-editor/cameraMoves.ts (Studio-era; it now imports it from here).
   ═══════════════════════════════════════════════════════════════ */

import type { SceneCoverage } from '@/lib/coverage/model';
import type { Point } from '@/lib/coverage/types';
import { bearing } from '@/lib/coverage/geometry';
import { cameraMoveOf, shotStartState, type ActorSpot, type CameraPose } from '@/lib/coverage/dance';
import { curveControl, zigzagPoints } from '@/lib/coverage/move-direction';
import { setCameraFor, worldPointOfPlan, yawOfPlanFacing, type Vec3 } from '@/lib/coverage/set-view';
import type { LocationSet3D } from '@/lib/coverage/location-set';
import { personMovement, WALK_MOVEMENT_ID } from '@/lib/set3d/movements';

/** A shot with no length on its row plays this long (= lib/shot-display DEFAULT_SHOT_DURATION). */
export const PREVIS_DEFAULT_LENGTH_S = 5;
/** A walk clip's speed is kept inside this (feet slide a little past it; the path still ends on time). */
export const CLIP_RATE_MIN = 0.6;
export const CLIP_RATE_MAX = 1.6;
/** Seconds a walker takes to turn from their start facing into the path, and from the path to their end facing. */
export const PREVIS_TURN_S = 0.4;
/** Under this (metres) a "walk" is a shuffle: they stay on their spot and only turn. */
export const PREVIS_STAYS_PUT_M = 0.05;

/** Clips that travel: how fast the feet move over the floor at normal speed, metres / second, for the mannequin at
 *  `TRAVEL_SPEED_AT_M` tall — measured from public/motion/quaternius-ual-standard.glb (median planted-foot speed;
 *  the lock test measures it again from the file). A person of another height covers ground in proportion. */
export const TRAVEL_SPEED_MPS: Readonly<Record<string, number>> = {
    'ual:Walk_Loop': 0.98,
    'ual:Walk_Formal_Loop': 1.03,
    'ual:Jog_Fwd_Loop': 1.57,
    'ual:Sprint_Loop': 2.15,
    'ual:Crouch_Fwd_Loop': 0.63,
    'ual:Swim_Fwd_Loop': 0.54,
};
/** The mannequin's own height in the file (mannequin.ts rigHeight) — what TRAVEL_SPEED_MPS was measured at. */
export const TRAVEL_SPEED_AT_M = 1.83;

/** ease-in-out (quadratic) — lifted from components/blocking-editor/cameraMoves.ts (one copy, used by both). */
export const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export interface PrevisContext {
    /** The scene's script line ids in order (continuity: where the shot before left everyone). */
    scriptLineIds: readonly string[];
    /** The shot row's seconds; missing / 0 = PREVIS_DEFAULT_LENGTH_S. */
    lengthS?: number | null;
    /** The shot's lens, camera height and tilt (its background's camera: background-crop cropForShot). */
    lensMm: number;
    heightM: number;
    tiltDeg: number;
    /** previs-2b: a level shot on a much shorter / taller person looks at their head (background-crop aimHeightM). */
    aimHeightM?: number;
    set: Pick<LocationSet3D, 'status' | 'room'>;
    locationId: string;
    /** Person id → height in metres (lib/set3d/bodies personBody); missing = 1.75. */
    heights?: Readonly<Record<string, number>>;
}

export interface PrevisCamera { pos: Vec3; aim: Vec3; lensMm: number; heightM: number; vFovDeg: number }
export interface PrevisPerson {
    id: string;
    /** On the set's floor (three.js world x, z; metres). */
    pos: { x: number; z: number };
    /** Set yaw, degrees (0 North, 90 East — set-files SetPose). */
    facing: number;
    /** The clip to play (their Action; a walker whose Action doesn't travel plays Walk). */
    movementId: string;
    /** Where in that clip they are (seconds; the mixer loops a loop and holds a one-off). */
    clipTimeS: number;
    /** The clip's speed (1 = as made; a walk matches the floor, CLIP_RATE_MIN..MAX). */
    clipRate: number;
    walking: boolean;
}
export interface PrevisFrame { tS: number; lengthS: number; camera: PrevisCamera; people: PrevisPerson[] }

/** The shot's length: its row's seconds, else 5 s and `set: false` (the bar says "5 s (no length set)"). */
export function previsLengthOf(ctx: Pick<PrevisContext, 'lengthS'>): { seconds: number; set: boolean } {
    const s = Number(ctx.lengthS);
    return Number.isFinite(s) && s > 0 ? { seconds: s, set: true } : { seconds: PREVIS_DEFAULT_LENGTH_S, set: false };
}

/** A travelling clip's speed for a ground speed (m/s) and a person's height: groundSpeed / the clip's own speed,
 *  clamped CLIP_RATE_MIN..MAX. A clip that doesn't travel = 1. */
export function clipRateOf(groundMps: number, movementId: string, heightM = 1.75): number {
    const native = TRAVEL_SPEED_MPS[movementId];
    if (!native) return 1;
    const own = native * (heightM / TRAVEL_SPEED_AT_M);
    return Math.min(CLIP_RATE_MAX, Math.max(CLIP_RATE_MIN, groundMps / own));
}

/* ─── paths (the 2D's shapes) as polylines, walked by distance ─── */

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerpP = (a: Point, b: Point, u: number): Point => ({ x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u) });
/** Shortest turn from a to b (degrees), a + d·u. */
const lerpDeg = (a: number, b: number, u: number) => a + ((((b - a) % 360) + 540) % 360 - 180) * u;
const BEZIER_STEPS = 32;

function quad(s: Point, c: Point, e: Point): Point[] {
    return Array.from({ length: BEZIER_STEPS + 1 }, (_, i) => {
        const u = i / BEZIER_STEPS;
        return { x: (1 - u) * (1 - u) * s.x + 2 * (1 - u) * u * c.x + u * u * e.x, y: (1 - u) * (1 - u) * s.y + 2 * (1 - u) * u * c.y + u * u * e.y };
    });
}

/** The 2D drawing's path from s to e (BlockingDiagram pathD / walkD), as points. */
function pathPoints(s: Point, e: Point, shape: string | undefined): Point[] {
    if (shape === 'curve') return quad(s, curveControl(s, e), e);
    if (shape === 'zigzag') return zigzagPoints(s, e).length > 1 ? zigzagPoints(s, e) : [s, e];
    return [s, e];
}

interface Walked { pts: Point[]; cum: number[]; length: number }
function walked(pts: Point[]): Walked {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    return { pts, cum, length: cum[cum.length - 1] };
}
/** The point `d` metres along, and the path's heading there (plan degrees). */
function along(w: Walked, d: number): { p: Point; deg: number } {
    const n = w.pts.length;
    if (n < 2 || w.length <= 0) return { p: w.pts[0], deg: 0 };
    const dd = Math.max(0, Math.min(w.length, d));
    let i = 1;
    while (i < n - 1 && w.cum[i] < dd) i++;
    const seg = w.cum[i] - w.cum[i - 1];
    const u = seg > 0 ? (dd - w.cum[i - 1]) / seg : 0;
    return { p: lerpP(w.pts[i - 1], w.pts[i], u), deg: bearing(w.pts[i - 1], w.pts[i]) };
}

/* ─── the camera ─── */

/** The plan camera at eased progress e (0..1) along the shot's move. No move = its setup spot, held. */
function cameraPoseAt(cov: SceneCoverage, lineId: string, e: number): CameraPose {
    const m = cameraMoveOf(cov, lineId);
    if (!m) {
        const line = cov.lines.find((l) => l.id === lineId);
        const s = cov.setups.find((x) => x.id === line?.setupId);
        if (!s) throw new Error('This shot has no camera on the floor plan yet — place it in Blocking first.');
        return { x: s.x, y: s.y, aim: { x: s.aim.x, y: s.aim.y } };
    }
    const { start: s, end: t } = m;
    if (e <= 0) return s;
    if (e >= 1) return t;
    let at: Point;
    if (m.path === 'turn') at = { x: s.x, y: s.y };
    else if (m.path === 'circle') {
        // ponytail: round the start's aim point (the 2D arc's radius), the short way, radius eased start → end.
        // The 2D's SVG arc picks another centre only when the end is off that circle.
        const c = s.aim;
        const a0 = bearing(c, s), a1 = bearing(c, t);
        const r = lerp(Math.hypot(s.x - c.x, s.y - c.y), Math.hypot(t.x - c.x, t.y - c.y), e);
        const a = lerpDeg(a0, a1, e) * Math.PI / 180;
        at = { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
    } else {
        const w = walked(pathPoints(s, t, m.path));
        at = along(w, w.length * e).p;
    }
    // what it looks at: round the circle = its aim point eased; else the look turns (shortest way) + its distance eases
    if (m.path === 'circle') return { ...at, aim: lerpP(s.aim, t.aim, e) };
    const d = lerp(Math.hypot(s.aim.x - s.x, s.aim.y - s.y), Math.hypot(t.aim.x - t.x, t.aim.y - t.y), e) || 1;
    const deg = lerpDeg(bearing(s, s.aim), bearing(t, t.aim), e) * Math.PI / 180;
    return { ...at, aim: { x: at.x + Math.cos(deg) * d, y: at.y + Math.sin(deg) * d } };
}

/* ─── people ─── */

function personAt(start: ActorSpot, end: ActorSpot | undefined, tS: number, T: number, saved: string | undefined, heightM: number) {
    const w = end ? walked(pathPoints(start, end, end.path)) : null;
    const walks = !!w && w.length >= PREVIS_STAYS_PUT_M;
    const action = personMovement(saved, !!end);
    if (!end) return { p: { x: start.x, y: start.y }, deg: start.facingDeg, movementId: action.id, clipTimeS: tS, clipRate: 1, walking: false };
    if (tS >= T) return { p: { x: end.x, y: end.y }, deg: end.facingDeg, ...walkClip() };
    if (!walks) {
        const u = easeInOut(T > 0 ? tS / T : 1);
        return { p: lerpP(start, end, u), deg: lerpDeg(start.facingDeg, end.facingDeg, u), movementId: action.id, clipTimeS: tS, clipRate: 1, walking: false };
    }
    const u = T > 0 ? tS / T : 1;
    const { p, deg: path } = along(w!, w!.length * u);
    // facing: start facing → the path over the first PREVIS_TURN_S, the path → end facing over the last
    const turn = Math.min(PREVIS_TURN_S, T / 3);
    const deg = tS < turn ? lerpDeg(start.facingDeg, path, tS / turn)
        : tS > T - turn ? lerpDeg(path, end.facingDeg, (tS - (T - turn)) / turn) : path;
    return { p, deg, ...walkClip() };

    function walkClip() {
        if (!walks) return { movementId: action.id, clipTimeS: tS, clipRate: 1, walking: false };
        const id = TRAVEL_SPEED_MPS[action.id] ? action.id : WALK_MOVEMENT_ID;
        const rate = clipRateOf(w!.length / T, id, heightM);
        return { movementId: id, clipTimeS: tS * rate, clipRate: rate, walking: tS < T };
    }
}

/** The clip a person plays for the whole shot (the room builds their mannequin with it): their Action, or Walk when
 *  they walk a path and their Action doesn't travel. */
export function previsMovementOf(saved: string | undefined | null, start: Point, end: ActorSpot | undefined): string {
    const action = personMovement(saved, !!end);
    if (!end || walked(pathPoints(start, end, end.path)).length < PREVIS_STAYS_PUT_M) return action.id;
    return TRAVEL_SPEED_MPS[action.id] ? action.id : WALK_MOVEMENT_ID;
}

/**
 * THE pose of everything in shot `lineId` at `tS` seconds (clamped to 0..length). t = 0 = the shot's START (camera
 * start, everyone at their start spot + facing); t = length = its END (camera end, walkers on their end spot + end
 * facing). Throws in plain words (no camera, the plan is not the set's room).
 */
export function previsFrameAt(cov: SceneCoverage, lineId: string, tS: number, ctx: PrevisContext): PrevisFrame {
    const T = previsLengthOf(ctx).seconds;
    const t = Math.max(0, Math.min(T, Number.isFinite(tS) ? tS : 0));
    const pose = cameraPoseAt(cov, lineId, easeInOut(t / T));
    const cam = setCameraFor({ pose, lensMm: ctx.lensMm, heightM: ctx.heightM, tiltDeg: ctx.tiltDeg, aimHeightM: ctx.aimHeightM }, cov.floorPlan, ctx.set, ctx.locationId);
    const st = shotStartState(cov, lineId, ctx.scriptLineIds);
    const people = st.actors.map((a): PrevisPerson => {
        const h = ctx.heights?.[a.id] ?? 1.75;
        const r = personAt(a.start, a.end, t, T, cov.actorActions?.[lineId]?.[a.id], h);
        return {
            id: a.id, pos: worldPointOfPlan(r.p, cov.floorPlan, ctx.set, ctx.locationId), facing: yawOfPlanFacing(r.deg),
            movementId: r.movementId, clipTimeS: r.clipTimeS, clipRate: r.clipRate, walking: r.walking,
        };
    });
    return { tS: t, lengthS: T, camera: { pos: cam.position, aim: cam.look, lensMm: ctx.lensMm, heightM: ctx.heightM, vFovDeg: cam.vFovDeg }, people };
}
