/* ═══════════════════════════════════════════════════════════════
   Coverage STEP 5 — every camera move knows its DIRECTION (owner, COVERAGE-PLAN §1c).
   The direction is DERIVED from the move's start → end (no saved field), except the two moves the plan
   can't show: a tilt (`vertical`: up/down) and a crane (its term says up or down).
     pan            left / right            (the aim turns: + = the camera's right)
     tilt           up / down               (CameraMove.vertical, default up)
     push in / out  in / out                (toward / away from what it looks at)
     dolly / track  left / right            (sideways, the camera's own left/right)
     crane          up / down               (crane-up / crane-down)
     arc / circle   clockwise / counter-clockwise   (around what it looks at, as seen on the plan)
   `flipMove` = the same move the other way (the start never moves — continuity). `alignTerm` keeps the crew
   word true to the drawing (a "Dolly left" dragged to the right is a "Dolly right").
   `pathArrow` = where the diagram's arrowhead sits and which way it points.
   Also the drag math of the diagram (grabCamera / dragCamera / dragMoved): 1:1, no jump, aim turns around
   the camera. PURE: no React, no store, no randomness.
   ═══════════════════════════════════════════════════════════════ */
import type { FloorPlan, Point } from './types';
import { bearing } from './geometry';
import { roomBounds } from './blocking';
import type { CameraMove, CameraPose, PathShape } from './dance';
import { parseMoveTerm, type MoveTerm } from './move-terms';

export type MoveDirection = 'left' | 'right' | 'in' | 'out' | 'up' | 'down' | 'clockwise' | 'counter-clockwise';
export type Vertical = 'up' | 'down';

/** A move with its start resolved (what cameraMoveOf / the diagram hold). */
export interface ResolvedMove { start: CameraPose; end: CameraPose; path: PathShape; term?: MoveTerm; vertical?: Vertical }

const DEG = Math.PI / 180;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const along = (p: Point, deg: number, m: number): Point => ({ x: p.x + m * Math.cos(deg * DEG), y: p.y + m * Math.sin(deg * DEG) });

/** A step on the plan (dx, dy) in a camera's own frame: forward (+ = away from it), sideways (+ = its right =
 *  frame-right). THE one copy: camera moves (parts) and people's walks (walkDirection) both read it. */
function inCameraFrame(cam: CameraPose, dx: number, dy: number): { fwd: number; side: number } {
    const f = bearing(cam, cam.aim) * DEG;
    return { fwd: dx * Math.cos(f) + dy * Math.sin(f), side: -dx * Math.sin(f) + dy * Math.cos(f) };   // y-down plan
}

/** The move in the camera's own frame at the start: forward, sideways (+ = its right), turn (+ = right). */
function parts(m: ResolvedMove): { fwd: number; side: number; turn: number; dist: number } {
    const dx = m.end.x - m.start.x, dy = m.end.y - m.start.y;
    return {
        ...inCameraFrame(m.start, dx, dy),
        turn: wrap(bearing(m.end, m.end.aim) - bearing(m.start, m.start.aim)),
        dist: Math.hypot(dx, dy),
    };
}

/** Around what it looks at: + = clockwise on the plan (y-down), − = counter-clockwise, 0 = no way round. */
function orbit(m: ResolvedMove): number {
    const c = m.start.aim;
    const ax = m.start.x - c.x, ay = m.start.y - c.y, bx = m.end.x - c.x, by = m.end.y - c.y;
    const cross = ax * by - ay * bx;
    return Math.abs(cross) < 1e-6 ? 0 : Math.sign(cross);
}

const isArc = (m: ResolvedMove) => m.term === 'arc' || (!m.term && m.path === 'circle');
const isTurn = (m: ResolvedMove) => m.term === 'pan' || m.term === 'tilt' || m.path === 'turn';

