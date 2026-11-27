import { describe, expect, it } from 'vitest';
import {
    antsPath, bakeMask, closesPolygon, combineSel, ellipseSel, emptySel, featherSel, invertSel, isEmptySel, layerToDocPoint,
    marqueeBox, maskBySel, moveSelectedPixels, nextLasso, nextMarquee, polygonSel, rectSel, selBounds, selectAllSel,
    selectionShortcut, selInLayer, selModeFor, shiftSel,
} from '@/lib/compose-selection';
import { applyStrokeRect } from '@/lib/compose-stroke';
import { docToLayerPoint, IDENTITY_TRANSFORM, type ComposeTransform } from '@/lib/compose-doc';

const count = (a: Uint8ClampedArray) => a.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);

describe('compose-selection shapes', () => {
    it('rectangle selects whole pixels inside the box, clipped to the picture', () => {
        const m = rectSel(10, 8, { x0: 2, y0: 1, x1: 5, y1: 4 });
        expect(count(m.a)).toBe(9);
        expect(selBounds(m)).toEqual({ x0: 2, y0: 1, x1: 5, y1: 4 });
        expect(count(rectSel(4, 4, { x0: -5, y0: -5, x1: 50, y1: 2 }).a)).toBe(8);
    });
    it('Shift-drag marquee = square, grows the way you drag', () => {
        expect(marqueeBox({ x: 10, y: 10 }, { x: 14, y: 2 }, true)).toEqual({ x0: 10, y0: 2, x1: 18, y1: 10 });
        expect(marqueeBox({ x: 10, y: 10 }, { x: 4, y: 12 })).toEqual({ x0: 4, y0: 10, x1: 10, y1: 12 });
    });
    it('ellipse sits inside its box and is round', () => {
        const m = ellipseSel(20, 20, { x0: 0, y0: 0, x1: 20, y1: 20 });
        const n = count(m.a);
        expect(n).toBeGreaterThan(Math.PI * 100 * 0.9);
        expect(n).toBeLessThan(Math.PI * 100 * 1.1);
        expect(m.a[0]).toBe(0);
        expect(m.a[10 * 20 + 10]).toBe(255);
    });
    it('lasso polygon fills its inside; under 3 points selects nothing', () => {
        const tri = polygonSel(10, 10, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }]);
        expect(count(tri.a)).toBeGreaterThan(40);
        expect(count(tri.a)).toBeLessThan(60);
        expect(tri.a[9 * 10 + 9]).toBe(0);
        expect(isEmptySel(polygonSel(10, 10, [{ x: 0, y: 0 }, { x: 5, y: 5 }]))).toBe(true);
        expect(closesPolygon([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }], { x: 1, y: 1 }, 3)).toBe(true);
        expect(closesPolygon([{ x: 0, y: 0 }, { x: 5, y: 0 }], { x: 0, y: 0 }, 3)).toBe(false);
    });
});

describe('compose-selection modes', () => {
    const A = () => rectSel(10, 10, { x0: 0, y0: 0, x1: 5, y1: 10 });
    const B = () => rectSel(10, 10, { x0: 3, y0: 0, x1: 8, y1: 10 });
    it('new replaces, add unions, subtract cuts; empty = null', () => {
        expect(count(combineSel(A(), B(), 'new')!.a)).toBe(50);
        expect(count(combineSel(A(), B(), 'add')!.a)).toBe(80);
        expect(count(combineSel(A(), B(), 'subtract')!.a)).toBe(30);
        expect(combineSel(A(), A(), 'subtract')).toBeNull();
        expect(combineSel(null, A(), 'subtract')).toBeNull();
        expect(combineSel(null, emptySel(10, 10), 'new')).toBeNull();
    });
    it('Shift = add, Alt = subtract, else the panel mode', () => {
        expect(selModeFor({ shiftKey: true, altKey: false }, 'new')).toBe('add');
        expect(selModeFor({ shiftKey: false, altKey: true }, 'add')).toBe('subtract');
        expect(selModeFor({ shiftKey: false, altKey: false }, 'subtract')).toBe('subtract');
    });
    it('invert / select all / shift', () => {
        expect(count(invertSel(A())!.a)).toBe(50);
        expect(invertSel(selectAllSel(4, 4))).toBeNull();
        expect(selBounds(shiftSel(A(), 2, 1))).toEqual({ x0: 2, y0: 1, x1: 7, y1: 10 });
        expect(shiftSel(A(), 20, 0)).toBeNull();
    });
    it('feather makes a soft edge that keeps the middle and size', () => {
        const m = rectSel(40, 40, { x0: 10, y0: 10, x1: 30, y1: 30 });
        const f = featherSel(m, 8);
        expect(f.a[20 * 40 + 20]).toBe(255);
        const edge = f.a[20 * 40 + 10];
        expect(edge).toBeGreaterThan(60);
        expect(edge).toBeLessThan(200);
        expect(f.a[20 * 40 + 5]).toBeGreaterThan(0);
        expect(featherSel(m, 0)).toBe(m);
        expect(() => featherSel(m, NaN)).toThrow();
    });
});

