/* ═══════════════════════════════════════════════════════════════
   Coverage C16c — camera moves in the words a crew uses (owner, 2026-10-27).
     Static · Pan · Tilt · Push in · Pull out · Dolly left · Dolly right · Track (follow subject) ·
     Crane up · Crane down · Arc (orbit) · Handheld · Zoom
   ONE table. Each term saves the shot's existing `movement` word (ShotRow — no new schema value) and, in
   Coverage, the exact term rides on the shot's camera move (CameraMove.term), so "Dolly left" stays
   "Dolly left" and the diagram can draw it.
     still  = nothing travels (Static, Handheld, Zoom)          → no camera move on the diagram
     aim    = the camera turns on its spot (Pan, Tilt)          → drag the aim at the end
     travel = the camera goes somewhere (the rest)              → a ghost END camera to drag
   `moveForTerm` = where a fresh move ends before the director drags it (a starting guess, never a
   final answer: the drag records the move and the direction comes from the drag).
   PURE: no React, no store, no randomness.
   ═══════════════════════════════════════════════════════════════ */
import type { Movement } from '@/lib/schema';
import type { FloorPlan, Point } from './types';
import { roomBounds } from './blocking';
import type { CameraMove, CameraPose, PathShape } from './dance';

export type MoveTerm =
    | 'static' | 'pan' | 'tilt' | 'push-in' | 'pull-out' | 'dolly-left' | 'dolly-right'
    | 'track' | 'crane-up' | 'crane-down' | 'arc' | 'handheld' | 'zoom';
export type MoveKind = 'still' | 'aim' | 'travel';

export interface MoveTermInfo {
    id: MoveTerm;
    /** The word in the pull-down. */
    label: string;
    /** The shot's saved movement word (ShotRow.movement). */
    movement: Movement;
    kind: MoveKind;
    /** The path a fresh move takes (Advanced can change it). */
    path?: PathShape;
}

export const MOVE_TERMS: readonly MoveTermInfo[] = [
    { id: 'static', label: 'Static', movement: 'static', kind: 'still' },
    { id: 'pan', label: 'Pan', movement: 'pan', kind: 'aim', path: 'turn' },
    { id: 'tilt', label: 'Tilt', movement: 'tilt', kind: 'aim', path: 'turn' },
    { id: 'push-in', label: 'Push in', movement: 'push-in', kind: 'travel', path: 'straight' },
    { id: 'pull-out', label: 'Pull out', movement: 'pull-out', kind: 'travel', path: 'straight' },
    { id: 'dolly-left', label: 'Dolly left', movement: 'dolly', kind: 'travel', path: 'straight' },
    { id: 'dolly-right', label: 'Dolly right', movement: 'dolly', kind: 'travel', path: 'straight' },
    { id: 'track', label: 'Track (follow subject)', movement: 'tracking', kind: 'travel', path: 'straight' },
    { id: 'crane-up', label: 'Crane up', movement: 'crane', kind: 'travel', path: 'straight' },
    { id: 'crane-down', label: 'Crane down', movement: 'crane', kind: 'travel', path: 'straight' },
    { id: 'arc', label: 'Arc (orbit)', movement: 'dolly', kind: 'travel', path: 'circle' },
    { id: 'handheld', label: 'Handheld', movement: 'handheld', kind: 'still' },
    { id: 'zoom', label: 'Zoom', movement: 'zoom', kind: 'still' },
];

export const isMoveTerm = (v: unknown): v is MoveTerm => MOVE_TERMS.some((t) => t.id === v);
export function moveTermInfo(t: MoveTerm): MoveTermInfo {
    return MOVE_TERMS.find((x) => x.id === t)!;
}

/** The term a saved movement word reads as when no term was saved. Dolly / Crane / Whip-pan have no single
 *  term (which way?) → null; the pull-down then shows the saved word as it is. */
export function termOfMovement(m: Movement | string | null | undefined): MoveTerm | null {
    switch (m ?? 'static') {
        case 'static': return 'static';
        case 'pan': return 'pan';
        case 'tilt': return 'tilt';
        case 'push-in': return 'push-in';
        case 'pull-out': return 'pull-out';
        case 'tracking': return 'track';
        case 'handheld': return 'handheld';
        case 'zoom': return 'zoom';
        default: return null;
    }
}

/** The shot's term: the saved term when it still matches the shot's movement word, else the word's own term. */
export function shotMoveTerm(movement: Movement | string | null | undefined, saved?: MoveTerm | null): MoveTerm | null {
    if (saved && isMoveTerm(saved) && moveTermInfo(saved).movement === (movement ?? 'static')) return saved;
    return termOfMovement(movement);
}