/** Which way the move goes (null = it doesn't go anywhere you could name). */
export function moveDirection(m: ResolvedMove): MoveDirection | null {
    if (m.term === 'tilt') return m.vertical ?? 'up';
    if (m.term === 'crane-up') return 'up';
    if (m.term === 'crane-down') return 'down';
    const { fwd, side, turn, dist } = parts(m);
    const lr = (v: number): MoveDirection | null => (Math.abs(v) < 1e-6 ? null : v > 0 ? 'right' : 'left');
    if (isTurn(m) || (m.path === 'straight' && dist < 0.05)) return Math.abs(turn) < 2 ? null : lr(turn);
    if (isArc(m)) { const o = orbit(m); return o > 0 ? 'clockwise' : o < 0 ? 'counter-clockwise' : null; }
    if (m.term === 'push-in' || m.term === 'pull-out') return Math.abs(fwd) < 1e-6 ? null : fwd > 0 ? 'in' : 'out';
    if (m.term === 'dolly-left' || m.term === 'dolly-right' || m.term === 'track' || m.path === 'curve') return lr(side || turn);
    if (Math.abs(fwd) >= Math.abs(side)) return Math.abs(fwd) < 1e-6 ? null : fwd > 0 ? 'in' : 'out';
    return lr(side);
}

/** The crew word that matches the drawing: a dolly / push the director dragged the other way changes its word. */
export function alignTerm(m: ResolvedMove): MoveTerm | undefined {
    const t = m.term;
    if (t === 'dolly-left' || t === 'dolly-right') {
        const d = moveDirection(m);
        return d === 'left' ? 'dolly-left' : d === 'right' ? 'dolly-right' : t;
    }
    if (t === 'push-in' || t === 'pull-out') {
        const d = moveDirection(m);
        return d === 'in' ? 'push-in' : d === 'out' ? 'pull-out' : t;
    }
    return t;
}

const OTHER_WAY: Partial<Record<MoveTerm, MoveTerm>> = {
    'push-in': 'pull-out', 'pull-out': 'push-in', 'dolly-left': 'dolly-right', 'dolly-right': 'dolly-left',
    'crane-up': 'crane-down', 'crane-down': 'crane-up',
};

/** Mirror p across the line through `o` going `deg`. */
function mirror(p: Point, o: Point, deg: number): Point {
    const ux = Math.cos(deg * DEG), uy = Math.sin(deg * DEG);
    const vx = p.x - o.x, vy = p.y - o.y, d = vx * ux + vy * uy;
    return { x: o.x + 2 * d * ux - vx, y: o.y + 2 * d * uy - vy };
}

/** The same move the other way. The START stays where it is (continuity); only the end / the up-down changes.
 *  Throws in plain words when the move has no way to flip (it goes nowhere) or the room leaves no space. */
export function flipMove(m: ResolvedMove, plan: Pick<FloorPlan, 'walls'>): Omit<CameraMove, 'start' | 'chainFrom'> {
    const before = moveDirection(m);
    if (!before) throw new Error('This move doesn\'t go anywhere yet, so it has no other way — drag where it ends first.');
    const keep = { path: m.path, ...(m.term ? { term: m.term } : {}), ...(m.vertical ? { vertical: m.vertical } : {}) };
    const clamp = (p: Point): Point => {
        if (!plan.walls.length) return p;
        const b = roomBounds(plan as FloorPlan);
        return { x: Math.min(b.maxX, Math.max(b.minX, p.x)), y: Math.min(b.maxY, Math.max(b.minY, p.y)) };
    };
    const rp = (p: Point): Point => ({ x: r3(p.x), y: r3(p.y) });
    let out: Omit<CameraMove, 'start' | 'chainFrom'>;
    if (m.term === 'tilt') out = { ...keep, end: m.end, vertical: before === 'up' ? 'down' : 'up' };
    else if (m.term === 'crane-up' || m.term === 'crane-down') out = { ...keep, end: m.end, term: OTHER_WAY[m.term] };
    else if (isTurn(m)) {
        // a pan: the end aim mirrored across where the camera looked at the start
        out = { ...keep, end: { x: m.start.x, y: m.start.y, aim: rp(mirror(m.end.aim, m.start, bearing(m.start, m.start.aim))) } };
    } else if (isArc(m)) {
        // around what it looks at, the other way round: the end mirrored across the line camera → subject
        const c = m.start.aim, deg = bearing(c, m.start);
        out = { ...keep, end: { ...rp(clamp(mirror(m.end, c, deg))), aim: rp(mirror(m.end.aim, c, deg)) } };
    } else {
        // a travelling move: the end goes the same way back from the start (in ↔ out, left ↔ right)
        const e = rp(clamp({ x: 2 * m.start.x - m.end.x, y: 2 * m.start.y - m.end.y }));
        const fixedAim = Math.hypot(m.end.aim.x - m.start.aim.x, m.end.aim.y - m.start.aim.y) < 1e-6;
        const aim = fixedAim ? { ...m.start.aim } : rp({ x: e.x + (m.end.aim.x - m.end.x), y: e.y + (m.end.aim.y - m.end.y) });
        out = { ...keep, end: { ...e, aim }, ...(m.term && OTHER_WAY[m.term] ? { term: OTHER_WAY[m.term] } : {}) };
    }
    const after = moveDirection({ start: m.start, ...out });
    if (!after || after === before) throw new Error('There is no room to make this move go the other way — move the camera off the wall first.');
    return out;
}

