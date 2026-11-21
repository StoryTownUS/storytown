/* t_0f8c7b74 — the Blocking diagram fills its panel: the room covers ≥80% of the panel's smaller side, the outside
   band is a slim ring, and marks (hit sizes) grow with the panel. */
import { describe, it, expect } from 'vitest';
import { diagramView, markScale, roomFill } from '@/lib/coverage/diagram-fit';
import { outsideBandOf, outsideRingOf, OUTSIDE_BAND_M } from '@/lib/coverage/light-outside';

const box = (w: number, h: number) => ({ minX: 0, minY: 0, maxX: w, maxY: h });
const plan = (w: number, h: number) => ({ walls: [
    { id: 'n', a: { x: 0, y: 0 }, b: { x: w, y: 0 } }, { id: 'e', a: { x: w, y: 0 }, b: { x: w, y: h } },
    { id: 's', a: { x: w, y: h }, b: { x: 0, y: h } }, { id: 'w', a: { x: 0, y: h }, b: { x: 0, y: 0 } },
] } as never);

describe('diagram fit', () => {
    const rooms: [number, number][] = [[10, 8], [40, 27], [5, 5], [20, 6], [6, 20], [3, 12]];
    const panels: [number, number][] = [[1536 * 0.45, 600], [1536, 760], [420, 380], [380, 640]];
    it('the room fills ≥80% of the panel\'s smaller side (side panel and full screen)', () => {
        for (const [w, h] of rooms) for (const [pw, ph] of panels) {
            const room = box(w, h);
            const v = diagramView(room, outsideBandOf(plan(w, h)));
            const fill = roomFill(v, room, pw, ph);
            // a room much longer than the panel touches the long side instead — then it is the long side that's full
            const s = Math.min(pw / v.w, ph / v.h);
            const longFill = Math.max(w * s / pw, h * s / ph);
            expect(Math.max(fill, longFill), `${w}x${h} in ${pw}x${ph}`).toBeGreaterThanOrEqual(0.8);
        }
    });
    it('a room in a panel of its own shape fills ≥80% of the smaller side', () => {
        for (const [w, h] of rooms) {
            const room = box(w, h);
            const v = diagramView(room, outsideBandOf(plan(w, h)));
            expect(roomFill(v, room, w * 50, h * 50)).toBeGreaterThanOrEqual(0.8);
        }
    });
    it('the outside band is a slim ring (not the old 3 m box); the sun stands on its middle', () => {
        expect(outsideBandOf(plan(10, 8))).toBe(0.64);
        expect(outsideBandOf(plan(40, 27))).toBe(1.2);
        expect(outsideBandOf(plan(3, 3))).toBe(0.3);
        expect(outsideRingOf(plan(10, 8))).toBe(0.32);
        expect(outsideBandOf(plan(40, 27))).toBeLessThan(OUTSIDE_BAND_M);
    });
    it('an old save\'s light far outside still fits in the view', () => {
        const v = diagramView(box(10, 8), 0.64, [{ x: -3, y: 4 }]);
        expect(v.x).toBeLessThanOrEqual(-3);
    });
    it('marks are a share of the view, so they grow with the room on screen; same input = same answer', () => {
        const small = diagramView(box(5, 5), 0.5), big = diagramView(box(40, 27), 1.2);
        expect(markScale(big) / markScale(small)).toBeCloseTo(Math.max(big.w, big.h) / Math.max(small.w, small.h));
        expect(diagramView(box(10, 8), 0.8)).toEqual(diagramView(box(10, 8), 0.8));
    });
});