const SAY: Record<string, MoveTerm> = {
    'static': 'static', 'still': 'static', 'locked off': 'static', 'none': 'static',
    'pan': 'pan', 'tilt': 'tilt',
    'push in': 'push-in', 'push': 'push-in', 'dolly in': 'push-in', 'push-in': 'push-in',
    'pull out': 'pull-out', 'pull back': 'pull-out', 'dolly out': 'pull-out', 'pull-out': 'pull-out',
    'dolly left': 'dolly-left', 'truck left': 'dolly-left', 'dolly right': 'dolly-right', 'truck right': 'dolly-right',
    'track': 'track', 'tracking': 'track', 'follow': 'track', 'track (follow subject)': 'track', 'follow subject': 'track',
    'crane up': 'crane-up', 'boom up': 'crane-up', 'crane down': 'crane-down', 'boom down': 'crane-down',
    'arc': 'arc', 'orbit': 'arc', 'arc (orbit)': 'arc', 'circle': 'arc',
    'handheld': 'handheld', 'hand held': 'handheld', 'zoom': 'zoom', 'zoom in': 'zoom', 'zoom out': 'zoom',
};

/** A move the way people say it ("push in", "Dolly Left", "orbit", "dolly-right") → the term; null = not one. */
/** H-RUN-27: how a move is done is not which move — "slow push in", "a gentle pan" = push in / pan. */
const MANNER = /\b(a|an|very|slow|slowly|gentle|gently|quick|quickly|fast|subtle|subtly|smooth|smoothly|steady|slight|slightly|small|little|camera|shot|move)\b/g;
export function parseMoveTerm(word: string): MoveTerm | null {
    const w = String(word ?? '').trim().toLowerCase().replace(/[_]+/g, ' ').replace(MANNER, ' ').replace(/\s+/g, ' ').trim();
    if (!w) return null;
    if (isMoveTerm(w)) return w;
    return SAY[w] ?? SAY[w.replace(/-/g, ' ')] ?? null;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** A fresh move for a term from where the camera stands (null = the camera does not travel or turn).
 *  push in 40% toward what it looks at · pull out 40% back · dolly / track 1.5–2 m sideways (aim slides with it) ·
 *  crane a short push (the height is in the word) · arc 60° around what it looks at · pan 45° · tilt holds the
 *  aim (it is up/down). Ends inside the room. */
export function moveForTerm(term: MoveTerm, start: CameraPose, plan: Pick<FloorPlan, 'walls'>): CameraMove | null {
    const info = moveTermInfo(term);
    if (info.kind === 'still') return null;
    const s: CameraPose = { x: r3(start.x), y: r3(start.y), aim: { x: r3(start.aim.x), y: r3(start.aim.y) } };
    const clamp = (p: Point): Point => {
        if (!plan.walls.length) return { x: r3(p.x), y: r3(p.y) };
        const b = roomBounds(plan as FloorPlan);
        return { x: r3(Math.min(b.maxX, Math.max(b.minX, p.x))), y: r3(Math.min(b.maxY, Math.max(b.minY, p.y))) };
    };
    const dx = s.aim.x - s.x, dy = s.aim.y - s.y, L = Math.hypot(dx, dy) || 1;
    const fx = dx / L, fy = dy / L;          // facing
    const rx = -fy, ry = fx;                 // the camera's right (y-down plan)
    const rot = (p: Point, c: Point, deg: number): Point => {
        const a = deg * Math.PI / 180, ex = p.x - c.x, ey = p.y - c.y;
        return { x: r3(c.x + ex * Math.cos(a) - ey * Math.sin(a)), y: r3(c.y + ex * Math.sin(a) + ey * Math.cos(a)) };
    };
    const slide = (mx: number, my: number): CameraMove => {
        const e = clamp({ x: s.x + mx, y: s.y + my });
        return { start: s, end: { ...e, aim: { x: r3(s.aim.x + (e.x - s.x)), y: r3(s.aim.y + (e.y - s.y)) } }, path: info.path!, term };
    };
    switch (term) {
        case 'pan': return { start: s, end: { x: s.x, y: s.y, aim: rot(s.aim, s, 45) }, path: 'turn', term };
        case 'tilt': return { start: s, end: { x: s.x, y: s.y, aim: { ...s.aim } }, path: 'turn', term, vertical: 'up' };
        case 'push-in': return { start: s, end: { ...clamp({ x: s.x + dx * 0.4, y: s.y + dy * 0.4 }), aim: { ...s.aim } }, path: 'straight', term };
        case 'pull-out': return { start: s, end: { ...clamp({ x: s.x - dx * 0.4, y: s.y - dy * 0.4 }), aim: { ...s.aim } }, path: 'straight', term };
        case 'crane-up':
        case 'crane-down': return { start: s, end: { ...clamp({ x: s.x + dx * 0.2, y: s.y + dy * 0.2 }), aim: { ...s.aim } }, path: 'straight', term };
        case 'dolly-left': return slide(-rx * 1.5, -ry * 1.5);
        case 'dolly-right': return slide(rx * 1.5, ry * 1.5);
        case 'track': return slide(rx * 2, ry * 2);
        case 'arc': return { start: s, end: { ...clamp(rot(s, s.aim, 60)), aim: { ...s.aim } }, path: 'circle', term };
        default: return null;
    }
}
