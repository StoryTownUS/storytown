/**
 * compose-free-transform.ts — Job 42: Photoshop Free Transform (Ctrl+T) maths. PURE, no React, no canvas.
 *
 * A session has a FRAME (the box the 8 handles sit on, doc px, TL TR BR BL — the layer's own box, or the
 * selection's bounds for a floated piece) and a live STATE relative to it: move (dx, dy), width / height
 * factors (sx, sy) in the box's own axes, a turn (rot °). Together they are one affine map M (doc → doc):
 *   M(p) = o + d + R(a0 + rot) · S(sx, sy) · R(−a0) · (p − o)
 * Apply = M on the LAYER's 4 corners. One factor + an unpinned layer → plain x / y / scale / rotate;
 * otherwise an exact corner pin (affine → parallelogram, exact through the homography). Flips stay.
 */
import { normDeg, quadCentre, setCornerPin, setTransform, type ComposeDoc, type ComposePoint, type ComposeTransform, type Corners } from './compose-doc';

type Pt = ComposePoint;

/** The handle box at the start. `a0` = radians of its top edge; w0 / h0 = its side lengths (doc px). */
export interface FreeFrame { quad: Corners; o: Pt; a0: number; w0: number; h0: number }
/** Live state, relative to the frame. sx / sy = 1 → start size; rot in degrees, clockwise. */
export interface FreeState { dx: number; dy: number; sx: number; sy: number; rot: number }
export const FREE_IDENTITY: FreeState = { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0 };

/** 8 handles, clockwise from top-left: TL · T · TR · R · BR · B · BL · L. Unit position in the box (−1 … 1). */
export const FREE_HANDLES: ReadonlyArray<{ u: Pt; corner: boolean }> = [
    { u: { x: -1, y: -1 }, corner: true },
    { u: { x: 0, y: -1 }, corner: false },
    { u: { x: 1, y: -1 }, corner: true },
    { u: { x: 1, y: 0 }, corner: false },
    { u: { x: 1, y: 1 }, corner: true },
    { u: { x: 0, y: 1 }, corner: false },
    { u: { x: -1, y: 1 }, corner: true },
    { u: { x: -1, y: 0 }, corner: false },
];

/** Smallest side a drag may shrink the box to (doc px) — never zero / flipped inside out. */
export const FREE_MIN_PX = 1;

