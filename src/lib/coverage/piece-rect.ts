/* ═══════════════════════════════════════════════════════════════
   Coverage: THE drawn rectangle of a room piece (t_0683287c) — ONE copy.
   A piece with a real size (w × d metres, `rot`) is drawn and staged at that size; 90° / 270° swap w and d.
   An old piece with no size = the 0.6 m mark. Read by the Floor plan tab, the Blocking diagram and script staging
   (nobody stands inside a piece unless it is a seat the script names). Pure.
   ═══════════════════════════════════════════════════════════════ */

import type { Point, RoomPiece } from './types';

/** The old pieces' mark (metres) — a piece saved with no size. */
export const PIECE_MARK_M = 0.6;

export interface PieceRect {
    /** Top-left corner on the plan (y down), metres. */
    x: number;
    y: number;
    /** Footprint across (x) and down (y) the plan, after the turn. */
    w: number;
    d: number;
    /** false = an old piece with no size (drawn as the 0.6 m mark). */
    sized: boolean;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The rectangle a piece covers on the plan. */
export function pieceRect(pc: Pick<RoomPiece, 'x' | 'y' | 'w' | 'd' | 'rot'>): PieceRect {
    const turned = pc.rot === 90 || pc.rot === 270;
    const sized = !!(pc.w || pc.d);
    const w = sized ? (turned ? pc.d ?? pc.w! : pc.w ?? pc.d!) : PIECE_MARK_M;
    const d = sized ? (turned ? pc.w ?? pc.d! : pc.d ?? pc.w!) : PIECE_MARK_M;
    return { x: r3(pc.x - w / 2), y: r3(pc.y - d / 2), w: r3(w), d: r3(d), sized };
}

/** Is the point INSIDE the piece's rectangle? On its edge = standing against it (not inside). */
export function insidePiece(pc: Pick<RoomPiece, 'x' | 'y' | 'w' | 'd' | 'rot'>, p: Point): boolean {
    const r = pieceRect(pc), e = 1e-6;
    return p.x > r.x + e && p.x < r.x + r.w - e && p.y > r.y + e && p.y < r.y + r.d - e;
}

/** How far the point is from the piece's rectangle (0 inside), metres. */
export function distToPiece(pc: Pick<RoomPiece, 'x' | 'y' | 'w' | 'd' | 'rot'>, p: Point): number {
    const r = pieceRect(pc);
    const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
    const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.d));
    return Math.hypot(dx, dy);
}
