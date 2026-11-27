import { describe, it, expect } from 'vitest';
import { borderPoint, floatingPoints, type Rect } from '@/components/vpb/floating-edge';

/* ═══════════════════════════════════════════════════════════════
   t_f326192d — "Cables are 'floating': they attach to the nearest side of
   each card and re-route as cards move." These prove the geometry.
   ═══════════════════════════════════════════════════════════════ */

const box = (x: number, y: number, w = 100, h = 60): Rect => ({ x, y, width: w, height: h });

describe('borderPoint — the nearest point on a card border', () => {
    it('a point to the RIGHT lands on the right edge, at mid-height', () => {
        const r = box(0, 0, 100, 60);           // centre (50,30)
        const p = borderPoint(r, 500, 30);       // straight right
        expect(p.x).toBeCloseTo(100);
        expect(p.y).toBeCloseTo(30);
    });

    it('a point BELOW lands on the bottom edge, at mid-width', () => {
        const r = box(0, 0, 100, 60);
        const p = borderPoint(r, 50, 500);
        expect(p.x).toBeCloseTo(50);
        expect(p.y).toBeCloseTo(60);
    });

    it('a diagonal point sits ON the border, never outside the card', () => {
        const r = box(0, 0, 100, 60);
        const p = borderPoint(r, 300, 300);
        const onEdge = p.x === 100 || p.x === 0 || p.y === 60 || p.y === 0;
        expect(onEdge).toBe(true);
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(100);
    });

    it('a degenerate card falls back to its centre (never NaN)', () => {
        const p = borderPoint({ x: 10, y: 20, width: 0, height: 0 }, 99, 99);
        expect(p.x).toBe(10);
        expect(p.y).toBe(20);
    });
});

describe('floatingPoints — the cable re-routes as cards move', () => {
    it('side-by-side: the anchors face each other (left card right edge → right card left edge)', () => {
        const a = box(0, 0, 100, 60);            // centre (50,30)
        const b = box(300, 0, 100, 60);          // centre (350,30)
        const f = floatingPoints(a, b);
        expect(f.sx).toBeCloseTo(100);           // right edge of A
        expect(f.tx).toBeCloseTo(300);           // left edge of B
        expect(f.sy).toBeCloseTo(30);
        expect(f.ty).toBeCloseTo(30);
    });

    it('stacked: the anchors use the BOTTOM/TOP edges instead', () => {
        const a = box(0, 0, 100, 60);            // centre (50,30)
        const b = box(0, 300, 100, 60);          // centre (50,330)
        const f = floatingPoints(a, b);
        expect(f.sy).toBeCloseTo(60);            // bottom edge of A
        expect(f.ty).toBeCloseTo(300);           // top edge of B
        expect(f.sx).toBeCloseTo(50);
        expect(f.tx).toBeCloseTo(50);
    });

    it('MOVING the target re-routes the anchors — they slide to the new nearest sides', () => {
        const a = box(0, 0, 100, 60);
        const before = floatingPoints(a, box(300, 0, 100, 60));      // to the right
        const after  = floatingPoints(a, box(0, 300, 100, 60));      // below
        // The source anchor moved from A's right edge to A's bottom edge.
        expect(before.sx).toBeCloseTo(100);
        expect(after.sy).toBeCloseTo(60);
        expect(before.sx === after.sx && before.sy === after.sy).toBe(false);
    });

    it('the anchors are symmetric: swapping the cards swaps the ends', () => {
        const a = box(0, 0, 100, 60);
        const b = box(300, 40, 100, 60);
        const f = floatingPoints(a, b);
        const g = floatingPoints(b, a);
        expect(f.sx).toBeCloseTo(g.tx);
        expect(f.sy).toBeCloseTo(g.ty);
        expect(f.tx).toBeCloseTo(g.sx);
        expect(f.ty).toBeCloseTo(g.sy);
    });

    it('never returns NaN for any pair of real boxes', () => {
        const boxes = [box(0, 0), box(500, 0), box(0, 500), box(500, 500), box(-300, 200)];
        for (const a of boxes) for (const b of boxes) {
            if (a === b) continue;
            const f = floatingPoints(a, b);
            for (const v of [f.sx, f.sy, f.tx, f.ty]) expect(Number.isFinite(v)).toBe(true);
        }
    });
});