/** Where the diagram's arrowhead sits and which way it points (degrees, plan). null = nothing to draw on the
 *  plan (a tilt, or a move that goes nowhere): the up/down is shown as a mark instead. `turnR` = the pan arc's
 *  radius as the diagram draws it. */
export function pathArrow(m: ResolvedMove, turnR = 0.7): { tip: Point; deg: number } | null {
    const dir = moveDirection(m);
    if (!dir || m.term === 'tilt') return null;
    if (isTurn(m)) {
        const a1 = bearing(m.start, m.end.aim);
        return { tip: along(m.start, a1, turnR), deg: a1 + (dir === 'right' ? 90 : -90) };
    }
    const s = m.start, e = m.end, dx = e.x - s.x, dy = e.y - s.y;
    if (Math.hypot(dx, dy) < 1e-6) return null;
    if (m.path === 'circle') return { tip: { x: e.x, y: e.y }, deg: bearing(s.aim, e) + (orbit(m) >= 0 ? 90 : -90) };
    if (m.path === 'curve') return { tip: { x: e.x, y: e.y }, deg: bearing(curveControl(s, e), e) };
    return { tip: { x: e.x, y: e.y }, deg: bearing(s, e) };
}

/** The bend of a curved path (camera or walk): the middle pushed sideways by 30% of the length. The diagram
 *  draws `M s Q ctrl e`; nothing about the bend is saved. */
export function curveControl(s: Point, e: Point): Point {
    const dx = e.x - s.x, dy = e.y - s.y;
    return { x: (s.x + e.x) / 2 - dy * 0.3, y: (s.y + e.y) / 2 + dx * 0.3 };
}

/** The zigzag's corner points, start → end (5 legs, 0.3 m either side). The diagram draws them as a polyline. */
export function zigzagPoints(s: Point, e: Point): Point[] {
    const dx = e.x - s.x, dy = e.y - s.y, L = Math.hypot(dx, dy);
    if (L < 1e-6) return [{ x: s.x, y: s.y }];
    const n = 5, nx = -dy / L * 0.3, ny = dx / L * 0.3;
    return Array.from({ length: n + 1 }, (_, i) => {
        const t = i / n, side = i === 0 || i === n ? 0 : (i % 2 ? 1 : -1);
        return { x: s.x + dx * t + nx * side, y: s.y + dy * t + ny * side };
    });
}

/* ─── people's walks: the same frame math as the camera (cov-walks, owner 2026-10-29) ─── */

/** A walk's shape: the camera's path shapes a person can walk (circle around / turn in place are camera-only). */
export type WalkShape = 'straight' | 'curve' | 'zigzag';
export const WALK_SHAPES: readonly { id: WalkShape; label: string }[] = [
    { id: 'straight', label: 'Straight' }, { id: 'curve', label: 'Curve (arc)' }, { id: 'zigzag', label: 'Zigzag' },
];
export const isWalkShape = (v: unknown): v is WalkShape => WALK_SHAPES.some((w) => w.id === v);

/** Which way a walk goes in THIS camera's frame. */
export type WalkWay = 'left-to-right' | 'right-to-left' | 'toward' | 'away';
export const WALK_WAY_WORDS: Record<WalkWay, string> = {
    'left-to-right': 'crossing frame left to right', 'right-to-left': 'crossing frame right to left',
    toward: 'toward the camera', away: 'away from the camera',
};

/** The way a walk from → to goes as seen by `cam` (its pose when the shot starts): mostly sideways = crossing
 *  the frame, mostly along the lens = toward / away. null = a shuffle (under 10 cm), no way to name. */