describe('compose-selection marching ants', () => {
    it('one rectangle = 4 merged edges', () => {
        const p = antsPath(rectSel(10, 10, { x0: 2, y0: 3, x1: 6, y1: 7 }));
        expect(p).toBe('M2 3H6M2 7H6M2 3V7M6 3V7');
        expect(antsPath(null)).toBe('');
    });
});

describe('compose-selection on layer pixels', () => {
    it('layerToDocPoint is the exact inverse of docToLayerPoint (scaled, turned, flipped, pinned)', () => {
        const ts: ComposeTransform[] = [
            { ...IDENTITY_TRANSFORM, x: 12, y: -7, scale: 0.6, rotate: 33, flipX: true, flipY: false },
            { ...IDENTITY_TRANSFORM, corners: [{ x: 10, y: 5 }, { x: 90, y: 12 }, { x: 80, y: 70 }, { x: 4, y: 60 }], flipY: true },
        ];
        for (const t of ts) {
            const p = { x: 13.5, y: 21.25 };
            const d = layerToDocPoint(t, 40, 30, 100, 80, p);
            const back = docToLayerPoint(t, 40, 30, 100, 80, d);
            expect(back.x).toBeCloseTo(p.x, 6);
            expect(back.y).toBeCloseTo(p.y, 6);
        }
    });
    it('base = the selection itself; a moved layer sees the selection shifted', () => {
        const sel = rectSel(20, 20, { x0: 0, y0: 0, x1: 10, y1: 20 });
        expect(selInLayer(sel, null, 20, 20)).toEqual(sel.a);
        expect(() => selInLayer(sel, null, 10, 10)).toThrow();
        // a 10×10 layer centred 5 px right of the doc centre covers doc x 10..20 → right half: not selected
        const s = selInLayer(sel, { ...IDENTITY_TRANSFORM, x: 5 }, 10, 10);
        expect(count(s)).toBe(0);
        const s2 = selInLayer(sel, { ...IDENTITY_TRANSFORM, x: -5 }, 10, 10);
        expect(count(s2)).toBe(100);
    });
    it('Delete / via copy / via cut alpha maths', () => {
        const rgba = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 200]);
        const s = new Uint8ClampedArray([255, 0]);
        expect(Array.from(maskBySel(rgba, s, false))).toEqual([1, 2, 3, 0, 4, 5, 6, 200]);
        expect(Array.from(maskBySel(rgba, s, true))).toEqual([1, 2, 3, 255, 4, 5, 6, 0]);
        expect(Array.from(bakeMask(rgba, new Uint8ClampedArray([0, 0, 0, 128, 0, 0, 0, 255])))).toEqual([1, 2, 3, 128, 4, 5, 6, 200]);
    });
    it('Move lifts only the selected pixels and lands them', () => {
        // 3×1: [red, green, blue], select green, move it +1 → [red, clear, green]
        const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]);
        const out = moveSelectedPixels(rgba, 3, 1, new Uint8ClampedArray([0, 255, 0]), 1, 0);
        expect(Array.from(out)).toEqual([255, 0, 0, 255, 0, 255, 0, 0, 0, 255, 0, 255]);
    });
    it('brushes only work inside the selection', () => {
        const w = 2, h = 1;
        const start = new Uint8ClampedArray([9, 9, 9, 255, 9, 9, 9, 255]);
        const out = new Uint8ClampedArray(start);
        applyStrokeRect('eraser', { x0: 0, y0: 0, x1: 2, y1: 1 }, w, h, new Float32Array([1, 1]), 1, start, out, { sel: new Uint8ClampedArray([255, 0]) });
        expect(out[3]).toBe(0);
        expect(out[7]).toBe(255);
        expect(() => applyStrokeRect('eraser', { x0: 0, y0: 0, x1: 2, y1: 1 }, w, h, new Float32Array([1, 1]), 1, start, out, { sel: new Uint8ClampedArray(5) })).toThrow();
    });
});

describe('compose-selection keys', () => {
    const k = (key: string, m: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean; code: string }> = {}) =>
        selectionShortcut({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...m });
    it('Photoshop selection keys', () => {
        expect(k('a', { ctrlKey: true })).toBe('all');
        expect(k('d', { ctrlKey: true })).toBe('deselect');
        expect(k('I', { ctrlKey: true, shiftKey: true })).toBe('invert');
        expect(k('i', { ctrlKey: true })).toBeNull();
        expect(k('Delete')).toBe('erase');
        expect(k('Backspace')).toBe('erase');
        expect(k('j', { ctrlKey: true })).toBe('viaCopy');
        expect(k('J', { ctrlKey: true, shiftKey: true })).toBe('viaCut');
        expect(k('a')).toBeNull();
        expect(k('F7', { shiftKey: true })).toBe('invert');
        expect(nextMarquee('rect')).toBe('ellipse');
        expect(nextLasso('poly')).toBe('free');
    });
});
