/**
 * remove-fill.ts — Job 44: the Remove tool (paint over a thing, or use the selection → the gap is filled), pure parts.
 *
 * Model: LaMa "big-lama" (Suvorov et al., Samsung AI, Apache-2.0), ONNX export `Carve/LaMa-ONNX` (Apache-2.0) pinned
 * at REMOVE_MODEL.revision. Fixed 512×512 input. Runs in a Web Worker through onnxruntime-web
 * (src/services/remove-fill/worker.ts); the picture never leaves the browser. The file is served from OUR origin
 * (`/local-ai/models/…`, filled by scripts/local-ai/fetch-browser-models.mjs) or our own storage
 * (NEXT_PUBLIC_LOCAL_AI_MODELS_URL); never from Hugging Face at runtime.
 *
 * Never shrinks the whole picture: only a crop around the hole goes through the model (512²), the answer is scaled
 * back to the crop's real size and blended into a NEW layer at full picture resolution with a soft edge.
 */
import type { HostedFile } from './object-select';

export const REMOVE_MODEL = {
    id: 'Carve/LaMa-ONNX',
    name: 'LaMa (big-lama)',
    upstream: 'advimman/lama',
    revision: 'c3c0c9e468934d62e79c329e35d82dd09ff8c444',
    licence: 'Apache-2.0',
    files: [
        { path: 'lama_fp32.onnx', bytes: 208044816, sha256: '1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6' },
    ] as HostedFile[],
} as const;

/** The model's fixed input side. */
export const LAMA_SIZE = 512;

/** The plain progress line while the model downloads. */
export const removeReadyLine = (pct: number) => `Getting remove ready… ${Math.max(0, Math.min(100, Math.round(pct)))}%`;

/** A box in doc px, x1/y1 exclusive. */
export interface Box { x0: number; y0: number; x1: number; y1: number }

/** Tight box round every mask value ≥ `min` (doc px), or null when nothing is marked. */
export function maskBounds(a: ArrayLike<number>, w: number, h: number, min = 128): Box | null {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
        const r = y * w;
        let first = -1, last = -1;
        for (let x = 0; x < w; x++) if (a[r + x] >= min) { if (first < 0) first = x; last = x; }
        if (first < 0) continue;
        if (first < x0) x0 = first;
        if (last > x1) x1 = last;
        if (y < y0) y0 = y;
        y1 = y;
    }
    return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

/**
 * The crop that goes through the model: a square round the hole with plenty of picture around it (LaMa fills from
 * what it sees). Small holes get a 512 px crop = model resolution 1:1 (sharpest); bigger holes get ~2.2× their size
 * (scaled to 512 and back). Kept inside the picture; a picture smaller than the square uses all of that side.
 */
export function removeCrop(hole: Box, w: number, h: number): Box {
    const bw = hole.x1 - hole.x0, bh = hole.y1 - hole.y0;
    const big = Math.max(bw, bh);
    const side = Math.max(LAMA_SIZE, Math.ceil(big * 2.2), big + 128);
    const sw = Math.min(side, w), sh = Math.min(side, h);
    const cx = (hole.x0 + hole.x1) / 2, cy = (hole.y0 + hole.y1) / 2;
    const x0 = Math.round(Math.max(0, Math.min(w - sw, cx - sw / 2)));
    const y0 = Math.round(Math.max(0, Math.min(h - sh, cy - sh / 2)));
    return { x0, y0, x1: x0 + sw, y1: y0 + sh };
}

/** How far the hole grows before the model (covers the thing's soft edge / shadow line) and how soft the blend is. */
export function removeEdges(w: number, h: number, hardness = 1): { grow: number; feather: number } {
    const grow = Math.max(4, Math.round(Math.max(w, h) * 0.004));
    const hard = Math.max(0, Math.min(1, hardness));
    return { grow, feather: Math.max(2, Math.round(grow * (1 + (1 - hard) * 3))) };
}

