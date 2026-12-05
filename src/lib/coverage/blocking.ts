/* ═══════════════════════════════════════════════════════════════
   Coverage C4: the blocking plan's PURE math (plan §6, §16 Simple column).

     defaultFloorPlan   a scene with no room gets a rectangle, walls 1-4 (clockwise from the top)
     wedgeAngleDeg      lens → field-of-view wedge (C1 horizontalFov: 24mm≈74°, 50mm≈40°…)
     defaultActorSpots  ONE spot per character for the scene (two people face each other)
     placeCameraFor     ONE camera's spot, from whom its shot means to hold where they ARE when it starts; checked with
                        the lens test (seenBy); a wider lens or a plain warning when it can't
     autoPlaceCameras   every setup with no spot yet → placeCameraFor, ALL on one side of the actor line (the 180°
                        check passes), apart from each other
     autoBlockScene     all three at once on a SceneCoverage (returns the SAME object if nothing to do)
     resizeRoom         (C11) the width / depth fields: walls move, everything keeps its place
     (the 15-inch page layout moved to layout.ts — coverageLayout)

   PURE: no React, no store, no randomness. Same input = same answer. Ids, never positions.
   ═══════════════════════════════════════════════════════════════ */

import type { Framing, Scene } from '@/lib/schema';
import type { FocalLengthId } from '@/lib/camera-vocabulary';
import type { Actor, CameraSetup, FloorPlan, Point } from './types';
import { FRAME_EDGE, cameraFacing, frameX, horizontalFov, lensMm, seenBy } from './geometry';
import { framingLabel, simpleSizeOf, type SimpleSize } from './lining';
import { setActorPosition, updateSetup, type SceneCoverage } from './model';
import { followScriptOp, followsScript, shotStartState, timeOrder } from './dance';
import { LENS_CHOICES } from './lens';
import { distanceForSize, MIN_SUBJECT_GAP_M, sizeFromLensAndDistance } from './size-bands';
import { layHeadingRoom } from './room-apply';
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

/** How far back a 50 mm stands for a size with no distance of its own (Master, Medium Wide, Insert…), in metres. */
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

/* ─── One camera, from its shot's words (owner 2026-12-02, shot plan Step 6) ─── */

/** What placing needs to know about a scene's shots (the pure answers of readShot + the live script). */
export interface ShotsToPlace {
    /** The scene as shown NOW: the script read live, sizes and lenses from the shot list. */
    live: SceneCoverage;
    scriptLineIds: readonly string[];
    /** Step 7: the one shot a camera is placed again FOR (its camera may film others too). Unset = the camera's first shot. */
    line?: string;
    /** Whom the shot on this line must hold (plan ids). */
    holds: (lineId: string) => readonly string[];
    /** Where everyone in the room is at the shot's first / last frame (prompt-bridge frameCoverage). TRAP: handed in, never
     *  imported here: the project store loads this file, and prompt-bridge loads the previs and the Studio Bridge. */
    frame: (lineId: string, which: 'start' | 'end') => Record<string, Actor>;
}
/** Something placing a camera has to SAY (never dropped): which camera, in plain words. */
export interface CameraNote { setupId: string; text: string }
/** A placed camera. `lens` only when the shot had none and a wider one was needed. */
export type CameraSpot = Pick<CameraSetup, 'x' | 'y' | 'aim'> & { lens?: FocalLengthId };

/** Whom a shot's camera holds: `readShot`'s meant. A shot with no technical lines has no read words: its own "On" people
 *  (a "Cover this scene" single) when it names any. */
export const whomToHold = (read: { meant: readonly string[]; words: { from: string } }, subjectIds: readonly string[]): readonly string[] =>
    (read.words.from !== 'tech-lines' && subjectIds.length ? subjectIds : read.meant);

/** The notes in words: "1A, 1C: Used the 24mm to hold Leo and Witch." (same note = said once). */
export function cameraNoteWords(notes: readonly CameraNote[], labelOf: (setupId: string) => string): string[] {
    const by = new Map<string, string[]>();
    for (const n of notes) by.set(n.text, [...(by.get(n.text) ?? []), labelOf(n.setupId) || 'A camera']);
    return [...by].map(([text, who]) => `${[...new Set(who)].join(', ')}: ${text}`);
}

