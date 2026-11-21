import { describe, it, expect } from 'vitest';
import {
    centeredRectForAspect, resizeFromCorner, rectToPixels, clampRect, isFullRect,
    applyAdjustments, NO_ADJUST, FULL_RECT,
} from '@/lib/image-local-ops';

const close = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

describe('crop math', () => {
    it('16:9 on a 4:3 image = full width, centred band', () => {
        const r = centeredRectForAspect(4000, 3000, 16 / 9);
        expect(r.w).toBe(1);
        const px = rectToPixels(r, 4000, 3000);
        expect(Math.abs(px.sw / px.sh - 16 / 9)).toBeLessThan(0.01);
        expect(close(r.y, (1 - r.h) / 2)).toBe(true);
    });
    it('1:1 on a wide image = full height, centred', () => {
        const r = centeredRectForAspect(5504, 3072, 1);
        expect(r.h).toBe(1);
        const px = rectToPixels(r, 5504, 3072);
        expect(Math.abs(px.sw - px.sh)).toBeLessThanOrEqual(1);
    });
    it('free = whole image', () => {
        expect(isFullRect(centeredRectForAspect(100, 50, null))).toBe(true);
    });
    it('corner drag keeps the opposite corner fixed, stays inside, and holds a locked ratio', () => {
        const start = centeredRectForAspect(1600, 900, 1); // square
        const r = resizeFromCorner(start, 'se', 0.5, 0.1, 1600, 900, 1);
        expect(close(r.x, start.x)).toBe(true);
        expect(close(r.y, start.y)).toBe(true);
        expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9);
        expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
        const px = rectToPixels(r, 1600, 900);
        expect(Math.abs(px.sw - px.sh)).toBeLessThanOrEqual(1);
        const nw = resizeFromCorner({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'nw', -0.1, -0.05, 1000, 1000, null);
        expect(close(nw.x + nw.w, 0.7)).toBe(true);
        expect(close(nw.y + nw.h, 0.7)).toBe(true);
    });
    it('clampRect pulls a moved box back inside', () => {
        const r = clampRect({ x: 0.8, y: -0.2, w: 0.5, h: 0.5 });
        expect(r.x + r.w).toBeLessThanOrEqual(1);
        expect(r.y).toBe(0);
        expect(isFullRect(FULL_RECT)).toBe(true);
    });
});

describe('adjust math', () => {
    const px = () => new Uint8ClampedArray([200, 100, 50, 255, 20, 20, 20, 128]);
    it('all zero leaves pixels (and alpha) untouched', () => {
        const p = px(); applyAdjustments(p, NO_ADJUST);
        expect(Array.from(p)).toEqual(Array.from(px()));
    });
    it('exposure brightens, saturation -100 makes grey, alpha never changes', () => {
        const a = px(); applyAdjustments(a, { ...NO_ADJUST, exposure: 50 });
        expect(a[0]).toBeGreaterThan(200); expect(a[4]).toBeGreaterThan(20); expect(a[7]).toBe(128);
        const g = px(); applyAdjustments(g, { ...NO_ADJUST, saturation: -100 });
        expect(Math.abs(g[0] - g[1])).toBeLessThanOrEqual(1); expect(Math.abs(g[1] - g[2])).toBeLessThanOrEqual(1);
    });
    it('contrast pushes away from mid-grey; shadows lift darks more than lights; warmth adds red, takes blue', () => {
        const c = px(); applyAdjustments(c, { ...NO_ADJUST, contrast: 50 });
        expect(c[0]).toBeGreaterThan(200); expect(c[4]).toBeLessThan(20);
        const s = px(); applyAdjustments(s, { ...NO_ADJUST, shadows: 100 });
        expect(s[4] - 20).toBeGreaterThan(s[0] - 200);
        const w = px(); applyAdjustments(w, { ...NO_ADJUST, warmth: 100 });
        expect(w[0]).toBeGreaterThan(200); expect(w[2]).toBeLessThan(50);
    });
});