/** Square dilation by `r` px (two 1-D max passes): 0/255 out. Used so the hole fully covers the thing's edge. */
export function dilate(a: ArrayLike<number>, w: number, h: number, r: number, min = 128): Uint8ClampedArray {
    const tmp = new Uint8Array(w * h), out = new Uint8ClampedArray(w * h);
    for (let y = 0; y < h; y++) {
        const row = y * w;
        let last = -Infinity;
        for (let x = 0; x < w; x++) { if (a[row + x] >= min) last = x; if (x - last <= r) tmp[row + x] = 1; }
        last = Infinity;
        for (let x = w - 1; x >= 0; x--) { if (a[row + x] >= min) last = x; if (last - x <= r) tmp[row + x] = 1; }
    }
    for (let x = 0; x < w; x++) {
        let last = -Infinity;
        for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; if (y - last <= r) out[y * w + x] = 255; }
        last = Infinity;
        for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= r) out[y * w + x] = 255; }
    }
    return out;
}

/** Box blur (radius r, three passes ≈ Gaussian) of a 0–255 plane. */
export function soften(a: Uint8ClampedArray, w: number, h: number, r: number): Uint8ClampedArray {
    if (r <= 0) return a;
    r = Math.max(1, Math.round(r / 1.7)); // three box passes of r/1.7 ≈ a soft edge about r wide
    let src = new Float32Array(a), dst = new Float32Array(w * h);
    const pass = (horiz: boolean) => {
        const n = horiz ? w : h, lines = horiz ? h : w;
        for (let l = 0; l < lines; l++) {
            const at = (i: number) => (horiz ? l * w + i : i * w + l);
            let sum = 0;
            for (let i = -r; i <= r; i++) sum += src[at(Math.max(0, Math.min(n - 1, i)))];
            for (let i = 0; i < n; i++) {
                dst[at(i)] = sum / (2 * r + 1);
                sum += src[at(Math.min(n - 1, i + r + 1))] - src[at(Math.max(0, i - r))];
            }
        }
        [src, dst] = [dst, src];
    };
    for (let k = 0; k < 3; k++) { pass(true); pass(false); }
    return Uint8ClampedArray.from(src);
}

/**
 * Resample an RGB(A) box of `src` (sw×sh, `ch` channels) to dw×dh, `ch` channels out: area-average when shrinking
 * (no aliasing), bilinear when enlarging. Pure so the worker and the tests share it.
 */
export function resample(src: ArrayLike<number>, sw: number, sh: number, ch: number, box: Box, dw: number, dh: number): Float32Array {
    const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
    const out = new Float32Array(dw * dh * ch);
    const fx = bw / dw, fy = bh / dh;
    if (fx > 1 || fy > 1) {
        for (let y = 0; y < dh; y++) {
            const sy0 = box.y0 + y * fy, sy1 = sy0 + fy;
            for (let x = 0; x < dw; x++) {
                const sx0 = box.x0 + x * fx, sx1 = sx0 + fx;
                const acc = new Float64Array(ch);
                let wsum = 0;
                for (let yy = Math.floor(sy0); yy < Math.ceil(sy1); yy++) {
                    const wy = Math.min(sy1, yy + 1) - Math.max(sy0, yy);
                    if (wy <= 0 || yy >= sh) continue;
                    for (let xx = Math.floor(sx0); xx < Math.ceil(sx1); xx++) {
                        const wx = Math.min(sx1, xx + 1) - Math.max(sx0, xx);
                        if (wx <= 0 || xx >= sw) continue;
                        const wgt = wx * wy, p = (yy * sw + xx) * ch;
                        for (let c = 0; c < ch; c++) acc[c] += src[p + c] * wgt;
                        wsum += wgt;
                    }
                }
                const o = (y * dw + x) * ch;
                for (let c = 0; c < ch; c++) out[o + c] = wsum > 0 ? acc[c] / wsum : 0;
            }
        }
        return out;
    }
    for (let y = 0; y < dh; y++) {
        const syf = Math.min(bh - 1, Math.max(0, (y + 0.5) * fy - 0.5));
        const y0 = Math.floor(syf), y1 = Math.min(bh - 1, y0 + 1), ty = syf - y0;
        for (let x = 0; x < dw; x++) {
            const sxf = Math.min(bw - 1, Math.max(0, (x + 0.5) * fx - 0.5));
            const x0 = Math.floor(sxf), x1 = Math.min(bw - 1, x0 + 1), tx = sxf - x0;
            const p00 = ((box.y0 + y0) * sw + box.x0 + x0) * ch, p01 = ((box.y0 + y0) * sw + box.x0 + x1) * ch;
            const p10 = ((box.y0 + y1) * sw + box.x0 + x0) * ch, p11 = ((box.y0 + y1) * sw + box.x0 + x1) * ch;
            const o = (y * dw + x) * ch;
            for (let c = 0; c < ch; c++) {
                out[o + c] = (src[p00 + c] * (1 - tx) + src[p01 + c] * tx) * (1 - ty) + (src[p10 + c] * (1 - tx) + src[p11 + c] * tx) * ty;
            }
        }
    }
    return out;
}

