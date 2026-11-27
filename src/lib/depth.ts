/**
 * depth.ts — Job 46: Depth (Depth blur + Depth → selection), pure parts.
 *
 * Model: Depth Anything V2 SMALL (Yang et al., Apache-2.0 — the Small model ONLY; Base / Large are non-commercial and
 * must never be used), ONNX export `onnx-community/depth-anything-v2-small` (Apache-2.0) pinned at
 * DEPTH_MODEL.revision, 8-bit file (27 MB). Runs in a Web Worker through onnxruntime-web
 * (src/services/depth/worker.ts); the picture never leaves the browser. The file is served from OUR origin
 * (`/local-ai/models/…`, filled by scripts/local-ai/fetch-browser-models.mjs) or our own storage
 * (NEXT_PUBLIC_LOCAL_AI_MODELS_URL); never from Hugging Face at runtime.
 *
 * The model gives RELATIVE depth (bigger = nearer) at ~518 px; `depthToMap` stretches it to 0–255 (255 = nearest)
 * and scales it up to the picture's FULL size. Everything else (blur, selection) works on that full-size map.
 */
import type { HostedFile } from './object-select';
import { resample } from './remove-fill';

export const DEPTH_MODEL = {
    id: 'onnx-community/depth-anything-v2-small',
    name: 'Depth Anything V2 Small',
    upstream: 'DepthAnything/Depth-Anything-V2',
    revision: '4472b7362082ad9968fee890ca0f1e5aca36b93d',
    licence: 'Apache-2.0',
    files: [
        { path: 'onnx/model_quantized.onnx', bytes: 27258801, sha256: 'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d' },
    ] as HostedFile[],
} as const;

/** The model's working side (DPT processor: shorter side 518, both sides a multiple of 14). */
export const DEPTH_SIDE = 518;
const PATCH = 14;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

/** The plain progress line while the model downloads. */
export const depthReadyLine = (pct: number) => `Getting depth ready… ${Math.max(0, Math.min(100, Math.round(pct)))}%`;

/** Model input size for a w×h picture: shorter side 518, aspect kept, both a multiple of 14 (long side capped). */
export function depthInputSize(w: number, h: number): { tw: number; th: number } {
    if (!(w > 0 && h > 0)) throw new Error(`Depth: the picture is ${w}×${h}.`);
    const s = DEPTH_SIDE / Math.min(w, h);
    const snap = (v: number) => Math.max(PATCH, Math.round(v / PATCH) * PATCH);
    const cap = DEPTH_SIDE * 3; // a very long strip still fits in memory
    return { tw: Math.min(cap, snap(w * s)), th: Math.min(cap, snap(h * s)) };
}

/** RGBA picture → normalised float tensor data [3, th, tw] (ImageNet mean / std, area-averaged down). */
export function depthInput(rgba: ArrayLike<number>, w: number, h: number): { data: Float32Array; tw: number; th: number } {
    const { tw, th } = depthInputSize(w, h);
    const small = resample(rgba, w, h, 4, { x0: 0, y0: 0, x1: w, y1: h }, tw, th);
    const n = tw * th;
    const data = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) {
        for (let c = 0; c < 3; c++) data[c * n + i] = (small[i * 4 + c] / 255 - MEAN[c]) / STD[c];
    }
    return { data, tw, th };
}

/**
 * The model's answer (tw×th, relative, bigger = nearer) → full-size 0–255 map (255 = nearest). Stretched between the
 * 0.5th and 99.5th percentile so one hot pixel can't flatten the rest; bilinear up to w×h.
 */
export function depthToMap(pred: ArrayLike<number>, tw: number, th: number, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
    const n = tw * th;
    if (pred.length < n) throw new Error(`Depth: the model sent ${pred.length} values, expected ${n}.`);
    const sorted = Float32Array.from({ length: n }, (_, i) => pred[i]).sort();
    const lo = sorted[Math.floor(n * 0.005)], hi = sorted[Math.min(n - 1, Math.ceil(n * 0.995))];
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) throw new Error('Depth: the model sent numbers that are not finite.');
    const span = hi - lo;
    const norm = new Float32Array(n);
    for (let i = 0; i < n; i++) norm[i] = span > 1e-6 ? Math.max(0, Math.min(255, ((pred[i] - lo) / span) * 255)) : 128;
    const big = resample(norm, tw, th, 1, { x0: 0, y0: 0, x1: tw, y1: th }, w, h);
    return Uint8ClampedArray.from(big);
}

