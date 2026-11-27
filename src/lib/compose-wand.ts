/**
 * compose-wand.ts — Job 41: SMART selection, local pixel maths only (no AI, nothing sent).
 *
 * Both tools read ONE doc-size RGBA sample (the composite with "Sample all layers", else the active layer
 * drawn alone at doc size) and return a 0–255 mask in DOC px — the same `SelMask` the Marquee / Lasso make,
 * so Job 40's New / Add / Subtract + Feather apply unchanged.
 *
 *  - Magic wand: click → every pixel whose colour is within Tolerance (0–255, per channel incl. alpha, like
 *    Photoshop) of the clicked pixel; Contiguous = only the connected patch (4-neighbour flood).
 *  - Quick selection: each brush dab selects its own footprint (soft edge from Hardness) and grows from it to
 *    the nearby pixels of the same colour, stopping at edges (a sharp step between neighbours).
 */
import type { SelBytes, SelMask } from './compose-selection';

/** Job 43 adds 'object' (Object selection, in-browser AI — src/lib/object-select.ts) to the W group, as in Photoshop. */
export type WandKind = 'magic' | 'quick' | 'object';
/** Shift+W cycles Magic wand → Quick selection → Object selection → Magic wand. */
export const nextWand = (k: WandKind): WandKind => (k === 'magic' ? 'quick' : k === 'quick' ? 'object' : 'magic');

export const WAND_TOLERANCE_DEFAULT = 32;
export const QUICK_SIZE_DEFAULT = 30;
export const QUICK_HARDNESS_DEFAULT = 100;

export const clampTolerance = (v: number) => Math.max(0, Math.min(255, Math.round(Number.isFinite(v) ? v : WAND_TOLERANCE_DEFAULT)));
export const clampQuickSize = (v: number) => Math.max(1, Math.min(1000, Math.round(Number.isFinite(v) ? v : QUICK_SIZE_DEFAULT)));
export const clampHardness = (v: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(v) ? v : QUICK_HARDNESS_DEFAULT)));

function checkSample(rgba: Uint8ClampedArray, w: number, h: number) {
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) throw new Error(`Smart selection: bad picture size ${w}×${h}.`);
    if (rgba.length !== w * h * 4) throw new Error(`Smart selection: the sample has ${rgba.length} bytes, expected ${w * h * 4} for ${w}×${h}.`);
}

/** Photoshop's wand distance: the biggest per-channel difference (R, G, B, A). Two see-through pixels match. */
export function colourDistance(rgba: Uint8ClampedArray, i: number, ref: ArrayLike<number>): number {
    const a = rgba[i + 3];
    if (a === 0 && ref[3] === 0) return 0;
    return Math.max(Math.abs(rgba[i] - ref[0]), Math.abs(rgba[i + 1] - ref[1]), Math.abs(rgba[i + 2] - ref[2]), Math.abs(a - ref[3]));
}

/** Magic wand at doc pixel `seed`. Outside the picture = nothing selected (null). */
export function magicWandSel(
    rgba: Uint8ClampedArray, w: number, h: number, seed: { x: number; y: number },
    o: { tolerance: number; contiguous: boolean },
): SelMask | null {
    checkSample(rgba, w, h);
    const sx = Math.floor(seed.x), sy = Math.floor(seed.y);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return null;
    const tol = clampTolerance(o.tolerance);
    const si = (sy * w + sx) * 4;
    const ref = [rgba[si], rgba[si + 1], rgba[si + 2], rgba[si + 3]];
    const a = new Uint8ClampedArray(w * h);
    if (!o.contiguous) {
        for (let p = 0; p < w * h; p++) if (colourDistance(rgba, p * 4, ref) <= tol) a[p] = 255;
        return { w, h, a };
    }
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    let top = 0;
    stack[top++] = sy * w + sx;
    seen[sy * w + sx] = 1;
    while (top > 0) {
        const p = stack[--top];
        if (colourDistance(rgba, p * 4, ref) > tol) continue;
        a[p] = 255;
        const x = p % w, y = (p - x) / w;
        if (x > 0 && !seen[p - 1]) { seen[p - 1] = 1; stack[top++] = p - 1; }
        if (x < w - 1 && !seen[p + 1]) { seen[p + 1] = 1; stack[top++] = p + 1; }
        if (y > 0 && !seen[p - w]) { seen[p - w] = 1; stack[top++] = p - w; }
        if (y < h - 1 && !seen[p + w]) { seen[p + w] = 1; stack[top++] = p + w; }
    }
    return { w, h, a };
}

/** Per-channel step between two neighbours (an edge when big). */
function step(rgba: Uint8ClampedArray, i: number, j: number): number {
    return Math.max(Math.abs(rgba[i] - rgba[j]), Math.abs(rgba[i + 1] - rgba[j + 1]), Math.abs(rgba[i + 2] - rgba[j + 2]), Math.abs(rgba[i + 3] - rgba[j + 3]));
}