export function walkDirection(cam: CameraPose, from: Point, to: Point): WalkWay | null {
    const dx = to.x - from.x, dy = to.y - from.y;
    if (Math.hypot(dx, dy) < 0.1) return null;
    const { fwd, side } = inCameraFrame(cam, dx, dy);
    if (Math.abs(side) >= Math.abs(fwd)) return side > 0 ? 'left-to-right' : 'right-to-left';
    return fwd > 0 ? 'away' : 'toward';
}

/** "left to right" / "toward the camera" → the way; null = no frame way in the words. */
export function parseWalkWay(words: string): WalkWay | null {
    const w = String(words ?? '').toLowerCase();
    if (/\bleft to right\b/.test(w)) return 'left-to-right';
    if (/\bright to left\b/.test(w)) return 'right-to-left';
    if (/\b(toward|towards)\b.*\b(camera|lens)\b/.test(w)) return 'toward';
    if (/\baway\b/.test(w)) return 'away';
    return null;
}

/** "in an arc" / "zig-zag" / "straight" → the shape. Throws in plain words on anything else. */
export function parseWalkShape(words: string): WalkShape {
    const w = String(words ?? '').toLowerCase().trim();
    if (!w || /\bstraight\b/.test(w)) return 'straight';
    if (/\b(arc|arcs|arcing|curve|curves|curved|curving|bend|bends)\b/.test(w)) return 'curve';
    if (/\bzig-?\s?zag/.test(w)) return 'zigzag';
    throw new Error(`"${words}" is not a way to walk — say straight, curve (arc) or zigzag.`);
}

/** Where a walk that goes `way` in this camera's frame ends: up to 4 m from `from`, staying 0.5 m off the walls.
 *  The PLAN spot is what is saved, so every other camera sees the same walk its own way. Throws in plain words
 *  when a wall is right there on that side. */
export function walkEndToward(cam: CameraPose, from: Point, way: WalkWay, plan: Pick<FloorPlan, 'walls'>): Point {
    const f = bearing(cam, cam.aim);
    const deg = way === 'left-to-right' ? f + 90 : way === 'right-to-left' ? f - 90 : way === 'away' ? f : f + 180;
    const ux = Math.cos(deg * DEG), uy = Math.sin(deg * DEG);
    let room = 4.5;
    if (plan.walls.length) {
        const b = roomBounds(plan as FloorPlan);
        const reach = (p: number, u: number, lo: number, hi: number) => (Math.abs(u) < 1e-9 ? Infinity : u > 0 ? (hi - p) / u : (lo - p) / u);
        room = Math.min(room, reach(from.x, ux, b.minX, b.maxX), reach(from.y, uy, b.minY, b.maxY));
    }
    const go = room - 0.5;
    if (go < 1) throw new Error(`There is no room to walk ${WALK_WAY_WORDS[way].replace(/^crossing frame /, '')} from there — a wall is right there. Say where they end instead.`);
    return { x: r3(from.x + ux * go), y: r3(from.y + uy * go) };
}

/** The walk's arrowhead on the diagram: at the end, along the last bit of the path. */
export function walkArrow(s: Point, e: Point, path: WalkShape): { tip: Point; deg: number } {
    const before = path === 'curve' ? curveControl(s, e) : path === 'zigzag' ? zigzagPoints(s, e).slice(-2)[0] : s;
    return { tip: { x: e.x, y: e.y }, deg: bearing(before, e) };
}

/** The SVG arc sweep for a circle move: 1 = clockwise on the plan, 0 = counter-clockwise. */
export function circleSweep(m: ResolvedMove): 0 | 1 {
    return orbit(m) < 0 ? 0 : 1;
}

/* ─── said with a direction ─── */

const DIR_WORDS: [RegExp, MoveDirection][] = [
    [/\b(?:from )?left to right\b/, 'right'], [/\b(?:from )?right to left\b/, 'left'],
    [/\b(counter[- ]?clockwise|anti[- ]?clockwise|ccw)\b/, 'counter-clockwise'],
    [/\b(clockwise|cw)\b/, 'clockwise'],
    [/\bup\b/, 'up'], [/\bdown\b/, 'down'], [/\bleft\b/, 'left'], [/\bright\b/, 'right'],
];

/** A move the way people say it WITH its way ("pan left", "arc counter-clockwise", "dolly left to right",
 *  "tilt down") → the crew term + the direction asked for. `direction` is null when the term already says it
 *  ("Dolly left", "Crane up", "Push in"). null = not a move. */