/** Grey picture of the depth map (white = near) — what is saved in the media vault. */
export function depthToRgba(depth: ArrayLike<number>): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(depth.length * 4);
    for (let i = 0; i < depth.length; i++) {
        const v = depth[i];
        out[i * 4] = v; out[i * 4 + 1] = v; out[i * 4 + 2] = v; out[i * 4 + 3] = 255;
    }
    return out;
}

/** The depth map's key in the media vault: right next to the picture's own MediaKey (Muybridge reads it later). */
export const depthMapKey = (pictureMediaKey: string): string => `depth-map:${pictureMediaKey}`;

/** Depth at a point = median over a small square round it (one stray pixel can't throw the focus). */
export function focusDepth(depth: ArrayLike<number>, w: number, h: number, pt: { x: number; y: number }): number {
    const r = Math.max(2, Math.round(Math.min(w, h) * 0.006));
    const cx = Math.round(pt.x), cy = Math.round(pt.y);
    const vals: number[] = [];
    for (let y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y++) {
        for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++) vals.push(depth[y * w + x]);
    }
    if (!vals.length) throw new Error(`Depth: the focus point ${cx}, ${cy} is outside the ${w}×${h} picture.`);
    vals.sort((a, b) => a - b);
    return vals[vals.length >> 1];
}

export interface DepthBlurOpts {
    /** 0–100: how strong the most-blurred part gets (100 = 3 % of the long side as radius). */
    amount: number;
    /** 0–100: how quickly things NEARER than the focus go soft (0 = never). */
    near: number;
    /** 0–100: how quickly things FARTHER than the focus go soft (0 = never). */
    far: number;
}
export const DEPTH_BLUR_DEFAULTS: DepthBlurOpts = { amount: 40, near: 30, far: 60 };

/** Biggest blur radius in px for this picture size. */
export const maxBlurRadius = (amount: number, w: number, h: number): number =>
    (Math.max(0, Math.min(100, amount)) / 100) * 0.03 * Math.max(w, h);

/** Depth units (0–1) round the focus that stay sharp. */
const IN_FOCUS = 0.03;

/** How blurred (0–1) a pixel at depth `d` is, with the focus at `f` (both 0–255). */
export function blurAmountAt(d: number, f: number, o: Pick<DepthBlurOpts, 'near' | 'far'>): number {
    const delta = (d - f) / 255; // > 0 = nearer than the focus
    const side = delta > 0 ? o.near : o.far;
    const k = Math.max(0, Math.min(100, side)) / 100;
    if (k <= 0) return 0;
    const off = Math.abs(delta) - IN_FOCUS;
    if (off <= 0) return 0;
    const range = 0.05 + 0.6 * (1 - k); // falloff 100 = full blur 5 % of the depth away; 1 = ~65 %
    const t = Math.min(1, off / range);
    return t * t * (3 - 2 * t);
}

/** Three running-box passes (≈ Gaussian) of one float plane in place; `tmp` is scratch of the same length. */
function boxBlur3(a: Float32Array, tmp: Float32Array, w: number, h: number, r: number): void {
    if (r < 1) return;
    const rr = Math.max(1, Math.round(r / 1.7));
    const pass = (src: Float32Array, dst: Float32Array, horiz: boolean) => {
        const n = horiz ? w : h, lines = horiz ? h : w, step = horiz ? 1 : w;
        const norm = 1 / (2 * rr + 1);
        for (let l = 0; l < lines; l++) {
            const base = horiz ? l * w : l;
            let sum = 0;
            for (let i = -rr; i <= rr; i++) sum += src[base + Math.max(0, Math.min(n - 1, i)) * step];
            for (let i = 0; i < n; i++) {
                dst[base + i * step] = sum * norm;
                sum += src[base + Math.min(n - 1, i + rr + 1) * step] - src[base + Math.max(0, i - rr) * step];
            }
        }
    };
    for (let k = 0; k < 3; k++) { pass(a, tmp, true); pass(tmp, a, false); }
}

/** Blur levels between sharp and the biggest radius (more = smoother steps, slower). */
const LEVELS = 6;

/**
 * Real background (and foreground) blur from depth: each pixel's blur grows with its depth distance from the focus.
 * Built from LEVELS weighted blurs of the whole picture; every pixel mixes the two nearest levels. The weights keep
 * sharp (in-focus) pixels from bleeding into the blur round them (no glow round the subject). Full-size RGBA out,
 * fully opaque (it is the new top layer).
 */
