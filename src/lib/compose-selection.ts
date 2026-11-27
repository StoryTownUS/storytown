/**
 * compose-selection.ts — Job 40: THE selection (one mask per Compose doc, at REAL picture pixels). PURE, no DOM.
 *
 * A selection is one 0–255 value per doc pixel (255 = fully selected; in-between only after Feather).
 * `null` everywhere = nothing selected. Shapes (rectangle / ellipse / lasso polygon) are made here,
 * combined with the current selection (new / add / subtract), feathered, inverted, outlined for the
 * marching ants, and mapped into any layer's OWN pixels (its transform, incl. corner pin) so the
 * pixel commands (Delete, Layer via copy / cut, brushes, Move) work on moved / turned / pinned layers.
 */
import type { ComposePoint, ComposeTransform } from './compose-doc';
import { applyHomography, solveHomography, sourceQuad } from './compose-homography';

/** Owned pixel buffer (ImageData-ready). */
export type SelBytes = Uint8ClampedArray<ArrayBuffer>;
export interface SelMask { w: number; h: number; a: SelBytes }
export type SelMode = 'new' | 'add' | 'subtract';
export interface SelBox { x0: number; y0: number; x1: number; y1: number }
export type MarqueeShape = 'rect' | 'ellipse';
export type LassoKind = 'free' | 'poly';

function check(w: number, h: number) {
    if (!(Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0)) throw new Error(`Selection: bad picture size ${w}×${h}.`);
}
function same(a: SelMask, b: SelMask) {
    if (a.w !== b.w || a.h !== b.h) throw new Error(`Selection: sizes don't match (${a.w}×${a.h} vs ${b.w}×${b.h}).`);
}

export function emptySel(w: number, h: number): SelMask { check(w, h); return { w, h, a: new Uint8ClampedArray(w * h) }; }
export function selectAllSel(w: number, h: number): SelMask { check(w, h); return { w, h, a: new Uint8ClampedArray(w * h).fill(255) }; }

/** True when not one pixel is selected. */
export function isEmptySel(m: SelMask | null | undefined): boolean {
    if (!m) return true;
    for (let i = 0; i < m.a.length; i++) if (m.a[i] > 0) return false;
    return true;
}

/** Bounding box of every selected pixel (exclusive x1/y1), null when empty. */
export function selBounds(m: SelMask | null | undefined): SelBox | null {
    if (!m) return null;
    let x0 = m.w, y0 = m.h, x1 = -1, y1 = -1;
    for (let y = 0; y < m.h; y++) {
        const row = y * m.w;
        for (let x = 0; x < m.w; x++) {
            if (m.a[row + x] === 0) continue;
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
    }
    return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

/** Marquee drag → box (doc px). `square` (Shift-drag) = equal sides, growing the way you drag. */
export function marqueeBox(start: ComposePoint, cur: ComposePoint, square = false): SelBox {
    let dx = cur.x - start.x, dy = cur.y - start.y;
    if (square) {
        const s = Math.max(Math.abs(dx), Math.abs(dy));
        dx = Math.sign(dx || 1) * s; dy = Math.sign(dy || 1) * s;
    }
    const xa = start.x, xb = start.x + dx, ya = start.y, yb = start.y + dy;
    return { x0: Math.min(xa, xb), y0: Math.min(ya, yb), x1: Math.max(xa, xb), y1: Math.max(ya, yb) };
}

/** Rectangle: every pixel whose centre is inside the box. */
export function rectSel(w: number, h: number, b: SelBox): SelMask {
    const m = emptySel(w, h);
    const x0 = Math.max(0, Math.round(b.x0)), x1 = Math.min(w, Math.round(b.x1));
    const y0 = Math.max(0, Math.round(b.y0)), y1 = Math.min(h, Math.round(b.y1));
    for (let y = y0; y < y1; y++) m.a.fill(255, y * w + x0, y * w + Math.max(x0, x1));
    return m;
}

/** Ellipse inscribed in the box: every pixel whose centre is inside. */
export function ellipseSel(w: number, h: number, b: SelBox): SelMask {
    const m = emptySel(w, h);
    const rx = (b.x1 - b.x0) / 2, ry = (b.y1 - b.y0) / 2;
    if (rx <= 0 || ry <= 0) return m;
    const cx = b.x0 + rx, cy = b.y0 + ry;
    const y0 = Math.max(0, Math.floor(b.y0)), y1 = Math.min(h, Math.ceil(b.y1));
    for (let y = y0; y < y1; y++) {
        const t = (y + 0.5 - cy) / ry;
        if (t * t > 1) continue;
        const half = rx * Math.sqrt(1 - t * t);
        const xa = Math.max(0, Math.ceil(cx - half - 0.5)), xb = Math.min(w, Math.floor(cx + half - 0.5) + 1);
        if (xb > xa) m.a.fill(255, y * w + xa, y * w + xb);
    }
    return m;
}

/** Lasso / polygonal lasso: the closed shape through `pts` (even-odd, pixel centres). Under 3 points = nothing. */
export function polygonSel(w: number, h: number, pts: ComposePoint[]): SelMask {
    const m = emptySel(w, h);
    if (pts.length < 3) return m;
    const xs: number[] = [];
    for (let y = 0; y < h; y++) {
        const cy = y + 0.5;
        xs.length = 0;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const a = pts[i], b = pts[j];
            if ((a.y > cy) !== (b.y > cy)) xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x));
        }
        if (xs.length < 2) continue;
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const xa = Math.max(0, Math.ceil(xs[k] - 0.5)), xb = Math.min(w, Math.floor(xs[k + 1] - 0.5) + 1);
            if (xb > xa) m.a.fill(255, y * w + xa, y * w + xb);
        }
    }
    return m;
}