export function parseMoveWithDirection(words: string): { term: MoveTerm; direction: MoveDirection | null } | null {
    const w = String(words ?? '').trim().toLowerCase().replace(/[_]+/g, ' ').replace(/\s+/g, ' ');
    if (!w) return null;
    const whole = parseMoveTerm(w);
    if (whole) return { term: whole, direction: null };
    for (const [re, dir] of DIR_WORDS) {
        if (!re.test(w)) continue;
        const rest = w.replace(re, ' ').replace(/\b(the|to|camera|move|around|round)\b/g, ' ').replace(/\s+/g, ' ').trim();
        if (/^(dolly|truck|crab)$/.test(rest) && (dir === 'left' || dir === 'right')) return { term: dir === 'left' ? 'dolly-left' : 'dolly-right', direction: null };
        if (/^(crane|boom|jib|pedestal)$/.test(rest) && (dir === 'up' || dir === 'down')) return { term: dir === 'up' ? 'crane-up' : 'crane-down', direction: null };
        const term = parseMoveTerm(rest);
        if (!term) return null;
        if (term === 'dolly-left' || term === 'dolly-right') return { term: dir === 'left' ? 'dolly-left' : dir === 'right' ? 'dolly-right' : term, direction: null };
        return { term, direction: dir };
    }
    return null;
}

/* ─── drag math (the diagram): 1:1, no jump on the first move, the aim turns around the camera ─── */

export type GrabKind = 'body' | 'aim' | 'end' | 'endAim';
export interface Grab {
    kind: GrabKind;
    /** Where the pointer went down (plan metres). */
    from: Point;
    /** body/end: pose − pointer (so the camera doesn't jump to the pointer). */
    offset: Point;
    /** aim/endAim: aim bearing − pointer bearing (so the aim doesn't jump), and the aim's distance (kept). */
    turnOffset: number;
    reach: number;
}

/** Grab a camera (body / its aim dot / the ghost END / the END's aim dot) at a pointer spot. */
export function grabCamera(kind: GrabKind, pointer: Point, pose: CameraPose): Grab {
    return {
        kind, from: { x: pointer.x, y: pointer.y },
        offset: { x: pose.x - pointer.x, y: pose.y - pointer.y },
        turnOffset: wrap(bearing(pose, pose.aim) - bearing(pose, pointer)),
        reach: Math.max(0.5, Math.hypot(pose.aim.x - pose.x, pose.aim.y - pose.y)),
    };
}

/** Where the grabbed camera is with the pointer at `pointer`. Body/END: follows the pointer 1:1 (the aim slides
 *  with it, so it keeps looking the same way), kept inside the room. Aim: turns around the camera; what it looks at
 *  stays as far away. */
export function dragCamera(g: Grab, pose: CameraPose, pointer: Point, plan?: Pick<FloorPlan, 'walls'>): CameraPose {
    if (g.kind === 'aim' || g.kind === 'endAim') {
        if (Math.hypot(pointer.x - pose.x, pointer.y - pose.y) < 0.05) return pose;
        if (Math.hypot(pointer.x - g.from.x, pointer.y - g.from.y) < 1e-9) return pose;
        const a = bearing(pose, pointer) + g.turnOffset;
        const t = along(pose, a, g.reach);
        return { x: pose.x, y: pose.y, aim: { x: r3(t.x), y: r3(t.y) } };
    }
    let p = { x: pointer.x + g.offset.x, y: pointer.y + g.offset.y };
    if (plan?.walls.length) {
        const b = roomBounds(plan as FloorPlan);
        p = { x: Math.min(b.maxX, Math.max(b.minX, p.x)), y: Math.min(b.maxY, Math.max(b.minY, p.y)) };
    }
    const d = { x: p.x - pose.x, y: p.y - pose.y };
    return { x: r3(p.x), y: r3(p.y), aim: { x: r3(pose.aim.x + d.x), y: r3(pose.aim.y + d.y) } };
}

/** Did the pointer really move (a click is not a drag — no save, no undo step)? */
export function dragMoved(g: Grab, pointer: Point): boolean {
    return Math.hypot(pointer.x - g.from.x, pointer.y - g.from.y) > 0.05;
}
