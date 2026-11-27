import { describe, it, expect } from 'vitest';
import {
    applyHomography, drawWarpedMesh, IDENTITY_H, invertHomography, meshDivisions, solveHomography, sourceQuad,
    triangleAffine, type MeshCtx, type Pt, type Quad,
} from '@/lib/compose-homography';

const W = 1000, H = 500;
const src = sourceQuad(W, H);
const dst: Quad = [{ x: 120, y: 80 }, { x: 1400, y: 200 }, { x: 1300, y: 950 }, { x: 60, y: 700 }];

describe('solveHomography — exact 4-point corner pin', () => {
    it('maps all 4 corners exactly', () => {
        const Hm = solveHomography(src, dst);
        src.forEach((p, i) => {
            const q = applyHomography(Hm, p);
            expect(q.x).toBeCloseTo(dst[i].x, 9);
            expect(q.y).toBeCloseTo(dst[i].y, 9);
        });
    });

    it('maps the centre to where the diagonals cross (projective centre, not the average)', () => {
        const Hm = solveHomography(src, dst);
        const c = applyHomography(Hm, { x: W / 2, y: H / 2 });
        // Intersection of dst diagonals 0→2 and 1→3.
        const [a, b, cc, d] = dst;
        const den = (a.x - cc.x) * (b.y - d.y) - (a.y - cc.y) * (b.x - d.x);
        const t = ((a.x - b.x) * (b.y - d.y) - (a.y - b.y) * (b.x - d.x)) / den;
        const X = { x: a.x + t * (cc.x - a.x), y: a.y + t * (cc.y - a.y) };
        expect(c.x).toBeCloseTo(X.x, 6);
        expect(c.y).toBeCloseTo(X.y, 6);
    });

    it('identity corners = no change', () => {
        const Hm = solveHomography(src, src);
        Hm.forEach((v, i) => expect(v).toBeCloseTo(IDENTITY_H[i], 12));
        const p = applyHomography(Hm, { x: 321.5, y: 77.25 });
        expect(p.x).toBeCloseTo(321.5, 9);
        expect(p.y).toBeCloseTo(77.25, 9);
    });

    it('inverse takes points back', () => {
        const Hm = solveHomography(src, dst);
        const inv = invertHomography(Hm);
        for (const p of [{ x: 0, y: 0 }, { x: 250, y: 400 }, { x: 999, y: 1 }]) {
            const back = applyHomography(inv, applyHomography(Hm, p));
            expect(back.x).toBeCloseTo(p.x, 6);
            expect(back.y).toBeCloseTo(p.y, 6);
        }
    });

    it('flipped source mirrors inside the pin', () => {
        const Hm = solveHomography(sourceQuad(W, H, true, false), dst);
        const q = applyHomography(Hm, { x: W, y: 0 }); // picture's top-RIGHT lands on the pin's top-LEFT
        expect(q.x).toBeCloseTo(dst[0].x, 9);
        expect(q.y).toBeCloseTo(dst[0].y, 9);
    });

    it('refuses degenerate / folded shapes loudly', () => {
        const line: Pt[] = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }];
        expect(() => solveHomography(src, line)).toThrow(/Corner pin/);
        const bow: Pt[] = [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 100, y: 0 }, { x: 0, y: 100 }];
        expect(() => solveHomography(sourceQuad(1, 1), bow)).toThrow(/Corner pin/);
        expect(() => solveHomography(src, [{ x: NaN, y: 0 }, dst[1], dst[2], dst[3]])).toThrow(/finite/);
    });
});

describe('2D mesh fallback', () => {
    it('triangleAffine maps a triangle exactly', () => {
        const s: [Pt, Pt, Pt] = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
        const t: [Pt, Pt, Pt] = [{ x: 5, y: 5 }, { x: 25, y: 9 }, { x: 3, y: 30 }];
        const [a, b, c, d, e, f] = triangleAffine(s, t);
        s.forEach((p, i) => {
            expect(a * p.x + c * p.y + e).toBeCloseTo(t[i].x, 9);
            expect(b * p.x + d * p.y + f).toBeCloseTo(t[i].y, 9);
        });
    });

    it('identity pin needs only the coarsest grid; a strong pin refines it to stay within ~1 px', () => {
        expect(meshDivisions(solveHomography(src, src), W, H)).toBe(8);
        const strong: Quad = [{ x: 0, y: 0 }, { x: 4000, y: 300 }, { x: 4000, y: 1900 }, { x: 0, y: 2200 }];
        const Hm = solveHomography(src, strong);
        const n = meshDivisions(Hm, W, H);
        expect(n).toBeGreaterThan(8);
        // Spot-check a mid-cell point: straight-line interpolation vs true map ≤ 1 px.
        const cw = W / n, ch = H / n;
        const i = Math.floor(n / 3), j = Math.floor(n / 2);
        const A = applyHomography(Hm, { x: i * cw, y: j * ch }), B = applyHomography(Hm, { x: (i + 1) * cw, y: (j + 1) * ch });
        const M = applyHomography(Hm, { x: (i + 0.5) * cw, y: (j + 0.5) * ch });
        expect(Math.hypot(M.x - (A.x + B.x) / 2, M.y - (A.y + B.y) / 2)).toBeLessThanOrEqual(1);
    });

    it('drawWarpedMesh draws 2 triangles per cell, each clipped then transformed', () => {
        const calls: string[] = [];
        const ctx: MeshCtx = {
            save: () => calls.push('save'), restore: () => calls.push('restore'), beginPath: () => calls.push('beginPath'),
            moveTo: () => calls.push('moveTo'), lineTo: () => calls.push('lineTo'), closePath: () => calls.push('closePath'),
            clip: () => calls.push('clip'), setTransform: () => calls.push('setTransform'), drawImage: () => calls.push('drawImage'),
        };
        const n = drawWarpedMesh(ctx, {} as CanvasImageSource, W, H, dst);
        expect(calls.filter(c => c === 'drawImage')).toHaveLength(2 * n * n);
        expect(calls.filter(c => c === 'clip')).toHaveLength(2 * n * n);
        expect(calls.slice(0, 9)).toEqual(['save', 'beginPath', 'moveTo', 'lineTo', 'lineTo', 'closePath', 'clip', 'setTransform', 'drawImage']);
    });
});
