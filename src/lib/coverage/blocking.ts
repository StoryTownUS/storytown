/* ═══════════════════════════════════════════════════════════════
   Coverage C4: the blocking plan's PURE math (plan §6, §16 Simple column).

     defaultFloorPlan   a scene with no room gets a rectangle, walls 1-4 (clockwise from the top)
     wedgeAngleDeg      lens → field-of-view wedge (C1 horizontalFov: 24mm≈74°, 50mm≈40°…)
     defaultActorSpots  ONE spot per character for the scene (two people face each other)
     autoPlaceCameras   setups with no spot yet → triangle principle: wide farther back,
                        close nearer, ALL on one side of the actor line (the 180° check passes)
     autoBlockScene     all three at once on a SceneCoverage (returns the SAME object if nothing to do)
     resizeRoom         (C11) the width / depth fields: walls move, everything keeps its place
     (the 15-inch page layout moved to layout.ts — coverageLayout)

   PURE: no React, no store, no randomness. Same input = same answer. Ids, never positions.
   ═══════════════════════════════════════════════════════════════ */

import type { Framing, Scene } from '@/lib/schema';
import type { FocalLengthId } from '@/lib/camera-vocabulary';
import type { Actor, CameraSetup, FloorPlan, Point } from './types';
import { cameraFacing, horizontalFov, lensMm } from './geometry';
import { simpleSizeOf, type SimpleSize } from './lining';
import { setActorPosition, updateSetup, type SceneCoverage } from './model';
import { rectSides, sceneSettingOf } from './compass';
import { viewSharpness, type SharpZone } from '@/lib/set3d/sharp-zone';

const DEG = Math.PI / 180;

/* ─── Room ─── */

/** The Simple room when a scene has none yet (metres). Sets the scale; doesn't need to be exact. */
export const DEFAULT_ROOM = { widthM: 8, depthM: 6 } as const;

/** C4b: the Simple open ground of an outside scene (metres) — a bit bigger than a room. */
export const DEFAULT_GROUND = { widthM: 12, depthM: 9 } as const;

/** C11: big places get a big room — a symphony hall is not an 8 × 6 m room. First match wins (THE table). */
export const VENUE_ROOMS: readonly { words: RegExp; widthM: number; depthM: number }[] = [
    { words: /\b(STADIUM|ARENA|CATHEDRAL|HANGAR|WAREHOUSE|FACTORY)\b/, widthM: 40, depthM: 30 },
    { words: /\b(HALL|THEATRE|THEATER|AUDITORIUM|OPERA|CHURCH|BALLROOM|GYM|GYMNASIUM|CONCERT)\b/, widthM: 24, depthM: 18 },
    { words: /\b(RESTAURANT|BAR|CLUB|LOBBY|STUDIO|CLASSROOM|SHOP|STORE|CAFE)\b/, widthM: 12, depthM: 9 },
];

/** The default size for a scene heading: a venue word in the place decides, else the Simple room / ground. */
export function defaultRoomSize(heading?: string | null): { widthM: number; depthM: number } {
    const place = String(heading ?? '').toUpperCase().split(/\s+-\s+/)[0];
    const venue = VENUE_ROOMS.find((v) => v.words.test(place));
    if (venue) return { widthM: venue.widthM, depthM: venue.depthM };
    return sceneSettingOf(heading) === 'exterior' ? { ...DEFAULT_GROUND } : { ...DEFAULT_ROOM };
}

/**
 * The plan a scene gets when it has none (C4b: the heading decides inside / outside).
 * Inside: a rectangle room, walls 1-4 clockwise from the top (1 top, 2 right, 3 bottom, 4 left).
 * Outside (EXT / I/E / INT./EXT.): open ground, 4 compass SIDES side-north/east/south/west on the
 * same edges — C1 rays hit them like walls; the panel draws them dashed. Both: compass North up.
 */