const rotP = (p: Pt, a: number): Pt => {
    const c = Math.cos(a), s = Math.sin(a);
    return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const rad = (deg: number) => (deg * Math.PI) / 180;

/** The frame of a quad (a layer's box). Loud on a bad / flat box. */
export function freeFrame(quad: Corners): FreeFrame {
    for (const p of quad) if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new Error('Transform: the layer box has a bad corner.');
    const w0 = (dist(quad[0], quad[1]) + dist(quad[3], quad[2])) / 2;
    const h0 = (dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2;
    if (!(w0 > 0 && h0 > 0)) throw new Error('Transform: there is nothing with a size to transform.');
    return {
        quad: quad.map(p => ({ x: p.x, y: p.y })) as Corners,
        o: quadCentre(quad),
        a0: Math.atan2(quad[1].y - quad[0].y, quad[1].x - quad[0].x),
        w0, h0,
    };
}

/** The frame of an upright box (selection bounds, x1 / y1 exclusive). */
export const boxFrame = (b: { x0: number; y0: number; x1: number; y1: number }): FreeFrame =>
    freeFrame([{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }]);

/** M(p): where doc point `p` lands under `s`. */
export function freeMap(f: FreeFrame, s: FreeState, p: Pt): Pt {
    const l = rotP({ x: p.x - f.o.x, y: p.y - f.o.y }, -f.a0);
    const q = rotP({ x: l.x * s.sx, y: l.y * s.sy }, f.a0 + rad(s.rot));
    return { x: f.o.x + s.dx + q.x, y: f.o.y + s.dy + q.y };
}

/** The box centre (doc px) under `s`. */
export const freeCentre = (f: FreeFrame, s: FreeState): Pt => ({ x: f.o.x + s.dx, y: f.o.y + s.dy });

/** Where the handle box's 4 corners land under `s`. */
export const freeCorners = (f: FreeFrame, s: FreeState): Corners => f.quad.map(p => freeMap(f, s, p)) as Corners;

/** The 8 handle points (doc px) of a quad: corners + edge middles, in FREE_HANDLES order. */
export function freeHandlePoints(c: Corners): Pt[] {
    const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    return [c[0], mid(c[0], c[1]), c[1], mid(c[1], c[2]), c[2], mid(c[2], c[3]), c[3], mid(c[3], c[0])];
}

/**
 * Drag handle `hi` to doc point `p` (from state `s0` at drag start). The opposite handle stays put
 * (`fromCentre` = Alt: the centre stays). `keep` = Shift: keep the shape (both sides by one factor;
 * an edge handle then grows the other side evenly about the middle).
 */
export function dragScale(f: FreeFrame, s0: FreeState, hi: number, p: Pt, opts: { keep?: boolean; fromCentre?: boolean } = {}): FreeState {
    const h = FREE_HANDLES[hi];
    if (!h) throw new Error(`Transform: no handle ${hi}.`);
    const u = h.u;
    const th = f.a0 + rad(s0.rot);
    const c0 = freeCentre(f, s0);
    const v = rotP({ x: p.x - c0.x, y: p.y - c0.y }, -th); // pointer in the box's own axes
    const W0 = (f.w0 * s0.sx) / 2, H0 = (f.h0 * s0.sy) / 2; // half sides now
    const min = FREE_MIN_PX / 2;
    const ctr = !!opts.fromCentre;
    // Anchor (box axes, from the current centre): the opposite side, or the centre with Alt.
    const ax = ctr ? 0 : -u.x * W0, ay = ctr ? 0 : -u.y * H0;
    const half = (vv: number, a: number, uu: number) => (ctr ? vv * uu : ((vv - a) * uu) / 2);
    let W = u.x ? Math.max(min, half(v.x, ax, u.x)) : W0;
    let H = u.y ? Math.max(min, half(v.y, ay, u.y)) : H0;
    if (opts.keep) {
        const k = u.x && u.y ? Math.max(W / W0, H / H0) : u.x ? W / W0 : H / H0;
        W = Math.max(min, W0 * k); H = Math.max(min, H0 * k);
    }
    // New centre in box axes: an anchored side keeps its anchor; an axis the handle doesn't drag stays centred.
    const cx = u.x && !ctr ? ax + u.x * W : 0;
    const cy = u.y && !ctr ? ay + u.y * H : 0;
    const dc = rotP({ x: cx, y: cy }, th);
    return { ...s0, dx: s0.dx + dc.x, dy: s0.dy + dc.y, sx: (W * 2) / f.w0, sy: (H * 2) / f.h0 };
}

/** Drag outside the box = turn about its centre. `snap` (Shift) = 15° steps. */
export function dragRotate(f: FreeFrame, s0: FreeState, start: Pt, p: Pt, snap = false): FreeState {
    const c = freeCentre(f, s0);
    const d = ((Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(start.y - c.y, start.x - c.x)) * 180) / Math.PI;
    let rot = normDeg(s0.rot + d);
    if (snap) rot = normDeg(Math.round(rot / 15) * 15);
    return { ...s0, rot };
}

/** Drag inside = move. */
export const dragMove = (s0: FreeState, start: Pt, p: Pt): FreeState => ({ ...s0, dx: s0.dx + p.x - start.x, dy: s0.dy + p.y - start.y });

/** Properties numbers: W % / H % (about the centre), angle °. Loud on a non-number. */
export function setFreeNumbers(s: FreeState, patch: { w?: number; h?: number; angle?: number }): FreeState {
    for (const v of Object.values(patch)) if (v !== undefined && !Number.isFinite(v)) throw new Error('Transform: W, H and angle must be numbers.');
    return {
        ...s,
        ...(patch.w !== undefined ? { sx: Math.max(0.001, patch.w / 100) } : {}),
        ...(patch.h !== undefined ? { sy: Math.max(0.001, patch.h / 100) } : {}),
        ...(patch.angle !== undefined ? { rot: normDeg(patch.angle) } : {}),
    };
}

/** Panel numbers as Photoshop shows them: W %, H % (one decimal), angle ° (one decimal, −180 … 180). */
export function freeNumbers(s: FreeState): { w: number; h: number; angle: number } {
    const a = normDeg(s.rot);
    return { w: Math.round(s.sx * 1000) / 10, h: Math.round(s.sy * 1000) / 10, angle: Math.round((a > 180 ? a - 360 : a) * 10) / 10 };
}

export const isFreeIdentity = (s: FreeState) =>
    Math.abs(s.dx) < 1e-6 && Math.abs(s.dy) < 1e-6 && Math.abs(s.sx - 1) < 1e-6 && Math.abs(s.sy - 1) < 1e-6 && Math.abs(normDeg(s.rot)) < 1e-6;

/**
 * The layer transform after the session. `t0` = the layer's transform at the start, `layerQuad` = its 4
 * display corners then. Unpinned + one factor → x / y / scale / rotate (flips kept). Else → corner pin.
 */
export function freeResultTransform(t0: ComposeTransform, layerQuad: Corners, f: FreeFrame, s: FreeState, docW: number, docH: number): Partial<ComposeTransform> {
    if (!t0.corners && Math.abs(s.sx - s.sy) < 1e-4) {
        const c = freeMap(f, s, quadCentre(layerQuad));
        return { x: c.x - docW / 2, y: c.y - docH / 2, scale: t0.scale * s.sx, rotate: normDeg(t0.rotate + s.rot) };
    }
    return { corners: layerQuad.map(p => freeMap(f, s, p)) as Corners };
}

/** Applies the session to layer `id` (by id). A crossed / flat pin throws loudly (setCornerPin). */
export function applyFreeTransform(doc: ComposeDoc, id: string, t0: ComposeTransform, layerQuad: Corners, f: FreeFrame, s: FreeState): ComposeDoc {
    if (!doc.layers.some(l => l.id === id)) throw new Error(`Transform: layer "${id}" is not in the picture any more.`);
    const r = freeResultTransform(t0, layerQuad, f, s, doc.width, doc.height);
    if (r.corners) return setCornerPin(doc, id, r.corners);
    return setTransform(doc, id, r);
}

/**
 * Ctrl+T / Cmd+T (no Shift / Alt). NB: a normal Chrome / Firefox window keeps Ctrl+T for "new tab" and never
 * hands it to the page — the Free transform word in Properties and V-handle drags are the sure ways in.
 */
export function isFreeTransformKey(e: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
    return (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.code === 'KeyT' || e.key.toLowerCase() === 't');
}

/** What a pointer-down on the free-transform overlay does: a handle (index) wins, then inside = move, outside = rotate. */
export function freeHitTest(c: Corners, p: Pt, handleR: number): { kind: 'scale'; handle: number } | { kind: 'move' } | { kind: 'rotate' } {
    const hp = freeHandlePoints(c);
    let best = -1, bd = Infinity;
    hp.forEach((q, i) => { const d = dist(q, p); if (d <= handleR && d < bd) { bd = d; best = i; } });
    if (best >= 0) return { kind: 'scale', handle: best };
    return insideQuad(c, p) ? { kind: 'move' } : { kind: 'rotate' };
}

/** Point in a convex quad (either winding). */
export function insideQuad(c: Corners, p: Pt): boolean {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
        const a = c[i], b = c[(i + 1) % 4];
        const cr = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
        if (Math.abs(cr) < 1e-9) continue;
        const sg = Math.sign(cr);
        if (sign === 0) sign = sg; else if (sg !== sign) return false;
    }
    return true;
}
