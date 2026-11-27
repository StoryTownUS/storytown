/* ═══════════════════════════════════════════════════════════════
   Coverage — the Blocking diagram fills its panel (t_0f8c7b74, owner walk-through 2026-10-29: "big empty space
   around a small room; the OUTSIDE box wastes space and makes things hard to grab").

     diagramView(room, band, points)   the view box: the room + the slim outside ring + a small margin (and any
                                       saved light that still stands farther out, so nothing goes missing)
     markScale(view)                   the size of the marks (cameras, people, lights, hit areas) — in metres, so
                                       they grow with the room when the panel grows
     roomFill(view, room, w, h)        how much of the panel's smaller side the room covers (0..1) — the test's ruler

   The drawing uses preserveAspectRatio "meet", so the view box is scaled up until it touches the panel.
   PURE: no AI, no network, no randomness.
   ═══════════════════════════════════════════════════════════════ */

export interface Box { minX: number; minY: number; maxX: number; maxY: number }
export interface View { x: number; y: number; w: number; h: number }

/** A small margin past the ring, as a share of the room's SHORT side (things on the ring stay grabbable). */
export const VIEW_MARGIN = 0.01;

export function diagramView(room: Box, band: number, points: readonly { x: number; y: number }[] = []): View {
    const pad = band + VIEW_MARGIN * Math.min(room.maxX - room.minX, room.maxY - room.minY);
    let minX = room.minX - pad, minY = room.minY - pad, maxX = room.maxX + pad, maxY = room.maxY + pad;
    for (const p of points) {   // an old save's lamp 3 m out: the view grows to keep it on screen
        minX = Math.min(minX, p.x - band); maxX = Math.max(maxX, p.x + band);
        minY = Math.min(minY, p.y - band); maxY = Math.max(maxY, p.y + band);
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Mark size in metres: a fixed share of the view, so a mark keeps its size on screen as the room fills the panel. */
export function markScale(view: View): number {
    return Math.max(view.w, view.h) / 14;
}

/** The room's share of the panel's smaller side once the view is fitted ("meet") into a w × h panel. */
export function roomFill(view: View, room: Box, panelW: number, panelH: number): number {
    const s = Math.min(panelW / view.w, panelH / view.h);
    return panelW <= panelH ? ((room.maxX - room.minX) * s) / panelW : ((room.maxY - room.minY) * s) / panelH;
}