export function depthBlur(rgba: ArrayLike<number>, w: number, h: number, depth: ArrayLike<number>, focus: { x: number; y: number }, o: DepthBlurOpts): Uint8ClampedArray<ArrayBuffer> {
    const n = w * h;
    if (rgba.length < n * 4 || depth.length < n) throw new Error(`Depth blur: picture ${rgba.length / 4} px / depth ${depth.length} px, expected ${n}.`);
    const f = focusDepth(depth, w, h, focus);
    const maxR = maxBlurRadius(o.amount, w, h);
    const amt = new Float32Array(n);
    for (let i = 0; i < n; i++) amt[i] = blurAmountAt(depth[i], f, o);
    const out = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) { out[i * 4] = rgba[i * 4]; out[i * 4 + 1] = rgba[i * 4 + 1]; out[i * 4 + 2] = rgba[i * 4 + 2]; out[i * 4 + 3] = 255; }
    if (maxR < 1) return out;
    // Weight = how blurred the pixel itself is (min 0.04), so in-focus pixels hardly feed the blur round them.
    const wt = new Float32Array(n);
    for (let i = 0; i < n; i++) wt[i] = Math.max(0.04, amt[i]);
    const planes = [0, 1, 2].map(c => { const p = new Float32Array(n); for (let i = 0; i < n; i++) p[i] = rgba[i * 4 + c] * wt[i]; return p; });
    const tmp = new Float32Array(n);
    // Accumulate the final colour level by level: pixel weight for level k = triangle round its own position.
    const acc = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    const accW = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const pos = amt[i] * (LEVELS - 1);
        const t0 = Math.max(0, 1 - pos); // level 0 = the sharp picture
        if (t0 > 0) { for (let c = 0; c < 3; c++) acc[c][i] += rgba[i * 4 + c] * t0; accW[i] += t0; }
    }
    for (let k = 1; k < LEVELS; k++) {
        const r = (maxR * k) / (LEVELS - 1);
        const lw = Float32Array.from(wt), lc = planes.map(p => Float32Array.from(p));
        boxBlur3(lw, tmp, w, h, r);
        for (const p of lc) boxBlur3(p, tmp, w, h, r);
        for (let i = 0; i < n; i++) {
            const t = 1 - Math.abs(amt[i] * (LEVELS - 1) - k);
            if (t <= 0) continue;
            const d = lw[i];
            for (let c = 0; c < 3; c++) acc[c][i] += (d > 1e-6 ? lc[c][i] / d : rgba[i * 4 + c]) * t;
            accW[i] += t;
        }
    }
    for (let i = 0; i < n; i++) {
        const s = accW[i] > 0 ? 1 / accW[i] : 0;
        if (!s) continue;
        for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(acc[c][i] * s);
    }
    return out;
}

/** Otsu split of the depth map (0–255): the natural line between near and far. */
export function depthSplit(depth: ArrayLike<number>): number {
    const hist = new Float64Array(256);
    for (let i = 0; i < depth.length; i++) hist[depth[i] | 0]++;
    const total = depth.length;
    if (!total) return 128;
    let sumAll = 0;
    for (let v = 0; v < 256; v++) sumAll += v * hist[v];
    // A flat stretch of equal scores (empty depths between two groups) → its middle, not its first step.
    let wB = 0, sumB = 0, best = -1, atLo = 128, atHi = 128;
    for (let t = 0; t < 255; t++) {
        wB += hist[t];
        if (!wB) continue;
        const wF = total - wB;
        if (!wF) break;
        sumB += t * hist[t];
        const mB = sumB / wB, mF = (sumAll - sumB) / wF;
        const between = wB * wF * (mB - mF) * (mB - mF);
        if (between > best * (1 + 1e-9)) { best = between; atLo = atHi = t; }
        else if (between >= best * (1 - 1e-9)) atHi = t;
    }
    return (atLo + atHi) / 2 + 0.5;
}

/** Depth → selection: everything nearer (or farther) than `split` (0–255), with a 4-level soft edge. 0–255 mask. */
export function depthSelection(depth: ArrayLike<number>, side: 'near' | 'far', split: number): Uint8ClampedArray<ArrayBuffer> {
    const soft = 4;
    const out = new Uint8ClampedArray(depth.length);
    for (let i = 0; i < depth.length; i++) {
        const t = Math.max(0, Math.min(1, (depth[i] - split) / soft + 0.5));
        out[i] = Math.round((side === 'near' ? t : 1 - t) * 255);
    }
    return out;
}

/** Share of the picture a mask keeps (≥ 128), 0–1. */
export function maskShare(a: ArrayLike<number>): number {
    let k = 0;
    for (let i = 0; i < a.length; i++) if (a[i] >= 128) k++;
    return a.length ? k / a.length : 0;
}
