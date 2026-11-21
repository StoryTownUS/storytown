/* ═══════════════════════════════════════════════════════════════
   floating-edge.ts — t_f326192d (2026-10-25)

   OWNER: "Cables are 'floating': they attach to the nearest side of each
   card and re-route as cards move, so they move freely in space instead of
   being pinned to one point."

   Pure geometry: given two RECTANGLES, find the two points on their borders
   that face each other, one per card. No React, no React Flow — so the rule
   that draws the cable is proven by itself.
   ═══════════════════════════════════════════════════════════════ */

export interface Rect { x: number; y: number; width: number; height: number }

export interface FloatingPoints {
    sx: number; sy: number;   // source anchor
    tx: number; ty: number;   // target anchor
}

const cx = (r: Rect) => r.x + r.width / 2;
const cy = (r: Rect) => r.y + r.height / 2;

/**
 * The point on `r`'s border nearest to `(px, py)` — the classic
 * "rectangle intersect line" clip. Falls back to the centre for a
 * degenerate (zero-size) rect.
 */
export function borderPoint(r: Rect, px: number, py: number): { x: number; y: number } {
    const centerX = cx(r);
    const centerY = cy(r);
    const dx = px - centerX;
    const dy = py - centerY;
    if (dx === 0 && dy === 0) return { x: centerX, y: centerY };
    if (r.width <= 0 || r.height <= 0) return { x: centerX, y: centerY };

    const halfW = r.width / 2;
    const halfH = r.height / 2;
    // Scale the centre→point ray until it lands on a border.
    const scaleX = dx === 0 ? Infinity : halfW / Math.abs(dx);
    const scaleY = dy === 0 ? Infinity : halfH / Math.abs(dy);
    const scale = Math.min(scaleX, scaleY);
    return { x: centerX + dx * scale, y: centerY + dy * scale };
}

/**
 * The two floating anchors for a cable between `source` and `target`:
 * each card's border point facing the OTHER card's centre. As either card
 * moves, both points slide around the border — the cable re-routes itself.
 */
export function floatingPoints(source: Rect, target: Rect): FloatingPoints {
    const targetCenter = { x: cx(target), y: cy(target) };
    const sourceCenter = { x: cx(source), y: cy(source) };
    const s = borderPoint(source, targetCenter.x, targetCenter.y);
    const t = borderPoint(target, sourceCenter.x, sourceCenter.y);
    return { sx: s.x, sy: s.y, tx: t.x, ty: t.y };
}