/** What the worker hands the model: the crop as planar RGB 0..1 and the hole as 0/1, both 512². */
export function lamaInputs(rgba: ArrayLike<number>, w: number, h: number, hole: Uint8ClampedArray, crop: Box) {
    const S = LAMA_SIZE, n = S * S;
    const rgb = resample(rgba, w, h, 4, crop, S, S);
    const m = resample(hole, w, h, 1, crop, S, S);
    const image = new Float32Array(3 * n), mask = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        image[i] = rgb[i * 4] / 255; image[n + i] = rgb[i * 4 + 1] / 255; image[2 * n + i] = rgb[i * 4 + 2] / 255;
        mask[i] = m[i] > 0 ? 1 : 0; // any touch of the hole counts — never leave a sliver of the thing behind
    }
    return { image, mask };
}

/** A patch of the new layer: RGBA at doc px (x, y, w, h); everything outside it is see-through. */
export interface FillPatch { x: number; y: number; w: number; h: number; rgba: Uint8ClampedArray<ArrayBuffer> }

/**
 * Model answer (planar RGB, 512², 0..255 or 0..1) → the patch at the crop's REAL size: colour = the answer scaled
 * back up, alpha = the grown hole with a soft edge. Outside the soft edge alpha is 0 — the picture is untouched.
 */
export function fillPatch(out: ArrayLike<number>, outScale: number, crop: Box, holeGrown: Uint8ClampedArray, w: number, feather: number): FillPatch {
    const S = LAMA_SIZE, n = S * S;
    const cw = crop.x1 - crop.x0, ch = crop.y1 - crop.y0;
    const inter = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { inter[i * 3] = out[i] * outScale; inter[i * 3 + 1] = out[n + i] * outScale; inter[i * 3 + 2] = out[2 * n + i] * outScale; }
    const big = resample(inter, S, S, 3, { x0: 0, y0: 0, x1: S, y1: S }, cw, ch);
    const local = new Uint8ClampedArray(cw * ch);
    for (let y = 0; y < ch; y++) local.set(holeGrown.subarray((crop.y0 + y) * w + crop.x0, (crop.y0 + y) * w + crop.x0 + cw), y * cw);
    const alpha = soften(local, cw, ch, feather);
    const rgba = new Uint8ClampedArray(cw * ch * 4);
    for (let i = 0; i < cw * ch; i++) {
        // Keep the grown hole fully opaque: the soft edge only reaches OUT into the picture, never back into the hole.
        const a = local[i] ? 255 : alpha[i];
        rgba[i * 4] = big[i * 3]; rgba[i * 4 + 1] = big[i * 3 + 1]; rgba[i * 4 + 2] = big[i * 3 + 2]; rgba[i * 4 + 3] = a;
    }
    return { x: crop.x0, y: crop.y0, w: cw, h: ch, rgba };
}

