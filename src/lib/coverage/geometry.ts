/* Coverage math: what does this camera see on the floor plan?
   PURE. No AI, no network, no randomness, no React. Same input = same output.
   Reference + answer key: ~/StoryTown/render-tests/coverage-proof/plan.py. */

import { FOCAL_LENGTH_MAP, type FocalLengthId } from '@/lib/camera-vocabulary';
import type {
    Actor, ActorFacing, CameraSetup, FloorPlan, FrameThird, Point, Pronoun, VisibleWall,
} from './types';
import { backgroundWords } from './compass';

const DEG = Math.PI / 180;
/** Rays swept across the cone (plan.py uses 121). */
export const RAY_COUNT = 121;
/** Lens used when a setup has lens 'none' (mm 0): a normal 50 mm. */
export const DEFAULT_LENS_MM = 50;
/** Walls with less than this share of the background are left out of the prompt sentence. */
export const BACKGROUND_MIN_SHARE = 0.15;

/** Wrap any angle into (-180, 180]. */
export function wrapDeg(a: number): number {
    const w = ((((a + 180) % 360) + 360) % 360) - 180;
    return w === -180 ? 180 : w;
}

/** Bearing in degrees from p to q (0° = +x, 90° = +y). */
export function bearing(p: Point, q: Point): number {
    return Math.atan2(q.y - p.y, q.x - p.x) / DEG;
}

export function distance(p: Point, q: Point): number {
    return Math.hypot(q.x - p.x, q.y - p.y);
}

/** Job 28: THE one camera frame size, everywhere (plan cone, lens words, 3D set view, background crops): Full frame
 *  36 × 24 mm. The frame WIDTH (36 mm) sets every horizontal angle; a picture of another shape is a crop of the
 *  frame's full width (16:9 → height 36 × 9/16 = 20.25 mm), so the plan cone and the 3D view agree for any aspect. */
export const FRAME_MM = { w: 36, h: 24 } as const;
/** The frame size in the user's words. */
export const FRAME_LABEL = 'Full frame';

/** Horizontal field of view in degrees across the frame's 36 mm width. */
export function horizontalFov(mm: number): number {
    return (2 * Math.atan(FRAME_MM.w / 2 / mm)) / DEG;
}

/** Vertical field of view in degrees of a picture `aspect` (w/h) wide, cut from the frame's full width
 *  (default 3:2 = the whole 36 × 24 frame → 24 mm; 16:9 → 20.25 mm). */
export function verticalFov(mm: number, aspect: number = FRAME_MM.w / FRAME_MM.h): number {
    return (2 * Math.atan(FRAME_MM.w / aspect / 2 / mm)) / DEG;
}

/** Millimetres for a lens id; 'none' (0 mm) falls back to DEFAULT_LENS_MM. */
export function lensMm(lens: FocalLengthId | undefined): number {
    const mm = lens ? FOCAL_LENGTH_MAP[lens]?.mm ?? 0 : 0;
    return mm > 0 ? mm : DEFAULT_LENS_MM;
}

/** Degrees from the camera position to its aim point. */
export function cameraFacing(cam: CameraSetup): number {
    return bearing(cam, cam.aim);
}

/** Nearest wall hit by a ray from p at angle deg: distance t, wall, metres along wall from a. */
export function castRay(plan: FloorPlan, p: Point, deg: number): { t: number; wallId: string; alongM: number } | null {
    const dx = Math.cos(deg * DEG), dy = Math.sin(deg * DEG);
    let best: { t: number; wallId: string; alongM: number } | null = null;
    for (const w of plan.walls) {
        const ex = w.b.x - w.a.x, ey = w.b.y - w.a.y;
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((w.a.x - p.x) * ey - (w.a.y - p.y) * ex) / den;
        const u = ((w.a.x - p.x) * dy - (w.a.y - p.y) * dx) / den;
        if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6 && (best === null || t < best.t)) {
            best = { t, wallId: w.id, alongM: u * Math.hypot(ex, ey) };
        }
    }
    return best;
}