/** Feather (Photoshop's options-bar Feather px): a soft edge ≈ `px` wide (3 box blurs ≈ a gaussian). 0 = hard. */
export function featherSel(m: SelMask, px: number): SelMask {
    if (!Number.isFinite(px)) throw new Error('Selection: Feather must be a number.');
    const r = Math.round(Math.max(0, px) / 3); // 3 passes reach ≈ 3r ≈ px each side
    if (r < 1) return m;
    const { w, h } = m;
    const src = new Float32Array(m.a);
    const tmp = new Float32Array(w * h);
    const pass = (from: Float32Array, to: Float32Array, len: number, lines: number, step: number, lineStep: number) => {
        const n = 2 * r + 1;
        for (let l = 0; l < lines; l++) {
            const base = l * lineStep;
            const at = (i: number) => from[base + Math.min(len - 1, Math.max(0, i)) * step];
            let sum = 0;
            for (let i = -r; i <= r; i++) sum += at(i);
            for (let i = 0; i < len; i++) {
                to[base + i * step] = sum / n;
                sum += at(i + r + 1) - at(i - r);
            }
        }
    };
    for (let k = 0; k < 3; k++) {
        pass(src, tmp, w, h, 1, w);   // rows
        pass(tmp, src, h, w, w, 1);   // columns
    }
    const out = new Uint8ClampedArray(w * h);
    for (let i = 0; i < out.length; i++) out[i] = Math.round(src[i]);
    return { w, h, a: out };
}

/** New / Add / Subtract. Empty result = null (nothing selected). */
export function combineSel(base: SelMask | null, shape: SelMask, mode: SelMode): SelMask | null {
    if (mode === 'new' || !base) return mode === 'subtract' ? null : (isEmptySel(shape) ? null : shape);
    same(base, shape);
    const a = new Uint8ClampedArray(base.a.length);
    for (let i = 0; i < a.length; i++) {
        a[i] = mode === 'add' ? Math.max(base.a[i], shape.a[i]) : Math.round((base.a[i] * (255 - shape.a[i])) / 255);
    }
    const out = { w: base.w, h: base.h, a };
    return isEmptySel(out) ? null : out;
}

/** Squared Euclidean distance (px²) of every pixel to the nearest `src` pixel (Felzenszwalb, exact, O(n)). */
function distSq(src: (i: number) => boolean, w: number, h: number): Float64Array {
    const INF = 1e20;
    const d = new Float64Array(w * h);
    for (let i = 0; i < d.length; i++) d[i] = src(i) ? 0 : INF;
    const n = Math.max(w, h);
    const f = new Float64Array(n), out = new Float64Array(n), z = new Float64Array(n + 1);
    const v = new Int32Array(n);
    const line = (len: number) => {
        let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
        for (let q = 1; q < len; q++) {
            let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
            while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
            k++; v[k] = q; z[k] = s; z[k + 1] = INF;
        }
        k = 0;
        for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; out[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
    };
    for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = d[y * w + x]; line(h); for (let y = 0; y < h; y++) d[y * w + x] = out[y]; }
    for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = d[y * w + x]; line(w); for (let x = 0; x < w; x++) d[y * w + x] = out[x]; }
    return d;
}

/** Biggest Expand / Contract step (px) — Photoshop's own limit is 500. */
export const GROW_MAX_PX = 500;

/**
 * Select → Modify → Expand (px > 0) / Contract (px < 0) by a round distance. Pixels ≥ half selected count
 * as inside; the result has HARD edges (Feather after if you want it soft). Contract does not eat in from
 * the picture's border (Photoshop's default). Empty result = null.
 */