export function defaultFloorPlan(
    scene: Pick<Scene, 'id'> & { heading?: string | null },
    size?: { widthM: number; depthM: number },
): FloorPlan {
    const setting = sceneSettingOf(scene.heading);
    const { widthM: W, depthM: D } = size ?? defaultRoomSize(scene.heading);
    if (!(W > 0 && D > 0)) throw new Error('A room needs a width and a depth bigger than zero.');
    return {
        id: `plan-${scene.id}`,
        walls: rectSides({ minX: 0, minY: 0, maxX: W, maxY: D }, setting),
        actors: [],
        setting,
        northDeg: 0,
    };
}

/** A plan with no walls = no room yet. */
export const hasRoom = (plan: FloorPlan): boolean => plan.walls.length > 0;

export interface RoomBounds { minX: number; minY: number; maxX: number; maxY: number }

/** The box around every wall (the Simple room is that box). */
export function roomBounds(plan: FloorPlan): RoomBounds {
    if (!hasRoom(plan)) throw new Error('This scene has no room yet.');
    const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x]), ys = plan.walls.flatMap((w) => [w.a.y, w.b.y]);
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

export function insideRoom(plan: FloorPlan, p: Point): boolean {
    const r = roomBounds(plan);
    return p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY;
}

/** Keep a point inside the room (the drag handler uses it before it calls an action). */
export function clampToRoom(plan: FloorPlan, p: Point, marginM = 0): Point {
    const r = roomBounds(plan);
    return {
        x: Math.min(r.maxX - marginM, Math.max(r.minX + marginM, p.x)),
        y: Math.min(r.maxY - marginM, Math.max(r.minY + marginM, p.y)),
    };
}

/* ─── Cameras ─── */

/** A setup seeded from a shot / drawn in the margin has no spot yet: x=y=0 and aim (0,-1) (C2/C3). */
export function hasSpot(s: Pick<CameraSetup, 'x' | 'y' | 'aim'>): boolean {
    return !(s.x === 0 && s.y === 0 && s.aim.x === 0 && s.aim.y === -1);
}

/** Width of the field-of-view wedge, degrees (no lens = 50 mm). */
export function wedgeAngleDeg(lens: FocalLengthId | undefined): number {
    return horizontalFov(lensMm(lens));
}

/** The wedge as [camera, frame-left edge end, frame-right edge end], `lengthM` long. */
export function wedgePoints(cam: Pick<CameraSetup, 'x' | 'y' | 'aim' | 'lens'>, lengthM: number): [Point, Point, Point] {
    const f = cameraFacing(cam as CameraSetup), h = wedgeAngleDeg(cam.lens) / 2;
    const at = (deg: number): Point => ({ x: cam.x + lengthM * Math.cos(deg * DEG), y: cam.y + lengthM * Math.sin(deg * DEG) });
    return [{ x: cam.x, y: cam.y }, at(f - h), at(f + h)];
}

/** How far back from its subject each Simple size stands (metres). Wide farthest. */
export const CAMERA_DISTANCE_M: Readonly<Record<SimpleSize, number>> = {
    wide: 4.5, medium: 2.8, close: 1.7, 'extreme-close': 1.1,
};

const WALL_MARGIN = 0.3;
const MIN_SIDE = 0.3;