/** Walls the camera cone sees, biggest share first. `order` = left-to-right in frame (0 = leftmost). */
export function visibleWalls(plan: FloorPlan, cam: CameraSetup): VisibleWall[] {
    const face = cameraFacing(cam);
    const f = horizontalFov(lensMm(cam.lens));
    const spans = new Map<string, { min: number; max: number; dist: number[]; first: number; last: number }>();
    for (let i = 0; i < RAY_COUNT; i++) {
        // i = 0 is the frame-left edge: on the plan (y down) a smaller angle is to the camera's left.
        const h = castRay(plan, cam, face - f / 2 + (f * i) / (RAY_COUNT - 1));
        if (!h) continue;
        const sp = spans.get(h.wallId);
        if (!sp) spans.set(h.wallId, { min: h.alongM, max: h.alongM, dist: [h.t], first: i, last: i });
        else { sp.min = Math.min(sp.min, h.alongM); sp.max = Math.max(sp.max, h.alongM); sp.dist.push(h.t); sp.last = i; }
    }
    // t_fecded87: ray index → 0..1 across the frame (lens-true, as frameX). Neighbouring walls meet half-way between rays.
    const across = (i: number) => {
        const off = -f / 2 + (f * i) / (RAY_COUNT - 1);
        return 0.5 + Math.tan(off * DEG) / (2 * Math.tan((f / 2) * DEG));
    };
    const total = [...spans.values()].reduce((s, v) => s + (v.max - v.min), 0);
    const byFirst = [...spans.entries()].sort((a, b) => a[1].first - b[1].first);
    const out: VisibleWall[] = byFirst.map(([wallId, sp], order) => ({
        wallId,
        fromM: sp.min,
        toM: sp.max,
        // one-ray slivers have zero span; if every wall is a sliver, split evenly
        share: total > 0 ? (sp.max - sp.min) / total : 1 / spans.size,
        avgDistM: sp.dist.reduce((s, d) => s + d, 0) / sp.dist.length,
        order,
        frameFrom: sp.first === 0 ? 0 : across(sp.first - 0.5),
        frameTo: sp.last === RAY_COUNT - 1 ? 1 : across(sp.last + 0.5),
    }));
    return out.sort((a, b) => b.share - a.share || a.order - b.order);
}

/** Horizontal angle (deg) of a point off the lens axis; negative = frame-left. */
export function offAxisDeg(cam: CameraSetup, p: Point): number {
    return wrapDeg(bearing(cam, p) - cameraFacing(cam));
}

/** 0..1 across the frame (0 = frame-left), or null if the point is outside the cone. */
export function frameX(cam: CameraSetup, p: Point): number | null {
    const off = offAxisDeg(cam, p);
    const f = horizontalFov(lensMm(cam.lens));
    if (Math.abs(off) > f / 2) return null;
    return 0.5 + Math.tan(off * DEG) / (2 * Math.tan((f / 2) * DEG));
}

/**
 * t_4dcfdfab: WHO THE CAMERA SEES = the people placed in Blocking (`actorPositions`) whose dot is inside this
 * camera's cone (frameX !== null, the camera's OWN lens). Ordered by closeness to the frame centre, ties by id.
 * Ids, never array position. Pass the coverage AT the still's moment (prompt-bridge `seenInShot` does that).
 * Someone standing on the camera's own spot is not "seen". PURE.
 */
export function seenBy(cov: { setups: readonly CameraSetup[]; actorPositions: Record<string, Actor> }, setup: CameraSetup | string): string[] {
    const cam = typeof setup === 'string' ? cov.setups.find((s) => s.id === setup) : setup;
    if (!cam) return [];
    const hits: { id: string; d: number }[] = [];
    for (const a of Object.values(cov.actorPositions)) {
        if (Math.hypot(a.x - cam.x, a.y - cam.y) < 1e-6) continue;
        const x = frameX(cam, a);
        if (x !== null) hits.push({ id: a.id, d: Math.abs(x - 0.5) });
    }
    return hits.sort((p, q) => p.d - q.d || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0)).map((h) => h.id);
}

/** t_f7da2c22: a dot this close to the frame's left/right side (share of the width) is "(edge)" — half cut off. */
export const FRAME_EDGE = 0.1;

/** Thirds of the frame, cut at 0.36 / 0.64. */
export function frameThird(x: number): FrameThird {
    return x < 0.36 ? 'left' : x > 0.64 ? 'right' : 'centre';
}

/** Degrees from where the actor faces to where the camera stands (wrapped). >0 = the camera is on
    the actor's RIGHT (screen plan: a bigger angle turns right), so the actor looks toward frame-RIGHT. */
export function facingRelDeg(cam: Pick<CameraSetup, 'x' | 'y'>, actor: Actor): number {
    return wrapDeg(bearing(actor, cam) - actor.facingDeg);
}

/** Which way the actor faces relative to the camera. Profile side = where they look in frame.
    (C6a fixed a mirror: the camera on the actor's right sees them look toward frame-RIGHT.) */
export function actorFacingToCamera(cam: CameraSetup, actor: Actor): ActorFacing {
    const rel = facingRelDeg(cam, actor);
    if (Math.abs(rel) < 60) return 'toward';
    if (Math.abs(rel) > 120) return 'away';
    return rel > 0 ? 'profile-right' : 'profile-left';
}