/** Planar output range check: LaMa ONNX exports differ (0..1 vs 0..255) — read it off the numbers. */
export function outputScale(out: ArrayLike<number>): number {
    let mx = 0;
    const step = Math.max(1, Math.floor(out.length / 4096));
    for (let i = 0; i < out.length; i += step) if (out[i] > mx) mx = out[i];
    return mx > 1.5 ? 1 : 255;
}

/** The hole from the brush: dabs (doc px, size, hardness) rendered as a 0–255 plane (soft edge by hardness). */
export interface Dab { x: number; y: number }
export function strokeMask(pts: Dab[], size: number, hardness: number, w: number, h: number): Uint8ClampedArray {
    const out = new Uint8ClampedArray(w * h);
    const r = Math.max(0.5, size / 2), hard = Math.max(0, Math.min(1, hardness));
    const inner = r * hard;
    const stamp = (cx: number, cy: number) => {
        const xa = Math.max(0, Math.floor(cx - r)), xb = Math.min(w - 1, Math.ceil(cx + r));
        const ya = Math.max(0, Math.floor(cy - r)), yb = Math.min(h - 1, Math.ceil(cy + r));
        for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
            const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
            if (d > r) continue;
            const v = d <= inner ? 255 : Math.round(255 * (1 - (d - inner) / Math.max(1e-6, r - inner)));
            const i = y * w + x;
            if (v > out[i]) out[i] = v;
        }
    };
    const step = Math.max(1, r / 4);
    for (let k = 0; k < pts.length; k++) {
        const p = pts[k];
        if (k === 0) { stamp(p.x, p.y); continue; }
        const q = pts[k - 1], len = Math.hypot(p.x - q.x, p.y - q.y), nn = Math.max(1, Math.ceil(len / step));
        for (let s = 1; s <= nn; s++) stamp(q.x + ((p.x - q.x) * s) / nn, q.y + ((p.y - q.y) * s) / nn);
    }
    return out;
}

/** Full-size layer pixels (see-through everywhere but the patch). */
export function patchToLayer(p: FillPatch, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < p.h; y++) out.set(p.rgba.subarray(y * p.w * 4, (y + 1) * p.w * 4), ((p.y + y) * w + p.x) * 4);
    return out;
}

/** The model call: planar RGB 0..1 (3×512²) + hole 0/1 (512²) → planar RGB (3×512², 0..1 or 0..255). */
export type Inpaint = (image: Float32Array, mask: Float32Array) => Promise<ArrayLike<number>>;

/**
 * The whole fill, shared by the worker and the tests: hole (0–255 plane, doc size; brush strokes or the selection)
 * → grow → crop round it → model at 512² → back to the crop's real size → soft-edged patch at full resolution.
 */
export async function removeFill(rgba: ArrayLike<number>, w: number, h: number, holeRaw: ArrayLike<number>, hardness: number, inpaint: Inpaint): Promise<FillPatch | null> {
    if (holeRaw.length !== w * h) throw new Error(`Remove: the hole is ${holeRaw.length} px, expected ${w}×${h}.`);
    if (rgba.length !== w * h * 4) throw new Error(`Remove: the picture is ${rgba.length / 4} px, expected ${w}×${h}.`);
    const { grow, feather } = removeEdges(w, h, hardness);
    const hole = dilate(holeRaw, w, h, grow, 64);
    const b = maskBounds(hole, w, h);
    if (!b) return null;
    // The crop also holds the soft edge, so the blend never stops at a hard line.
    const crop = removeCrop({ x0: Math.max(0, b.x0 - feather), y0: Math.max(0, b.y0 - feather), x1: Math.min(w, b.x1 + feather), y1: Math.min(h, b.y1 + feather) }, w, h);
    const { image, mask } = lamaInputs(rgba, w, h, hole, crop);
    const out = await inpaint(image, mask);
    if (out.length !== 3 * LAMA_SIZE * LAMA_SIZE) throw new Error(`Remove: the model answered ${out.length} values, expected 3×${LAMA_SIZE}×${LAMA_SIZE}.`);
    return fillPatch(out, outputScale(out), crop, hole, w, feather);
}