export function growSel(m: SelMask, px: number): SelMask | null {
    if (!Number.isFinite(px)) throw new Error('Selection: Expand / Contract needs a number of pixels.');
    const r = Math.round(Math.max(-GROW_MAX_PX, Math.min(GROW_MAX_PX, px)));
    if (r === 0) return isEmptySel(m) ? null : m;
    const { w, h } = m;
    const inside = (i: number) => m.a[i] >= 128;
    const r2 = r * r;
    const a = new Uint8ClampedArray(w * h);
    if (r > 0) {
        const d = distSq(inside, w, h);
        for (let i = 0; i < a.length; i++) a[i] = d[i] <= r2 ? 255 : 0;
    } else {
        const d = distSq(i => !inside(i), w, h);
        for (let i = 0; i < a.length; i++) a[i] = d[i] > r2 ? 255 : 0;
    }
    const out = { w, h, a };
    return isEmptySel(out) ? null : out;
}

/** Select inverse (Ctrl+Shift+I). Inverse of everything = nothing (null). */
export function invertSel(m: SelMask): SelMask | null {
    const a = new Uint8ClampedArray(m.a.length);
    for (let i = 0; i < a.length; i++) a[i] = 255 - m.a[i];
    const out = { w: m.w, h: m.h, a };
    return isEmptySel(out) ? null : out;
}

/** The selection moved by whole pixels (Move with a selection carries it along). */
export function shiftSel(m: SelMask, dx: number, dy: number): SelMask | null {
    const ix = Math.round(dx), iy = Math.round(dy);
    const a = new Uint8ClampedArray(m.a.length);
    for (let y = 0; y < m.h; y++) {
        const sy = y - iy;
        if (sy < 0 || sy >= m.h) continue;
        for (let x = 0; x < m.w; x++) {
            const sx = x - ix;
            if (sx >= 0 && sx < m.w) a[y * m.w + x] = m.a[sy * m.w + sx];
        }
    }
    const out = { w: m.w, h: m.h, a };
    return isEmptySel(out) ? null : out;
}

/** Shift = add, Alt = subtract (held when the drag starts); otherwise the Properties mode. */
export function selModeFor(keys: { shiftKey: boolean; altKey: boolean }, panel: SelMode): SelMode {
    if (keys.altKey && !keys.shiftKey) return 'subtract';
    if (keys.shiftKey && !keys.altKey) return 'add';
    return panel;
}

/** Marching ants: the outline (selected ≥ 50%) as one SVG path in doc px — whole-pixel edges, runs merged. */
export function antsPath(m: SelMask | null | undefined): string {
    if (!m) return '';
    const { w, h, a } = m;
    const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && a[y * w + x] >= 128;
    const parts: string[] = [];
    for (let y = 0; y <= h; y++) {
        let run = -1;
        for (let x = 0; x <= w; x++) {
            const edge = x < w && on(x, y - 1) !== on(x, y);
            if (edge && run < 0) run = x;
            if (!edge && run >= 0) { parts.push(`M${run} ${y}H${x}`); run = -1; }
        }
    }
    for (let x = 0; x <= w; x++) {
        let run = -1;
        for (let y = 0; y <= h; y++) {
            const edge = y < h && on(x - 1, y) !== on(x, y);
            if (edge && run < 0) run = y;
            if (!edge && run >= 0) { parts.push(`M${x} ${run}V${y}`); run = -1; }
        }
    }
    return parts.join('');
}

