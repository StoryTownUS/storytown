/* ═══════════════════════════════════════════════════════════════
   Coverage — turn a long room to fit a wide panel (VIEW ONLY, t_f0a9ede0).

   Owner: a long thin room drawn upright in a wide panel is a thin strip (Rosie's 7 × 18 m in Blocking). When the
   room is longer than wide (d > w × 1.3) AND the panel is wider than tall, the drawing turns 90° (clockwise on
   screen) so the long side runs across the panel. NOTHING SAVED changes: plan x/y, northDeg, compass words and
   prompts stay exactly as they are. Only the picture turns; clicks come back through the same turn.

     planViewTurn(room, panel)        0 | 90
     turnTransform(turn)              the <g transform> that turns the drawing (undefined = none)
     turnedView(view, turn)           the viewBox that holds the turned drawing (w and h swap)
     planToView / viewToPlan          a point, plan metres ↔ the turned viewBox (exact inverses)
     viewDeltaToPlan                  a screen-way step (arrow key) → the plan step that LOOKS that way
     uprightAt(turn, x, y)            the counter-turn that keeps a label upright at (x, y)

   rotate(90) in SVG maps (x, y) → (−y, x): plan East (+x) runs DOWN the screen, plan +y runs LEFT, plan −y
   (the top of the plan) runs RIGHT. PURE: no AI, no network, no randomness.
   ═══════════════════════════════════════════════════════════════ */

export type PlanTurn = 0 | 90;
export interface TurnPoint { x: number; y: number }
export interface TurnView { x: number; y: number; w: number; h: number }

/** How much longer than wide the room must be before it turns. */
export const TURN_RATIO = 1.3;

/** 90 when the room is long (d > w × 1.3) and the panel is wider than tall; else 0. A panel not measured yet = 0. */
export function planViewTurn(room: { w: number; d: number }, panel: { w: number; h: number }): PlanTurn {
    if (!(room.w > 0) || !(room.d > 0) || !(panel.w > 0) || !(panel.h > 0)) return 0;
    return room.d > room.w * TURN_RATIO && panel.w > panel.h ? 90 : 0;
}

export const turnTransform = (turn: PlanTurn): string | undefined => (turn ? 'rotate(90)' : undefined);

/** The viewBox of the turned drawing: the plan view box turned with it. */
export function turnedView(v: TurnView, turn: PlanTurn): TurnView {
    return turn ? { x: -(v.y + v.h), y: v.x, w: v.h, h: v.w } : v;
}

export function planToView(p: TurnPoint, turn: PlanTurn): TurnPoint {
    return turn ? { x: -p.y, y: p.x } : { x: p.x, y: p.y };
}

export function viewToPlan(p: TurnPoint, turn: PlanTurn): TurnPoint {
    return turn ? { x: p.y, y: -p.x } : { x: p.x, y: p.y };
}

/** A step the director makes ON SCREEN (arrow right = right on screen) → the plan step that is drawn that way. */
export const viewDeltaToPlan = viewToPlan;

/** The counter-turn for a label at (x, y) inside the turned drawing, so its words read upright. */
export const uprightAt = (turn: PlanTurn, x: number, y: number): string | undefined => (turn ? `rotate(${-turn} ${x} ${y})` : undefined);