/** The actor line: through the first two actors (by id). One actor → a line across the plan through them. */
export function actorLine(actors: readonly Actor[]): { a: Point; b: Point } {
    const s = [...actors].sort((p, q) => (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
    if (s.length === 0) throw new Error('No actors on the plan yet.');
    const a = s[0];
    const b = s.find((x) => x.id !== a.id && (x.x !== a.x || x.y !== a.y));
    return b ? { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : { a: { x: a.x, y: a.y }, b: { x: a.x + 1, y: a.y } };
}

const centroid = (ps: readonly Point[]): Point => ({
    x: ps.reduce((t, p) => t + p.x, 0) / ps.length,
    y: ps.reduce((t, p) => t + p.y, 0) / ps.length,
});

const byCut = (a: CameraSetup, b: CameraSetup) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Spots for every setup that has none (setups WITH a spot are left out of the answer).
 * Triangle principle: the camera stands on the camera side of the actor line, back from its
 * subject by its size (wide farthest, extreme close nearest); a single on one of two people
 * shifts toward the other one (over the shoulder), still on the same side. Kept inside the room.
 */
export function autoPlaceCameras(
    plan: FloorPlan,
    actors: readonly Actor[],
    setups: readonly CameraSetup[],
    opts: { sharp?: SharpZone | null } = {},
): Record<string, Pick<CameraSetup, 'x' | 'y' | 'aim'>> {
    const sharp = opts.sharp && opts.sharp.polygon.length ? opts.sharp : undefined;
    const r = roomBounds(plan);
    const roomMid = { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 };
    const line = actors.length ? actorLine(actors) : { a: roomMid, b: { x: roomMid.x + 1, y: roomMid.y } };
    const L = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
    const u = { x: (line.b.x - line.a.x) / L, y: (line.b.y - line.a.y) / L };
    // camera side = the normal pointing down the plan (toward wall 3); a vertical line → to the right
    let n = { x: -u.y, y: u.x };
    if (n.y < 0 || (n.y === 0 && n.x < 0)) n = { x: -n.x, y: -n.y };
    const all = actors.length ? centroid(actors) : roomMid;

    const out: Record<string, Pick<CameraSetup, 'x' | 'y' | 'aim'>> = {};
    const inside = (p: Point) => p.x >= r.minX + WALL_MARGIN && p.x <= r.maxX - WALL_MARGIN && p.y >= r.minY + WALL_MARGIN && p.y <= r.maxY - WALL_MARGIN;
    const sideOf = (p: Point) => (p.x - line.a.x) * n.x + (p.y - line.a.y) * n.y;
    // C11: every camera icon keeps its distance from every other one (placed before or now)
    const taken: Point[] = setups.filter(hasSpot).map((s) => ({ x: s.x, y: s.y }));
    const free = (p: Point) => taken.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= MIN_CAMERA_GAP_M - 1e-9);
    const nDeg = Math.atan2(n.y, n.x);
    for (const s of [...setups].sort(byCut)) {
        if (hasSpot(s)) continue;
        const subs = actors.filter((a) => s.subjectIds.includes(a.id));
        const target = subs.length ? centroid(subs) : all;
        const d0 = CAMERA_DISTANCE_M[simpleSizeOf(s.framing as Framing)];
        // over the shoulder: a single on one of several people leans toward the others
        let l0 = 0;
        if (subs.length > 0 && subs.length < actors.length) {
            const others = centroid(actors.filter((a) => !s.subjectIds.includes(a.id)));
            const along = (others.x - target.x) * u.x + (others.y - target.y) * u.y;
            l0 = Math.sign(along) * Math.min(Math.abs(along) * 0.5, d0 * 0.6);
        }
        const off = sideOf(target); // target's own side offset
        // the ideal spot: back by its size (wide farthest), on the camera side
        const dIdeal = Math.max(d0, MIN_SIDE - off);
        const v = { x: n.x * dIdeal + u.x * l0, y: n.y * dIdeal + u.y * l0 };
        const r0 = Math.hypot(v.x, v.y), a0 = Math.atan2(v.y, v.x);
        // C11: spread along the safe side — swing round the subject at the same distance first, then a
        // little nearer / farther. Cheapest first (small swing, distance close to its size); same order every time.
        // t_6b49b1b5: with the 3D set's sharp area, the cheapest valid spot that rates 'good' (near the set camera,
        // looking North-ish at a subject in the area) wins; none good → the cheapest valid spot, as before.
        let p: Point | null = null;
        for (const c of spreadCandidates(r0)) {
            const ang = a0 + c.swing;
            const rel = Math.abs(((ang - nDeg + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
            if (rel > MAX_SWING_RAD) continue;
            const q = { x: target.x + Math.cos(ang) * r0 * c.f, y: target.y + Math.sin(ang) * r0 * c.f };
            if (!(inside(q) && sideOf(q) >= MIN_SIDE - 1e-9 && free(q))) continue;
            if (!sharp) { p = q; break; }
            p ??= q;
            if (viewSharpness(sharp, { ...q, aim: target }, target) === 'good') { p = q; break; }
        }
        if (!p) {
            // no free spot: the old way — come nearer, then clamp, but never onto or across the line
            const at = (f: number): Point => {
                const d = Math.max(d0 * f, MIN_SIDE - off);
                return { x: target.x + n.x * d + u.x * l0 * f, y: target.y + n.y * d + u.y * l0 * f };
            };
            let q = at(1);
            for (let f = 0.95; !inside(q) && f > 0.04; f -= 0.05) q = at(f);
            if (!inside(q)) {
                q = { x: Math.min(r.maxX - WALL_MARGIN, Math.max(r.minX + WALL_MARGIN, q.x)), y: Math.min(r.maxY - WALL_MARGIN, Math.max(r.minY + WALL_MARGIN, q.y)) };
                const side = sideOf(q);
                if (side < 0.05) q = { x: q.x + n.x * (0.05 - side), y: q.y + n.y * (0.05 - side) };
            }
            p = q;
        }
        p = { x: round(p.x), y: round(p.y) };
        taken.push(p);
        const aim = Math.hypot(target.x - p.x, target.y - p.y) > 1e-6 ? { x: target.x, y: target.y } : { x: p.x - n.x, y: p.y - n.y };
        out[s.id] = { x: p.x, y: p.y, aim: { x: round(aim.x), y: round(aim.y) } };
    }
    return out;
}

/** C11: no two camera icons closer than this (metres) when they are placed for you. */
export const MIN_CAMERA_GAP_M = 0.8;
/** How far a camera may swing round its subject from straight-on (stays on the safe side of the line). */
const MAX_SWING_RAD = 80 * DEG;
/** Nearer / farther than its size, cheapest first (a Close never ends up as far back as a Wide in a free room). */
const SPREAD_DISTANCES = [1, 1.12, 0.9, 1.25, 0.8, 1.4, 0.7, 1.6, 0.6, 1.85, 0.5, 2.2];

/** Every (swing, distance) to try for a camera `r0` metres from its subject, cheapest first. Pure, fixed order. */
function spreadCandidates(r0: number): { swing: number; f: number }[] {
    const out: { swing: number; f: number; cost: number; i: number }[] = [];
    let i = 0;
    for (const f of SPREAD_DISTANCES) {
        const step = Math.min(0.6, MIN_CAMERA_GAP_M / Math.max(0.5, r0 * f));
        for (let k = 0; k * step <= MAX_SWING_RAD * 2; k++) {
            for (const sign of k === 0 ? [1] : [1, -1]) {
                const swing = sign * k * step;
                out.push({ swing, f, cost: Math.abs(swing) * 1.2 + Math.abs(Math.log(f)) * 2, i: i++ });
            }
        }
    }
    return out.sort((a, b) => a.cost - b.cost || a.i - b.i).map(({ swing, f }) => ({ swing, f }));
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/* ─── Actors ─── */

/** A character of the scene (Bible id). `background: true` = a background GROUP (C10): it gets a
 *  shaded area on the plan, never an actor dot. `extra: true` = one background PERSON (cast tier
 *  'background', owner 2026-10-30): a dot BEHIND the action, not on the 180° line, never a single or
 *  a close-up. Neither = a principal or supporting part (old projects). */
export interface SceneCharacter { id: string; name: string; background?: true; extra?: true }

/** The people the scene is ABOUT (principal + supporting): not a group, not a background extra. */
export const isActing = (c: SceneCharacter) => !c.background && !c.extra;

/**
 * Spots for characters with none yet (ONE spot per scene), in id order: side by side across the
 * middle of the room, 1.6 m apart; two people face each other, more face their middle, one faces
 * down the plan (toward the camera side).
 */
/** Owner rule (2026-10-30): the screenplay places people first — a character the script puts somewhere (script-staging.ts)
 *  starts THERE; only people the script doesn't place get the plain row below. */
export type StagingSpots = (plan: FloorPlan) => readonly { id: string; spot: Point | null; facingDeg?: number }[];
/** t_6b49b1b5: the script spots + the 3D set's sharp area on a plan (cameras lean into it). A bare function = spots only. */
export interface StagingHelp { spots?: StagingSpots; sharp?: (plan: FloorPlan) => SharpZone | null }
export type ScriptStaging = StagingSpots | StagingHelp;
const stagingSpots = (s: ScriptStaging | undefined, plan: FloorPlan) => (typeof s === 'function' ? s(plan) : s?.spots?.(plan) ?? []);
/** The sharp area a staging help carries for this plan (null = none: not the set's room / no set). */
export const stagingSharp = (s: ScriptStaging | undefined, plan: FloorPlan): SharpZone | null => (typeof s === 'function' ? null : s?.sharp?.(plan) ?? null);

export function defaultActorSpots(plan: FloorPlan, characters: readonly SceneCharacter[], existing: Readonly<Record<string, Actor>>, staging?: ScriptStaging): Actor[] {
    const scripted = new Map(stagingSpots(staging, plan).filter((s) => s.spot).map((s) => [s.id, s]));
    const byScript: Actor[] = characters.filter((c) => !existing[c.id] && scripted.has(c.id) && !c.background)
        .filter((c, i, a) => a.findIndex((x) => x.id === c.id) === i)
        .map((c) => { const s = scripted.get(c.id)!; return { id: c.id, name: c.name, x: s.spot!.x, y: s.spot!.y, facingDeg: s.facingDeg ?? 90 }; });
    if (byScript.length) {
        const placed = { ...existing, ...Object.fromEntries(byScript.map((a) => [a.id, a])) };
        return byScript.concat(defaultActorSpots(plan, characters, placed));
    }
    const r = roomBounds(plan);
    const all = [...new Map(characters.filter(isActing).map((c) => [c.id, c])).values()].sort((a, b) => (a.id < b.id ? -1 : 1));
    const back = backgroundSpots(r, characters, existing);
    const missing = all.filter((c) => !existing[c.id]);
    if (missing.length === 0) return back;
    const W = r.maxX - r.minX;
    const gap = Math.min(1.6, (W - 2 * WALL_MARGIN) / Math.max(1, all.length));
    const y = r.minY + (r.maxY - r.minY) * 0.4;
    const x0 = (r.minX + r.maxX) / 2 - (gap * (all.length - 1)) / 2;
    const spot = (i: number) => ({ x: round(x0 + i * gap), y: round(y) });
    const mid = { x: (r.minX + r.maxX) / 2, y };
    return missing.map((c) => {
        const p = spot(all.indexOf(c));
        let facingDeg = 90;
        if (all.length === 2) facingDeg = all.indexOf(c) === 0 ? 0 : 180;
        else if (all.length > 2 && Math.abs(p.x - mid.x) > 1e-6) facingDeg = p.x < mid.x ? 0 : 180;
        return { id: c.id, name: c.name, x: p.x, y: p.y, facingDeg };
    }).concat(back);
}

/** Background extras: a row BEHIND the action — the far side of the room from the cameras (the cameras sit down
 *  the plan), spread across, facing the action. Never on the 180° line. Pure, by id. */
function backgroundSpots(r: ReturnType<typeof roomBounds>, characters: readonly SceneCharacter[], existing: Readonly<Record<string, Actor>>): Actor[] {
    const extras = [...new Map(characters.filter((c) => c.extra && !c.background).map((c) => [c.id, c])).values()].sort((a, b) => (a.id < b.id ? -1 : 1));
    if (!extras.some((c) => !existing[c.id])) return [];
    const W = r.maxX - r.minX;
    const y = round(r.minY + Math.max(WALL_MARGIN, (r.maxY - r.minY) * 0.15));
    const gap = (W - 2 * WALL_MARGIN) / (extras.length + 1);
    return extras.flatMap((c, i) => existing[c.id] ? [] : [{ id: c.id, name: c.name, x: round(r.minX + WALL_MARGIN + gap * (i + 1)), y, facingDeg: 90 }]);
}

/* ─── The whole scene ─── */

/** True when the scene still lacks its room, a character's spot, or a camera's spot. */
export function needsBlocking(cov: SceneCoverage, characters: readonly SceneCharacter[]): boolean {
    return !hasRoom(cov.floorPlan)
        || characters.some((c) => !c.background && !cov.actorPositions[c.id])
        || cov.setups.some((s) => !hasSpot(s));
}

/** Room (if none) → missing actor spots → unplaced cameras. Nothing to do = the SAME object back. */
export function autoBlockScene(cov: SceneCoverage, scene: Pick<Scene, 'id'> & { heading?: string | null }, characters: readonly SceneCharacter[], staging?: ScriptStaging): SceneCoverage {
    if (!needsBlocking(cov, characters)) return cov;
    let next: SceneCoverage = hasRoom(cov.floorPlan) ? cov : { ...cov, floorPlan: defaultFloorPlan(scene) };
    for (const a of defaultActorSpots(next.floorPlan, characters, next.actorPositions, staging)) next = setActorPosition(next, a);
    // the cameras are placed around the ACTION: background extras are not on the 180° line
    const extraIds = new Set(characters.filter((c) => c.extra).map((c) => c.id));
    const actors = Object.keys(next.actorPositions).sort().filter((k) => !extraIds.has(k)).map((k) => next.actorPositions[k]);
    const spots = autoPlaceCameras(next.floorPlan, actors, next.setups, { sharp: stagingSharp(staging, next.floorPlan) });
    for (const id of Object.keys(spots).sort()) next = updateSetup(next, id, spots[id]);
    return next;
}

/** A camera with no spot yet (what autoPlaceCameras fills). */
const UNPLACED: Pick<CameraSetup, 'x' | 'y' | 'aim'> = { x: 0, y: 0, aim: { x: 0, y: -1 } };

/**
 * t_0683287c: re-stage an ALREADY blocked scene from the screenplay (the same staging autoBlockScene uses):
 * everyone the script places goes back to their script spot (their other details kept, the by-hand mark cleared),
 * people the script does not place stay, auto cameras are placed again around them, cameras the director
 * placed by hand (`byHand`) never move. The caller asks first about people placed by hand. Pure.
 */
export function reblockScene(cov: SceneCoverage, scene: Pick<Scene, 'id'> & { heading?: string | null }, characters: readonly SceneCharacter[], staging?: ScriptStaging): SceneCoverage {
    if (!hasRoom(cov.floorPlan)) return autoBlockScene(cov, scene, characters, staging);
    const cast = new Set(characters.filter((c) => !c.background).map((c) => c.id));
    const scripted = new Set(stagingSpots(staging, cov.floorPlan).filter((s) => s.spot && cast.has(s.id)).map((s) => s.id));
    const actorPositions: SceneCoverage['actorPositions'] = {};
    for (const id of Object.keys(cov.actorPositions).sort()) if (!scripted.has(id)) actorPositions[id] = cov.actorPositions[id];
    const cleared: SceneCoverage = { ...cov, actorPositions, setups: cov.setups.map((s) => (s.byHand ? s : { ...s, ...UNPLACED })) };
    const next = autoBlockScene(cleared, scene, characters, staging);
    // keep each re-staged person's other details (pronoun…); only the spot, the facing and the hand mark change
    const merged: SceneCoverage['actorPositions'] = {};
    for (const id of Object.keys(next.actorPositions).sort()) {
        const a = next.actorPositions[id], was = cov.actorPositions[id];
        if (!scripted.has(id) || !was) { merged[id] = a; continue; }
        const { byHand: _hand, ...rest } = was;
        merged[id] = { ...rest, x: a.x, y: a.y, facingDeg: a.facingDeg };
    }
    return { ...next, actorPositions: merged };
}

/* ─── Room size (C11) ─── */

/** The smallest / biggest room the width & depth fields accept (metres). */
export const ROOM_MIN_M = 2;
export const ROOM_MAX_M = 200;

/**
 * Resize the room (ONE change): the walls move; their ids, names and words stay. Everything on the
 * plan keeps its place relative to the room's middle (a centred blocking stays centred) and is kept
 * inside the new walls: characters, cameras (+ where they look), group areas, walk-throughs.
 * Same size = the SAME object back.
 */
export function resizeRoom(cov: SceneCoverage, widthM: number, depthM: number): SceneCoverage {
    if (!Number.isFinite(widthM) || !Number.isFinite(depthM)) throw new Error('A room size needs a width and a depth in metres.');
    if (widthM < ROOM_MIN_M || depthM < ROOM_MIN_M) throw new Error(`A room is at least ${ROOM_MIN_M} m wide and ${ROOM_MIN_M} m deep.`);
    if (widthM > ROOM_MAX_M || depthM > ROOM_MAX_M) throw new Error(`A room is at most ${ROOM_MAX_M} m wide and deep.`);
    const plan = cov.floorPlan;
    const r = roomBounds(plan);
    const W = round(widthM), D = round(depthM);
    if (Math.abs(r.maxX - r.minX - W) < 1e-9 && Math.abs(r.maxY - r.minY - D) < 1e-9) return cov;
    const dx = (W - (r.maxX - r.minX)) / 2, dy = (D - (r.maxY - r.minY)) / 2;
    const box = { minX: r.minX, minY: r.minY, maxX: r.minX + W, maxY: r.minY + D };
    const keep = (p: Point, m = 0): Point => ({
        x: round(Math.min(box.maxX - m, Math.max(box.minX + m, p.x + dx))),
        y: round(Math.min(box.maxY - m, Math.max(box.minY + m, p.y + dy))),
    });
    // each side by WHERE it is (top, right, bottom, left), never by array position: keep its id, name, words
    const edge = (w: { a: Point; b: Point }) => {
        const mx = (w.a.x + w.b.x) / 2, my = (w.a.y + w.b.y) / 2;
        const d = [my - r.minY, r.maxX - mx, r.maxY - my, mx - r.minX];
        return d.indexOf(Math.min(...d));
    };
    const fresh = rectSides(box, plan.setting ?? 'interior');
    const walls = fresh.map((w, i) => {
        const old = plan.walls.find((x) => edge(x) === i);
        return old ? { ...w, id: old.id, name: old.name, ...(old.description ? { description: old.description } : {}) } : w;
    });
    const actorPositions: SceneCoverage['actorPositions'] = {};
    for (const id of Object.keys(cov.actorPositions).sort()) {
        const a = cov.actorPositions[id];
        actorPositions[id] = { ...a, ...keep(a, WALL_MARGIN) };
    }
    const setups = cov.setups.map((s) => (hasSpot(s) ? { ...s, ...keep(s, WALL_MARGIN), aim: keep(s.aim) } : s));
    const next: SceneCoverage = { ...cov, floorPlan: { ...plan, walls }, actorPositions, setups };
    // room library: doors / windows keep their place relative to the middle of their side (kept on the side)
    if (plan.openings) {
        next.floorPlan.openings = plan.openings.map((o) => {
            const ns = o.side === 'North' || o.side === 'South';
            const len = ns ? W : D;
            const at = o.at + (ns ? dx : dy);
            return { ...o, at: round(Math.min(len - Math.min(o.w, len) / 2, Math.max(Math.min(o.w, len) / 2, at))) };
        });
    }
    if (cov.groupAreas) {
        const ga: NonNullable<SceneCoverage['groupAreas']> = {};
        for (const g of Object.keys(cov.groupAreas).sort()) ga[g] = { ...cov.groupAreas[g], points: cov.groupAreas[g].points.map((p) => keep(p)) };
        next.groupAreas = ga;
    }
    if (cov.paths) next.paths = cov.paths.map((p) => ({ ...p, start: keep(p.start), end: keep(p.end) }));
    return next;
}
