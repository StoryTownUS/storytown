import { describe, it, expect } from 'vitest';
import {
    FREE_IDENTITY, applyFreeTransform, boxFrame, dragMove, dragRotate, dragScale, freeCorners, freeFrame, freeHandlePoints,
    freeHitTest, freeMap, freeNumbers, freeResultTransform, insideQuad, isFreeIdentity, isFreeTransformKey, setFreeNumbers,
} from '@/lib/compose-free-transform';
import { growSel, rectSel, selBounds } from '@/lib/compose-selection';
import { createComposeDoc, transformCorners, type ComposeDoc, type ComposeTransform } from '@/lib/compose-doc';

const near = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);
const T0: ComposeTransform = { x: 0, y: 0, scale: 1, rotate: 0, flipX: false, flipY: false };

describe('Job 42 — free transform maths', () => {
    const f = boxFrame({ x0: 100, y0: 100, x1: 300, y1: 200 }); // 200×100, centre (200,150)

    it('frame of a box: centre, sides, upright', () => {
        near(f.o.x, 200); near(f.o.y, 150); near(f.w0, 200); near(f.h0, 100); near(f.a0, 0);
        expect(() => boxFrame({ x0: 5, y0: 5, x1: 5, y1: 9 })).toThrow(/size/);
    });

    it('identity maps every corner to itself; 8 handles = corners + edge middles', () => {
        const c = freeCorners(f, FREE_IDENTITY);
        c.forEach((p, i) => { near(p.x, f.quad[i].x); near(p.y, f.quad[i].y); });
        const hp = freeHandlePoints(c);
        expect(hp).toHaveLength(8);
        near(hp[1].x, 200); near(hp[1].y, 100); near(hp[3].x, 300); near(hp[3].y, 150);
        expect(isFreeIdentity(FREE_IDENTITY)).toBe(true);
    });

    it('drag the right edge: width grows, left edge stays, height unchanged', () => {
        const s = dragScale(f, FREE_IDENTITY, 3, { x: 400, y: 150 });
        near(s.sx, 1.5); near(s.sy, 1);
        const c = freeCorners(f, s);
        near(c[0].x, 100); near(c[1].x, 400); near(c[2].y, 200);
    });

    it('drag the bottom-right corner free: both sides follow the pointer, top-left stays', () => {
        const s = dragScale(f, FREE_IDENTITY, 4, { x: 500, y: 150 });
        near(s.sx, 2); near(s.sy, 0.5);
        const c = freeCorners(f, s);
        near(c[0].x, 100); near(c[0].y, 100); near(c[2].x, 500); near(c[2].y, 150);
    });

    it('Shift on a corner keeps the shape (the bigger factor wins)', () => {
        const s = dragScale(f, FREE_IDENTITY, 4, { x: 500, y: 150 }, { keep: true });
        near(s.sx, 2); near(s.sy, 2);
        const c = freeCorners(f, s);
        near(c[0].x, 100); near(c[0].y, 100); near(c[2].x, 500); near(c[2].y, 300);
    });

    it('Shift on an edge scales the other side evenly about the middle', () => {
        const s = dragScale(f, FREE_IDENTITY, 3, { x: 500, y: 150 }, { keep: true });
        near(s.sx, 2); near(s.sy, 2);
        const c = freeCorners(f, s);
        near(c[0].x, 100); near(c[0].y, 50); near(c[3].y, 250);
    });

    it('Alt scales about the centre', () => {
        const s = dragScale(f, FREE_IDENTITY, 3, { x: 400, y: 150 }, { fromCentre: true });
        near(s.sx, 2); near(s.dx, 0);
        const c = freeCorners(f, s);
        near(c[0].x, 0); near(c[1].x, 400);
    });

    it('never flips inside out: dragging past the anchor stops at 1 px', () => {
        const s = dragScale(f, FREE_IDENTITY, 3, { x: 0, y: 150 });
        near(s.sx * f.w0, 1);
    });

    it('scale on a turned box works in the box axes', () => {
        const r = dragRotate(f, FREE_IDENTITY, { x: 300, y: 150 }, { x: 200, y: 250 }); // +90°
        near(r.rot, 90);
        // after the turn the "right" handle points down: drag it 50 px further down → width 250
        const c0 = freeHandlePoints(freeCorners(f, r))[3];
        near(c0.x, 200); near(c0.y, 250);
        const s = dragScale(f, r, 3, { x: 200, y: 300 });
        near(s.sx, 1.25); near(s.sy, 1);
    });

    it('rotate snaps to 15° with Shift; move adds the drag', () => {
        const r = dragRotate(f, FREE_IDENTITY, { x: 300, y: 150 }, { x: 300, y: 170 }, true);
        expect(r.rot % 15).toBe(0);
        const m = dragMove(FREE_IDENTITY, { x: 0, y: 0 }, { x: 12, y: -7 });
        expect(m).toMatchObject({ dx: 12, dy: -7, sx: 1, sy: 1 });
    });

    it('panel numbers: W/H % and angle, typed back in', () => {
        const s = setFreeNumbers(FREE_IDENTITY, { w: 150, h: 75, angle: 270 });
        expect(freeNumbers(s)).toEqual({ w: 150, h: 75, angle: -90 });
        expect(() => setFreeNumbers(FREE_IDENTITY, { w: NaN })).toThrow(/numbers/);
    });

    it('hit test: handle → scale, inside → move, outside → rotate', () => {
        const c = freeCorners(f, FREE_IDENTITY);
        expect(freeHitTest(c, { x: 302, y: 201 }, 8)).toEqual({ kind: 'scale', handle: 4 });
        expect(freeHitTest(c, { x: 200, y: 150 }, 8)).toEqual({ kind: 'move' });
        expect(freeHitTest(c, { x: 330, y: 230 }, 8)).toEqual({ kind: 'rotate' });
        expect(insideQuad([c[3], c[2], c[1], c[0]], { x: 200, y: 150 })).toBe(true);
    });

    it('Ctrl+T / Cmd+T only (no Shift / Alt)', () => {
        const k = (o: Partial<KeyboardEvent>) => ({ key: 't', code: 'KeyT', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });
        expect(isFreeTransformKey(k({ ctrlKey: true }))).toBe(true);
        expect(isFreeTransformKey(k({ metaKey: true }))).toBe(true);
        expect(isFreeTransformKey(k({ ctrlKey: true, shiftKey: true }))).toBe(false);
        expect(isFreeTransformKey(k({}))).toBe(false);
    });
});

