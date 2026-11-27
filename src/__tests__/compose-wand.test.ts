import { describe, expect, it } from 'vitest';
import {
    clampHardness, clampQuickSize, clampTolerance, colourDistance, dabsBetween, magicWandSel, nextWand, quickModeFor, quickSelectDab,
    WAND_TOLERANCE_DEFAULT,
} from '@/lib/compose-wand';
import { combineSel, featherSel, rectSel } from '@/lib/compose-selection';

const count = (a: Uint8ClampedArray) => a.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);

/** w×h picture, `paint(x, y)` → [r, g, b, a]. */
function pic(w: number, h: number, paint: (x: number, y: number) => [number, number, number, number]) {
    const d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(paint(x, y), (y * w + x) * 4);
    return d;
}
const RED: [number, number, number, number] = [220, 20, 20, 255];
const BLUE: [number, number, number, number] = [20, 20, 220, 255];

describe('Magic wand', () => {
    // Two red squares on blue, not touching: left (2..5) and right (12..15).
    const W = 20, H = 10;
    const twoSquares = pic(W, H, (x, y) => (y >= 2 && y < 6 && ((x >= 2 && x < 6) || (x >= 12 && x < 16)) ? RED : BLUE));

    it('contiguous: only the patch you clicked', () => {
        const m = magicWandSel(twoSquares, W, H, { x: 3.4, y: 3.2 }, { tolerance: 32, contiguous: true })!;
        expect(count(m.a)).toBe(16);
        expect(m.a[3 * W + 3]).toBe(255);
        expect(m.a[3 * W + 13]).toBe(0);
    });
    it('contiguous off: that colour everywhere', () => {
        const m = magicWandSel(twoSquares, W, H, { x: 3, y: 3 }, { tolerance: 32, contiguous: false })!;
        expect(count(m.a)).toBe(32);
        expect(m.a[3 * W + 13]).toBe(255);
    });
    it('tolerance: 0 = exact colour, higher takes the near shades', () => {
        const ramp = pic(10, 1, x => [x * 10, 0, 0, 255]);
        expect(count(magicWandSel(ramp, 10, 1, { x: 0, y: 0 }, { tolerance: 0, contiguous: true })!.a)).toBe(1);
        expect(count(magicWandSel(ramp, 10, 1, { x: 0, y: 0 }, { tolerance: 32, contiguous: true })!.a)).toBe(4);
        expect(count(magicWandSel(ramp, 10, 1, { x: 0, y: 0 }, { tolerance: 255, contiguous: true })!.a)).toBe(10);
        expect(WAND_TOLERANCE_DEFAULT).toBe(32);
    });
    it('a gap breaks a contiguous run; outside the picture selects nothing', () => {
        const striped = pic(9, 1, x => (x === 4 ? BLUE : RED));
        expect(count(magicWandSel(striped, 9, 1, { x: 0, y: 0 }, { tolerance: 32, contiguous: true })!.a)).toBe(4);
        expect(magicWandSel(striped, 9, 1, { x: -1, y: 0 }, { tolerance: 32, contiguous: true })).toBeNull();
        expect(magicWandSel(striped, 9, 1, { x: 9, y: 0 }, { tolerance: 32, contiguous: true })).toBeNull();
    });
    it('see-through pixels match each other; alpha counts as a channel', () => {
        const a = pic(2, 1, x => (x === 0 ? [0, 0, 0, 0] : [255, 255, 255, 0]));
        expect(colourDistance(a, 4, [0, 0, 0, 0])).toBe(0);
        const b = pic(1, 1, () => [10, 10, 10, 100]);
        expect(colourDistance(b, 0, [10, 10, 10, 255])).toBe(155);
    });
    it('refuses a sample of the wrong size (loud, not silent)', () => {
        expect(() => magicWandSel(new Uint8ClampedArray(10), 2, 2, { x: 0, y: 0 }, { tolerance: 32, contiguous: true })).toThrow(/expected 16/);
    });
    it('works with Job 40: Add / Subtract / Feather', () => {
        const left = magicWandSel(twoSquares, W, H, { x: 3, y: 3 }, { tolerance: 32, contiguous: true })!;
        const right = magicWandSel(twoSquares, W, H, { x: 13, y: 3 }, { tolerance: 32, contiguous: true })!;
        const both = combineSel(left, right, 'add')!;
        expect(count(both.a)).toBe(32);
        expect(count(combineSel(both, left, 'subtract')!.a)).toBe(16);
        const soft = featherSel(left, 2);
        expect(soft.a[3 * W + 1]).toBeGreaterThan(0);
        expect(soft.a[3 * W + 1]).toBeLessThan(255);
    });
});