const andNames = (xs: readonly Pick<Actor, 'name'>[]) => {
    const n = xs.map((a) => a.name);
    return n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
};

/** Who one camera must hold, and where everyone is at that moment. */
interface FrameNeed { hold: Actor[]; room: Record<string, Actor> }
interface CameraNeed {
    start: FrameNeed;
    /** Someone comes in during the shot: the last frame too. */
    end?: FrameNeed;
    /** Nobody is named: `start.hold` is whoever is in the room, held when it can be (never a lens or a warning for it). */
    anyone?: true;
    /** "pan from Leo to the window" — said when one still camera can't hold both frames. */
    offer?: string;
    framing?: Framing;
    /** The shot's own lens; undefined = it has none (a wider one may be picked). */
    lens?: FocalLengthId;
}

/** The shot a camera is for, as it stands when the shot starts (and ends, when someone comes in). null = no line. */
function needOf(w: ShotsToPlace, setup: CameraSetup): CameraNeed | null {
    const order = timeOrder(w.live, w.scriptLineIds);
    const line = w.live.lines.filter((l) => l.setupId === setup.id && (!w.line || l.id === w.line)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))[0];
    if (!line) return null;
    const roomAt = (which: 'start' | 'end') => Object.fromEntries(Object.values(w.frame(line.id, which)).map((a) => [a.id, a]));
    const pick = (room: Record<string, Actor>, ids: readonly string[]) => [...new Set(ids)].filter((id) => room[id]).map((id) => room[id]);
    const holds = w.holds(line.id);
    const st = shotStartState(w.live, line.id, w.scriptLineIds);
    const room = roomAt('start');
    const outside = st.offSet.filter((o) => o.comesIn === line.id && o.end), inDoor = st.actors.filter((a) => a.comesInBy);
    const comers = [...outside, ...inDoor];
    const named = pick(room, holds);
    const shown = w.live.setups.find((s) => s.id === setup.id);
    const nobody = !named.length && !comers.length;
    const start: FrameNeed = { hold: nobody ? Object.values(room) : named, room };
    const need: CameraNeed = { start, ...(nobody ? { anyone: true as const } : {}), framing: line.size ?? shown?.framing ?? setup.framing };
    const lens = shown?.lens ?? setup.lens;
    if (lens && lens !== 'none') need.lens = lens;
    if (!comers.length) return need;
    const later = roomAt('end');
    need.end = { hold: pick(later, [...holds, ...comers.map((c) => c.id)]), room: later };
    const who = andNames(comers), first = start.hold.filter((a) => !comers.some((c) => c.id === a.id));
    const opening = outside.find((o) => o.opening)?.opening ?? inDoor[0]?.comesInBy;
    need.offer = first.length && outside.length ? `pan from ${andNames(first)} to ${opening ? `the ${opening}` : `where ${who} comes in`}` : `pan with ${who}${opening ? ` from the ${opening}` : ''}`;
    return need;
}

/** The middle and radius of the circle round these points (middle = half-way between the two farthest apart). */
function circleRound(ps: readonly Point[]): { c: Point; R: number } {
    let a = ps[0], b = ps[0], far = 0;
    for (const p of ps) for (const q of ps) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d > far) { far = d; a = p; b = q; } }
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return { c, R: Math.max(...ps.map((p) => Math.hypot(p.x - c.x, p.y - c.y))) };
}

/** Where cameras may stand in this scene: the room, the safe side of the actor line, apart from each other. */
interface CameraGround { plan: FloorPlan; a: Point; u: Point; n: Point; taken: readonly Point[]; sharp?: SharpZone; roomMid: Point }

function groundOf(plan: FloorPlan, actors: readonly Actor[], taken: readonly Point[], sharp?: SharpZone): CameraGround {
    const r = roomBounds(plan);
    const roomMid = { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 };
    const line = actors.length ? actorLine(actors) : { a: roomMid, b: { x: roomMid.x + 1, y: roomMid.y } };
    const L = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
    const u = { x: (line.b.x - line.a.x) / L, y: (line.b.y - line.a.y) / L };
    // camera side = the normal pointing down the plan (toward wall 3); a vertical line → to the right
    let n = { x: -u.y, y: u.x };
    if (n.y < 0 || (n.y === 0 && n.x < 0)) n = { x: -n.x, y: -n.y };
    return { plan, a: line.a, u, n, taken, sharp, roomMid };
}