describe('Job 42 — applying to a layer (by id)', () => {
    const base = (): ComposeDoc => {
        const d = createComposeDoc('pic', 1000, 800, 'doc1');
        return { ...d, layers: [{ id: 'L1', name: 'Layer 1', mediaKey: 'k1', visible: true, opacity: 1, transform: { ...T0 } } as ComposeDoc['layers'][number]] };
    };

    it('uniform scale + turn on a plain layer stays x / y / scale / rotate (no warp)', () => {
        const q = transformCorners(T0, 200, 100, 1000, 800); // centred at (500,400)
        const f = freeFrame(q);
        const s = { ...FREE_IDENTITY, dx: 10, dy: 20, sx: 2, sy: 2, rot: 30 };
        const r = freeResultTransform(T0, q, f, s, 1000, 800);
        expect(r.corners).toBeUndefined();
        near(r.x!, 10); near(r.y!, 20); near(r.scale!, 2); near(r.rotate!, 30);
        const d = applyFreeTransform(base(), 'L1', T0, q, f, s);
        expect(d.layers[0].transform).toMatchObject({ scale: 2, rotate: 30 });
    });

    it('a stretch becomes an exact corner pin that matches the handle box', () => {
        const q = transformCorners(T0, 200, 100, 1000, 800);
        const f = freeFrame(q);
        const s = dragScale(f, FREE_IDENTITY, 3, { x: 700, y: 400 });
        const d = applyFreeTransform(base(), 'L1', T0, q, f, s);
        const c = d.layers[0].transform.corners!;
        const want = freeCorners(f, s);
        c.forEach((p, i) => { near(p.x, want[i].x); near(p.y, want[i].y); });
    });

    it('a floated piece: the frame is the selection box, the layer is the whole layer — M moves both alike', () => {
        const layerQ = transformCorners(T0, 1000, 800, 1000, 800);
        const f = boxFrame({ x0: 100, y0: 100, x1: 200, y1: 200 });
        const s = { ...FREE_IDENTITY, sx: 2, sy: 2 };
        const r = freeResultTransform(T0, layerQ, f, s, 1000, 800);
        // the piece's box doubles about (150,150): the layer centre (500,400) lands at (850,650)
        near(r.x!, 350); near(r.y!, 250); near(r.scale!, 2);
        const p = freeMap(f, s, { x: 100, y: 100 }); near(p.x, 50); near(p.y, 50);
    });

    it('a missing layer id is loud', () => {
        const q = transformCorners(T0, 10, 10, 1000, 800);
        expect(() => applyFreeTransform(base(), 'nope', T0, q, freeFrame(q), FREE_IDENTITY)).toThrow(/not in the picture/);
    });
});

describe('Job 42 — Select → Modify → Expand / Contract', () => {
    const W = 40, H = 30;
    it('expand grows the box by N px each way (round corners), contract shrinks it', () => {
        const m = rectSel(W, H, { x0: 10, y0: 10, x1: 20, y1: 20 });
        const g = growSel(m, 3)!;
        expect(selBounds(g)).toEqual({ x0: 7, y0: 7, x1: 23, y1: 23 });
        expect(g.a[7 * W + 7]).toBe(0); // the far corner is rounded off
        expect(g.a[7 * W + 15]).toBe(255);
        const c = growSel(m, -2)!;
        expect(selBounds(c)).toEqual({ x0: 12, y0: 12, x1: 18, y1: 18 });
    });

    it('contract past the middle = nothing selected; 0 = unchanged; NaN is loud', () => {
        const m = rectSel(W, H, { x0: 10, y0: 10, x1: 14, y1: 14 });
        expect(growSel(m, -5)).toBeNull();
        expect(growSel(m, 0)).toBe(m);
        expect(() => growSel(m, NaN)).toThrow(/number/);
    });

    it('contract does not eat in from the picture border (Photoshop default)', () => {
        const m = rectSel(W, H, { x0: 0, y0: 0, x1: W, y1: H });
        expect(selBounds(growSel(m, -4))).toEqual({ x0: 0, y0: 0, x1: W, y1: H });
    });

    it('result edges are hard (0 / 255 only)', () => {
        const m = rectSel(W, H, { x0: 5, y0: 5, x1: 25, y1: 20 });
        const g = growSel(m, 2)!;
        expect([...new Set(g.a)].sort()).toEqual([0, 255]);
    });
});