/** Layer's own pixel → document pixel (the forward of compose-doc `docToLayerPoint`). */
export function layerToDocPoint(t: ComposeTransform, w: number, h: number, docW: number, docH: number, p: ComposePoint): ComposePoint {
    if (t.corners) return applyHomography(solveHomography(sourceQuad(w, h, t.flipX, t.flipY), t.corners), p);
    const lx = (p.x - w / 2) * t.scale * (t.flipX ? -1 : 1), ly = (p.y - h / 2) * t.scale * (t.flipY ? -1 : 1);
    const r = (t.rotate * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
    return { x: docW / 2 + t.x + lx * cos - ly * sin, y: docH / 2 + t.y + lx * sin + ly * cos };
}

/**
 * The selection seen from a layer's OWN pixels (lw×lh, 0–255): each layer pixel centre → doc → the selection.
 * `t` null = the base picture (doc-size, no transform).
 */
export function selInLayer(sel: SelMask, t: ComposeTransform | null, lw: number, lh: number): SelBytes {
    check(lw, lh);
    if (!t) {
        if (lw === sel.w && lh === sel.h) return new Uint8ClampedArray(sel.a);
        throw new Error(`Selection: the picture is ${lw}×${lh} but the selection is ${sel.w}×${sel.h}.`);
    }
    const out = new Uint8ClampedArray(lw * lh);
    const H = t.corners ? solveHomography(sourceQuad(lw, lh, t.flipX, t.flipY), t.corners) : null;
    for (let y = 0; y < lh; y++) {
        for (let x = 0; x < lw; x++) {
            const p = { x: x + 0.5, y: y + 0.5 };
            const d = H ? applyHomography(H, p) : layerToDocPoint(t, lw, lh, sel.w, sel.h, p);
            const dx = Math.floor(d.x), dy = Math.floor(d.y);
            if (dx >= 0 && dy >= 0 && dx < sel.w && dy < sel.h) out[y * lw + x] = sel.a[dy * sel.w + dx];
        }
    }
    return out;
}

/** RGBA × selection: `keep` = only the selected part stays (Layer via copy), else the selected part goes (Delete / cut). */
export function maskBySel(rgba: Uint8ClampedArray, s: Uint8ClampedArray, keep: boolean): SelBytes {
    if (rgba.length !== s.length * 4) throw new Error('Selection: pixels and selection are different sizes.');
    const out = new Uint8ClampedArray(rgba);
    for (let p = 0; p < s.length; p++) {
        const f = keep ? s[p] : 255 - s[p];
        if (f !== 255) out[p * 4 + 3] = Math.round((rgba[p * 4 + 3] * f) / 255);
    }
    return out;
}

/** Picture × mask alpha → one RGBA (what the layer actually shows). */
export function bakeMask(pic: Uint8ClampedArray, mask: Uint8ClampedArray | null): SelBytes {
    if (!mask) return new Uint8ClampedArray(pic);
    if (pic.length !== mask.length) throw new Error('Selection: the layer picture and its mask are different sizes.');
    const out = new Uint8ClampedArray(pic);
    for (let i = 3; i < out.length; i += 4) out[i] = Math.round((pic[i] * mask[i]) / 255);
    return out;
}

/**
 * Move with a selection: the selected pixels lift off (leaving see-through behind) and land (dx, dy) whole
 * layer pixels away, drawn over what's left. `rgba` = what the layer shows (picture × mask), `s` = selection in layer px.
 */
export function moveSelectedPixels(rgba: Uint8ClampedArray, w: number, h: number, s: Uint8ClampedArray, dx: number, dy: number): SelBytes {
    if (rgba.length !== w * h * 4 || s.length !== w * h) throw new Error(`Move: buffers don't match the ${w}×${h} layer.`);
    const ix = Math.round(dx), iy = Math.round(dy);
    const out = maskBySel(rgba, s, false);
    for (let y = 0; y < h; y++) {
        const sy = y - iy;
        if (sy < 0 || sy >= h) continue;
        for (let x = 0; x < w; x++) {
            const sx = x - ix;
            if (sx < 0 || sx >= w) continue;
            const sp = sy * w + sx, si = sp * 4, di = (y * w + x) * 4;
            const fa = (rgba[si + 3] * s[sp]) / 255 / 255; // floating alpha 0–1
            if (fa <= 0) continue;
            const ba = out[di + 3] / 255;
            const oa = fa + ba * (1 - fa);
            for (let c = 0; c < 3; c++) out[di + c] = Math.round((rgba[si + c] * fa + out[di + c] * ba * (1 - fa)) / oa);
            out[di + 3] = Math.round(oa * 255);
        }
    }
    return out;
}

export type SelectionKey = 'all' | 'deselect' | 'invert' | 'erase' | 'viaCopy' | 'viaCut';
/** Photoshop selection keys: Ctrl+A · Ctrl+D · Ctrl+Shift+I · Delete/Backspace · Ctrl+J · Ctrl+Shift+J. */
export function selectionShortcut(e: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): SelectionKey | null {
    const code = e.code ?? '';
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (!mod && !e.altKey && !e.shiftKey && (e.key === 'Delete' || e.key === 'Backspace')) return 'erase';
    // Shift+F7 = Select inverse (Photoshop's second key — Chrome keeps Ctrl+Shift+I for its DevTools).
    if (!mod && !e.altKey && e.shiftKey && e.key === 'F7') return 'invert';
    if (!mod || e.altKey) return null;
    if ((code === 'KeyA' || k === 'a') && !e.shiftKey) return 'all';
    if ((code === 'KeyD' || k === 'd') && !e.shiftKey) return 'deselect';
    if ((code === 'KeyI' || k === 'i') && e.shiftKey) return 'invert';
    if (code === 'KeyJ' || k === 'j') return e.shiftKey ? 'viaCut' : 'viaCopy';
    return null;
}

/** M / L cycle (Shift+M, Shift+L): the next shape of the same tool. */
export const nextMarquee = (s: MarqueeShape): MarqueeShape => (s === 'rect' ? 'ellipse' : 'rect');
export const nextLasso = (k: LassoKind): LassoKind => (k === 'free' ? 'poly' : 'free');

/** Polygonal lasso closes when you click within `tol` doc px of the first point. */
export function closesPolygon(pts: ComposePoint[], p: ComposePoint, tol: number): boolean {
    return pts.length >= 3 && Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= tol;
}