/**
 * ONE camera's spot (plan §2.6). Aim = the middle of the circle round whom the shot must hold; distance = the larger of the
 * size's own (`distanceForSize`) and the one that fits the group inside the frame's edges (the idea of Cinemachine's Group
 * Framing). Candidates = `spreadCandidates` (same side, inside the walls, apart); the first one whose frame SEES everyone
 * meant (`seenBy`, the test the warnings use) wins; with the 3D set's sharp area, the first of those that rates 'good'.
 * None → a wider lens when the shot has none of its own, then nearer, then the best try — each is SAID. Pure.
 */
export function placeCameraFor(g: CameraGround, need: CameraNeed, opts: { keepLens?: boolean } = {}): { spot: CameraSpot; notes: string[] } {
    const r = roomBounds(g.plan);
    const inside = (p: Point) => p.x >= r.minX + WALL_MARGIN && p.x <= r.maxX - WALL_MARGIN && p.y >= r.minY + WALL_MARGIN && p.y <= r.maxY - WALL_MARGIN;
    const sideOf = (p: Point) => (p.x - g.a.x) * g.n.x + (p.y - g.a.y) * g.n.y;
    const nobodyIn = [...Object.values(need.start.room), ...Object.values(need.end?.room ?? {})];
    const free = (p: Point) => g.taken.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= MIN_CAMERA_GAP_M - 1e-9)
        && nobodyIn.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= MIN_SUBJECT_GAP_M - 1e-9);
    const nDeg = Math.atan2(g.n.y, g.n.x);
    const everyone = [...new Set([...need.start.hold, ...(need.end?.hold ?? [])].map((a) => a.id))];
    // no size yet → by head count: one = Medium, two = Medium two-shot, more = Full
    const framing: Framing = need.framing ?? (everyone.length > 2 ? 'FS' : 'MS');
    const wider = LENS_CHOICES.map((l) => l.value).filter((l) => lensMm(l) < lensMm(need.lens)).sort((p, q) => lensMm(q) - lensMm(p));
    const lenses: (FocalLengthId | undefined)[] = [need.lens, ...(need.lens || opts.keepLens || need.anyone ? [] : wider)];

    const camOf = (q: Point, aim: Point, lens: FocalLengthId | undefined) => ({ id: '', label: '', order: 0, subjectIds: [], lineIds: [], x: q.x, y: q.y, aim, lens }) as CameraSetup;
    const seen = (f: FrameNeed | undefined, cam: CameraSetup) => {
        if (!f) return 0;
        const ids = seenBy({ setups: [], actorPositions: f.room }, cam);
        return f.hold.filter((a) => ids.includes(a.id)).length;
    };
    const clear = (f: FrameNeed | undefined, cam: CameraSetup) => !f || f.hold.every((a) => { const x = frameX(cam, a); return x !== null && x >= FRAME_EDGE && x <= 1 - FRAME_EDGE; });

    let best: { spot: CameraSpot; score: number; lens?: FocalLengthId } | null = null;
    /** Every spot for this group, lens and distance; the first that holds everyone. */
    const search = (frames: { start: FrameNeed; end?: FrameNeed }, lens: FocalLengthId | undefined, shrink: number, how: 'size' | 'clear' | 'seen'): CameraSpot | null => {
        const { target, r0, a0, sized } = standFor(frames, lens);
        const want = frames.start.hold.length + (frames.end?.hold.length ?? 0);
        let first: CameraSpot | null = null;
        for (const c of spreadCandidates(r0 * shrink)) {
            const ang = a0 + c.swing;
            const rel = Math.abs(((ang - nDeg + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
            if (rel > MAX_SWING_RAD) continue;
            const q = { x: round(target.x + Math.cos(ang) * r0 * shrink * c.f), y: round(target.y + Math.sin(ang) * r0 * shrink * c.f) };
            if (!(inside(q) && sideOf(q) >= MIN_SIDE - 1e-3 && free(q))) continue;
            if (how === 'size' && sized && sizeFromLensAndDistance(lensMm(lens), Math.hypot(q.x - target.x, q.y - target.y)) !== framing) continue;
            const spot: CameraSpot = { ...q, aim: { x: round(target.x), y: round(target.y) } };
            const cam = camOf(q, spot.aim, lens);
            const score = seen(frames.start, cam) + seen(frames.end, cam);
            if (!frames.end && (!best || score > best.score)) best = { spot, score, lens };
            if (score < want || (how !== 'seen' && !(clear(frames.start, cam) && clear(frames.end, cam)))) continue;
            // t_6b49b1b5: the cheapest spot that rates 'good' in the 3D set's sharp area; none good → the cheapest
            if (!g.sharp || viewSharpness(g.sharp, spot, spot.aim) === 'good') return spot;
            first ??= spot;
        }
        return first;
    };
    /** Where to aim, how far back and from which angle a lens wants to stand for these frames. */
    function standFor(frames: { start: FrameNeed; end?: FrameNeed }, lens: FocalLengthId | undefined) {
        const held = [...frames.start.hold, ...(frames.end?.hold ?? [])];
        const look: Point[] = held.length ? held : [g.roomMid];
        const { c: target, R } = circleRound(look);
        const mm = lensMm(lens);
        const size = distanceForSize(mm, framing) ?? (CAMERA_DISTANCE_M[simpleSizeOf(framing)] * mm) / 50;
        const fit = R / Math.sin(Math.atan((1 - 2 * FRAME_EDGE) * Math.tan((horizontalFov(mm) / 2) * DEG)));
        const d0 = Math.max(size, fit);
        // over the shoulder: a shot of some of the people leans toward the others
        let l0 = 0;
        const others = Object.values(frames.start.room).filter((a) => !everyone.includes(a.id));
        if (held.length && others.length) {
            const o = centroid(others), along = (o.x - target.x) * g.u.x + (o.y - target.y) * g.u.y;
            l0 = Math.sign(along) * Math.min(Math.abs(along) * 0.5, d0 * 0.6);
        }
        const off = sideOf(target);
        const r0 = Math.max(d0, MIN_SIDE - off);
        return { target, r0, l0, sized: size >= fit && distanceForSize(mm, framing) !== null, off, d0, a0: Math.atan2(g.n.y * r0 + g.u.y * l0, g.n.x * r0 + g.u.x * l0) };
    }

    const both = { start: need.start, end: need.end };
    type Found = { spot: CameraSpot; lens?: FocalLengthId; frames: { start: FrameNeed; end?: FrameNeed } };
    let hit: Found | null = null;
    for (const frames of need.end ? [both, { start: need.start, end: undefined }] : [both]) {
        // its own lens first, at its size, everyone clear of the edges; then the next wider lens; then nearer
        for (const [shrink, hows] of [[1, ['size', 'clear']], [0.5, ['clear', 'seen']], [0.25, ['clear', 'seen']]] as const) {
            for (const lens of lenses) for (const how of hows) {
                if (how === 'size' && g.sharp) continue;   // a sharp background wins over the exact size, as before
                const spot: CameraSpot | null = hit ? null : search(frames, lens, shrink, how);
                if (spot) hit = { spot, lens, frames };
            }
        }
        if (hit) break;
    }

    const found = hit as Found | null;
    const tried = best as { spot: CameraSpot; score: number; lens?: FocalLengthId } | null;
    let spot: CameraSpot, lens: FocalLengthId | undefined;
    if (found) ({ spot, lens } = found);
    else if (tried) ({ spot, lens } = tried);
    else {
        // no free spot at all: straight back from the subject, nearer and nearer, then clamped — never onto or across the line
        const { target, d0, off, l0 } = standFor({ start: need.start }, need.lens);
        lens = need.lens;
        const at = (f: number): Point => {
            const d = Math.max(d0 * f, MIN_SIDE - off);
            return { x: target.x + g.n.x * d + g.u.x * l0 * f, y: target.y + g.n.y * d + g.u.y * l0 * f };
        };
        let q = at(1);
        for (let f = 0.95; !inside(q) && f > 0.04; f -= 0.05) q = at(f);
        if (!inside(q)) {
            q = { x: Math.min(r.maxX - WALL_MARGIN, Math.max(r.minX + WALL_MARGIN, q.x)), y: Math.min(r.maxY - WALL_MARGIN, Math.max(r.minY + WALL_MARGIN, q.y)) };
            const side = sideOf(q);
            if (side < 0.05) q = { x: q.x + g.n.x * (0.05 - side), y: q.y + g.n.y * (0.05 - side) };
        }
        q = { x: round(q.x), y: round(q.y) };
        const aim = Math.hypot(target.x - q.x, target.y - q.y) > 1e-6 ? target : { x: q.x - g.n.x, y: q.y - g.n.y };
        spot = { ...q, aim: { x: round(aim.x), y: round(aim.y) } };
    }

    // read the answer back through the lens test, and say what is not as asked
    const notes: string[] = [];
    const cam = camOf(spot, spot.aim, lens);
    const ids = seenBy({ setups: [], actorPositions: need.start.room }, cam);
    const lost = need.start.hold.filter((a) => !ids.includes(a.id));
    const mm = (l: FocalLengthId | undefined) => `${lensMm(l)}mm`;
    if (lens !== need.lens && lens) {
        spot = { ...spot, lens };
        const kept = [...need.start.hold, ...(found?.frames.end?.hold ?? []).filter((a) => !need.start.hold.some((b) => b.id === a.id))];
        notes.push(`Used the ${mm(lens)} to ${kept.length > 1 ? `hold ${andNames(kept)}` : `get ${framingLabel(framing)} size${kept.length ? ` on ${kept[0].name}` : ''} in this room`}.`);
    }
    if (lost.length && !need.anyone) {
        notes.push(`This room is too small to hold ${andNames(need.start.hold)} from this side${need.lens ? ` with the shot's ${mm(need.lens)}` : ''}. Split into shots, or move the camera by hand. Not in the first frame: ${andNames(lost)}.`);
    } else if (need.end && need.end.hold.length && seen(need.end, cam) < need.end.hold.length) {
        notes.push(`One still camera can't hold the first and the last frame: ${need.offer}.`);
    }
    return { spot, notes };
}

/**
 * Spots for every setup that has none (setups WITH a spot are left out of the answer), each through `placeCameraFor`.
 * `shots` = whom each shot means and where everyone is when it starts; without it (a plan with no shots read) the people
 * the setup names, where the plan has them. `notes` collects what must be said. `keepLens` = never pick a lens.
 */
export function autoPlaceCameras(
    plan: FloorPlan,
    actors: readonly Actor[],
    setups: readonly CameraSetup[],
    opts: { sharp?: SharpZone | null; shots?: ShotsToPlace | null; notes?: CameraNote[]; keepLens?: boolean } = {},
): Record<string, CameraSpot> {
    const sharp = opts.sharp && opts.sharp.polygon.length ? opts.sharp : undefined;
    // C11: every camera icon keeps its distance from every other one (placed before or now)
    const taken: Point[] = setups.filter(hasSpot).map((s) => ({ x: s.x, y: s.y }));
    const ground = groundOf(plan, actors, taken, sharp);
    const room = Object.fromEntries(actors.map((a) => [a.id, a]));
    const out: Record<string, CameraSpot> = {};
    for (const s of [...setups].sort(byCut)) {
        if (hasSpot(s)) continue;
        const subs = actors.filter((a) => s.subjectIds.includes(a.id));
        const need = (opts.shots && needOf(opts.shots, s)) ?? {
            start: { hold: subs.length ? subs : [...actors], room }, ...(subs.length ? {} : { anyone: true as const }), framing: s.framing, ...(s.lens && s.lens !== 'none' ? { lens: s.lens } : {}),
        };
        const { spot, notes } = placeCameraFor(ground, need, { keepLens: opts.keepLens });
        taken.push({ x: spot.x, y: spot.y });
        for (const text of notes) opts.notes?.push({ setupId: s.id, text });
        out[s.id] = spot;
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
        const step = Math.min(0.3, MIN_CAMERA_GAP_M / Math.max(0.5, r0 * f));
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
export interface StagingHelp {
    spots?: StagingSpots;
    sharp?: (plan: FloorPlan) => SharpZone | null;
    /** Step 5: the ready room the scene's heading means (laid only where there is no room yet). */
    room?: { id: string; night: boolean } | null;
    /** Step 6: what every shot means and where everyone is when it starts, for the scene as it stands at that moment. */
    shots?: (cov: SceneCoverage) => ShotsToPlace;
    /** Step 6: filled while cameras are placed; the door that placed them SAYS these. */
    notes?: CameraNote[];
    /** Step 6: placing again may not pick a lens (re-block moves marks only). */
    keepLens?: boolean;
}
export type ScriptStaging = StagingSpots | StagingHelp;
const stagingSpots = (s: ScriptStaging | undefined, plan: FloorPlan) => (typeof s === 'function' ? s(plan) : s?.spots?.(plan) ?? []);
/** The sharp area a staging help carries for this plan (null = none: not the set's room / no set). */
export const stagingSharp = (s: ScriptStaging | undefined, plan: FloorPlan): SharpZone | null => (typeof s === 'function' ? null : s?.sharp?.(plan) ?? null);

/** How the cameras of this scene are placed: the sharp area, the shots' words, where the notes go. */
export const cameraHelp = (s: ScriptStaging | undefined, cov: SceneCoverage) => ({
    sharp: stagingSharp(s, cov.floorPlan),
    ...(typeof s === 'object' ? { shots: s.shots?.(cov), notes: s.notes, keepLens: s.keepLens } : {}),
});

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
    const room = typeof staging === 'function' ? null : staging?.room;
    let next: SceneCoverage = hasRoom(cov.floorPlan) ? cov : room ? layHeadingRoom(cov, scene, room) : { ...cov, floorPlan: defaultFloorPlan(scene) };
    for (const a of defaultActorSpots(next.floorPlan, characters, next.actorPositions, staging)) next = setActorPosition(next, a);
    // who comes in and goes out is read before the cameras are placed: a shot is framed on who is in the room when it starts
    if (stagesArrivals(cov)) next = followScriptOp(next);
    const spots = autoPlaceCameras(next.floorPlan, actionActors(next, characters), next.setups, cameraHelp(staging, next));
    for (const id of Object.keys(spots).sort()) next = updateSetup(next, id, spots[id]);
    return next;
}

/** The cameras are placed around the ACTION: background extras are not on the 180° line. */
function actionActors(cov: SceneCoverage, characters: readonly SceneCharacter[]): Actor[] {
    const extraIds = new Set(characters.filter((c) => c.extra).map((c) => c.id));
    return Object.keys(cov.actorPositions).sort().filter((k) => !extraIds.has(k)).map((k) => cov.actorPositions[k]);
}

/** Step 7: the spot ONE camera would get if it were placed now, as if it had none. Every other camera stays. Nothing saved. */
export function spotAgain(cov: SceneCoverage, characters: readonly SceneCharacter[], setupId: string, staging: StagingHelp): CameraSpot {
    const setups = cov.setups.filter((s) => s.id === setupId || hasSpot(s)).map((s) => (s.id === setupId ? { ...s, ...UNPLACED } : s));
    return autoPlaceCameras(cov.floorPlan, actionActors(cov, characters), setups, cameraHelp(staging, cov))[setupId];
}

/** Does an AUTOMATIC fill make the scene follow the script (who comes in and goes out, read live)? Only a scene whose people
 *  are placed now for the first time, or one that already follows it. TRAP: a saved scene must never change who is in its
 *  shots because a camera was added. */
export const stagesArrivals = (before: SceneCoverage): boolean => !Object.keys(before.actorPositions).length || followsScript(before);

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
    // the director asked for the script: cameras are placed around who the script has in the room
    const cleared = followScriptOp({ ...cov, actorPositions, setups: cov.setups.map((s) => (s.byHand ? s : { ...s, ...UNPLACED })) });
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