/** C6a: the finer facing scale for placement words. */
export type FacingDetail = 'toward' | 'three-quarter-toward' | 'profile' | 'three-quarter-away' | 'away';
export type LookSide = 'left' | 'right';

export function facingDetail(cam: Pick<CameraSetup, 'x' | 'y'>, actor: Actor): { facing: FacingDetail; looks: LookSide | null } {
    const rel = facingRelDeg(cam, actor), r = Math.abs(rel);
    const looks: LookSide = rel > 0 ? 'right' : 'left';
    if (r < 25) return { facing: 'toward', looks: null };
    if (r < 60) return { facing: 'three-quarter-toward', looks };
    if (r <= 120) return { facing: 'profile', looks };
    if (r < 155) return { facing: 'three-quarter-away', looks };
    return { facing: 'away', looks: null };
}

const POSSESSIVE: Record<Pronoun, string> = { he: 'his', she: 'her', they: 'their' };
export const possessive = (p: Pronoun | undefined): string => POSSESSIVE[p ?? 'they'];

/** THE facing text table: describePlacement (picture prompt) AND placementWords read it. */
export const FACING_DETAIL_WORDS: Record<FacingDetail, (looks: LookSide, p: Pronoun) => string> = {
    'toward': () => 'facing the camera',
    'three-quarter-toward': (l) => `three-quarter to the camera, looking toward frame-${l}`,
    'profile': (l) => `in profile, looking toward frame-${l}`,
    'three-quarter-away': (l) => `three-quarter away from the camera, looking toward frame-${l}`,
    'away': (_l, p) => `with ${POSSESSIVE[p]} back to the camera`,
};

const FACING_WORDS: Record<ActorFacing, (p: Pronoun) => string> = {
    'toward': p => FACING_DETAIL_WORDS.toward('left', p),
    'away': p => FACING_DETAIL_WORDS.away('left', p),
    'profile-left': p => FACING_DETAIL_WORDS.profile('left', p),
    'profile-right': p => FACING_DETAIL_WORDS.profile('right', p),
};

export const THIRD_WORDS: Record<FrameThird, string> = {
    left: 'left third of the frame', centre: 'centre of the frame', right: 'right third of the frame',
};

/** "<subject> is behind the camera, not in the frame." / "<subject> is not in the frame." */
export const outOfFrameWords = (subject: string, behindCamera: boolean): string =>
    `${subject} is ${behindCamera ? 'behind the camera, not in the frame' : 'not in the frame'}.`;

/** The walls / sides that make the background (share > BACKGROUND_MIN_SHARE), biggest share first. */
export function backgroundSideIds(plan: FloorPlan, cam: CameraSetup): string[] {
    return visibleWalls(plan, cam).filter(w => w.share > BACKGROUND_MIN_SHARE).map(w => w.wallId);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Maya" / "WALT" are names → no article; "waiter" / "a cook" stays "the waiter". (Was "The Maya".) */
const who = (name: string) => (/^[A-Z]/.test(name.trim()) || /^(a|an|the)\s/i.test(name.trim()) ? name.trim() : `the ${name.trim()}`);

/** Plain-English placement for the picture prompt (C6 feeds this to the image model).
    One sentence per subject (by id, in the order given), then one background sentence. */
export function describePlacement(plan: FloorPlan, cam: CameraSetup, subjectIds: string[]): string {
    const words: string[] = [];
    for (const id of subjectIds) {
        const a = plan.actors.find(x => x.id === id);
        if (!a) continue; // unknown id: say nothing rather than invent a person
        const fx = frameX(cam, a);
        if (fx === null) {
            const behind = Math.abs(offAxisDeg(cam, a)) > 90;
            words.push(outOfFrameWords(cap(who(a.name)), behind));
            continue;
        }
        const facing = FACING_WORDS[actorFacingToCamera(cam, a)](a.pronoun ?? 'they');
        words.push(`${cap(who(a.name))} is in the ${THIRD_WORDS[frameThird(fx)]}, ${facing}, ${Math.round(distance(cam, a))} m from the camera.`);
    }
    // C4b: walls inside ("the East side"), compass sides outside ("looking North: the harbour") — text in compass.ts PLAN_WORDS
    const bg = backgroundWords(plan, backgroundSideIds(plan, cam));
    if (bg) words.push(bg);
    // out-of-frame lines read better last
    const inFrame = words.filter(w => !w.includes('not in the frame'));
    const outFrame = words.filter(w => w.includes('not in the frame'));
    return [...inFrame, ...outFrame].join(' ');
}