/**
 * Quick selection — ONE brush dab at doc pixel `c`, written (max) INTO `into` (w×h, 0–255). Returns `into`.
 *  - The dab's footprint (diameter `size`) is selected; Hardness 100 = hard edge, lower = fades out from the centre.
 *  - Colour of the dab's centre half (mean ± spread) = what you are painting over; the selection grows from the
 *    footprint over neighbours of that colour, within 3× the brush radius, and stops at an edge (a step between
 *    two neighbours bigger than the colour tolerance).
 */
export function quickSelectDab(
    rgba: Uint8ClampedArray, w: number, h: number, c: { x: number; y: number }, size: number, hardness: number, into: SelBytes,
): SelBytes {
    checkSample(rgba, w, h);
    if (into.length !== w * h) throw new Error(`Quick selection: the stroke mask is ${into.length} px, expected ${w * h}.`);
    const r = clampQuickSize(size) / 2;
    const hard = clampHardness(hardness) / 100;
    const R = Math.max(r * 3, r + 8);
    const x0 = Math.max(0, Math.floor(c.x - R)), x1 = Math.min(w - 1, Math.ceil(c.x + R));
    const y0 = Math.max(0, Math.floor(c.y - R)), y1 = Math.min(h - 1, Math.ceil(c.y + R));
    if (x0 > x1 || y0 > y1) return into;

    // What you are painting over: the centre half of the dab (at least the centre pixel).
    const rc = Math.max(0.75, r / 2);
    let n = 0;
    const sum = [0, 0, 0, 0], sq = [0, 0, 0, 0];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        if (Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y) > rc) continue;
        const i = (y * w + x) * 4;
        for (let k = 0; k < 4; k++) { sum[k] += rgba[i + k]; sq[k] += rgba[i + k] * rgba[i + k]; }
        n++;
    }
    if (n === 0) {
        const cx = Math.min(w - 1, Math.max(0, Math.floor(c.x))), cy = Math.min(h - 1, Math.max(0, Math.floor(c.y)));
        const i = (cy * w + cx) * 4;
        for (let k = 0; k < 4; k++) { sum[k] = rgba[i + k]; sq[k] = rgba[i + k] * rgba[i + k]; }
        n = 1;
    }
    const mean = sum.map(s => s / n);
    const spread = Math.max(...sq.map((s, k) => Math.sqrt(Math.max(0, s / n - mean[k] * mean[k]))));
    const tol = Math.max(16, Math.min(96, spread * 2.5 + 16));

    // Footprint (soft from Hardness) + the flood seeds.
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const seen = new Uint8Array(bw * bh);
    const stack = new Int32Array(bw * bh);
    let top = 0;
    const inner = r * hard;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y);
        if (d > r) continue;
        const v = d <= inner || r - inner < 1e-6 ? 255 : Math.round(255 * (1 - (d - inner) / (r - inner)));
        const p = y * w + x;
        if (v > into[p]) into[p] = v;
        const b = (y - y0) * bw + (x - x0);
        if (!seen[b] && colourDistance(rgba, p * 4, mean) <= tol) { seen[b] = 1; stack[top++] = b; }
    }
    // Grow to the edges.
    const R2 = R * R;
    while (top > 0) {
        const b = stack[--top];
        const bx = b % bw, by = (b - bx) / bw;
        const x = bx + x0, y = by + y0, p = y * w + x;
        into[p] = 255;
        const nb: Array<[number, number]> = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
        for (const [nx, ny] of nb) {
            if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
            const nbIdx = (ny - y0) * bw + (nx - x0);
            if (seen[nbIdx]) continue;
            const dx = nx + 0.5 - c.x, dy = ny + 0.5 - c.y;
            if (dx * dx + dy * dy > R2) continue;
            const q = ny * w + nx;
            if (colourDistance(rgba, q * 4, mean) > tol || step(rgba, p * 4, q * 4) > tol) continue;
            seen[nbIdx] = 1;
            stack[top++] = nbIdx;
        }
    }
    return into;
}

/** Dab centres from `a` to `b`, every quarter brush (so a fast drag leaves no gaps). Excludes `a`. */
export function dabsBetween(a: { x: number; y: number }, b: { x: number; y: number }, size: number): Array<{ x: number; y: number }> {
    const gap = Math.max(1, clampQuickSize(size) / 4);
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(d / gap));
    const out: Array<{ x: number; y: number }> = [];
    for (let i = 1; i <= n; i++) out.push({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n });
    return out;
}

/** Quick selection mode: Alt = subtract, Shift = add; after the first stroke it adds by itself (Photoshop). */
export function quickModeFor(keys: { shiftKey: boolean; altKey: boolean }, panel: 'new' | 'add' | 'subtract', hasSelection: boolean): 'new' | 'add' | 'subtract' {
    if (keys.altKey) return 'subtract';
    if (keys.shiftKey) return 'add';
    if (panel === 'new' && hasSelection) return 'add';
    return panel;
}