describe('Quick selection', () => {
    // Left half dark grey, right half white: a hard edge at x = 30.
    const W = 60, H = 40;
    const halves = pic(W, H, x => (x < 30 ? [60, 60, 60, 255] : [250, 250, 250, 255]));

    it('one dab grows over the same colour and stops at the edge', () => {
        const into = new Uint8ClampedArray(W * H);
        quickSelectDab(halves, W, H, { x: 15, y: 20 }, 10, 100, into);
        // grew well past the 5 px brush radius…
        expect(into[20 * W + 2]).toBe(255);
        expect(into[20 * W + 28]).toBe(255);
        expect(into[5 * W + 15]).toBe(255);
        // …but nothing on the other side of the edge
        for (let y = 0; y < H; y++) for (let x = 30; x < W; x++) expect(into[y * W + x]).toBe(0);
    });
    it('growth stays local (3× the brush radius)', () => {
        const flat = pic(200, 10, () => [100, 100, 100, 255]);
        const into = new Uint8ClampedArray(200 * 10);
        quickSelectDab(flat, 200, 10, { x: 100, y: 5 }, 10, 100, into);
        expect(into[5 * 200 + 100]).toBe(255);
        expect(into[5 * 200 + 114]).toBe(255);
        expect(into[5 * 200 + 130]).toBe(0);
        expect(into[5 * 200 + 60]).toBe(0);
    });
    it('the brush footprint is always selected; low Hardness fades its edge across an edge', () => {
        const hard = new Uint8ClampedArray(W * H);
        quickSelectDab(halves, W, H, { x: 25, y: 20 }, 20, 100, hard);
        // centre on the dark side → the white pixels under the brush still count (you painted them)
        expect(hard[20 * W + 31]).toBe(255);
        expect(hard[20 * W + 40]).toBe(0);
        const soft = new Uint8ClampedArray(W * H);
        quickSelectDab(halves, W, H, { x: 25, y: 20 }, 20, 0, soft);
        expect(soft[20 * W + 33]).toBeGreaterThan(0);
        expect(soft[20 * W + 33]).toBeLessThan(255);
        expect(soft[20 * W + 37]).toBe(0);
    });
    it('dabs never lower what a stroke already has; wrong-size masks are refused', () => {
        const into = new Uint8ClampedArray(W * H).fill(255);
        quickSelectDab(halves, W, H, { x: 15, y: 20 }, 10, 0, into);
        expect(count(into)).toBe(W * H);
        expect(() => quickSelectDab(halves, W, H, { x: 1, y: 1 }, 10, 100, new Uint8ClampedArray(3))).toThrow(/stroke mask/);
    });
    it('a fast drag leaves no gaps: dabs every quarter brush', () => {
        const d = dabsBetween({ x: 0, y: 0 }, { x: 40, y: 0 }, 20);
        expect(d.length).toBe(8);
        expect(d[d.length - 1]).toEqual({ x: 40, y: 0 });
        expect(dabsBetween({ x: 0, y: 0 }, { x: 0, y: 0 }, 20)).toEqual([{ x: 0, y: 0 }]);
    });
    it('Alt subtracts, Shift adds, and after the first stroke it adds by itself', () => {
        expect(quickModeFor({ shiftKey: false, altKey: false }, 'new', false)).toBe('new');
        expect(quickModeFor({ shiftKey: false, altKey: false }, 'new', true)).toBe('add');
        expect(quickModeFor({ shiftKey: false, altKey: true }, 'new', true)).toBe('subtract');
        expect(quickModeFor({ shiftKey: true, altKey: false }, 'subtract', true)).toBe('add');
        expect(quickModeFor({ shiftKey: false, altKey: false }, 'subtract', true)).toBe('subtract');
        // a subtract stroke takes pixels off a selection
        const base = rectSel(W, H, { x0: 0, y0: 0, x1: W, y1: H });
        const stroke = new Uint8ClampedArray(W * H);
        quickSelectDab(halves, W, H, { x: 15, y: 20 }, 10, 100, stroke);
        const after = combineSel(base, { w: W, h: H, a: stroke }, 'subtract')!;
        expect(after.a[20 * W + 15]).toBe(0);
        expect(after.a[20 * W + 45]).toBe(255);
    });
});

describe('Smart selection numbers', () => {
    it('clamps Tolerance 0–255, Size 1–1000, Hardness 0–100', () => {
        expect(clampTolerance(-4)).toBe(0);
        expect(clampTolerance(300)).toBe(255);
        expect(clampTolerance(NaN)).toBe(32);
        expect(clampQuickSize(0)).toBe(1);
        expect(clampHardness(140)).toBe(100);
    });
    it('Shift+W cycles Magic wand → Quick selection → Object selection (Job 43) → Magic wand', () => {
        expect(nextWand('magic')).toBe('quick');
        expect(nextWand('quick')).toBe('object');
        expect(nextWand('object')).toBe('magic');
    });
});
