/**
 * compose-stroke.ts — Job 38: the hand brushes work like Photoshop's four numbers.
 * PURE maths (no DOM) — ComposeLayers paints through it; tests run it in node.
 *
 *   Size      brush diameter, real picture pixels.
 *   Hardness  0–100 %: the fully-strong core is `hardness %` of the radius, then a straight fade to the rim.
 *   Flow      1–100 %: how much ONE dab adds to the stroke (build-up: cov' = cov + (1 − cov) · flow · falloff).
 *   Opacity   1–100 %: the most ONE stroke can do, however often you go over a spot (effect = opacity · cov).
 *
 * The stroke is applied against the pixels as they were when it began (`start`), so going back over a spot
 * builds up toward Opacity and never past it. Every tool is the same rule — out = start + (target − start) · effect:
 *   eraser  → target = see-through mask   restore → target = full mask (white)
 *   clone   → target = the start picture shifted by the Alt+click offset
 *   blur    → target = a blurred copy of the start picture (the caller blurs it once per stroke)
 */
import { BRUSH_LIMITS, type BrushSettings, type ComposeBrushTool } from './compose-brush';

/** The four numbers the Properties panel shows (Photoshop names). */
export interface PsBrush { size: number; hardness: number; opacity: number; flow: number }
export type PsBrushKey = keyof PsBrush;

export const PS_LIMITS: Record<PsBrushKey, readonly [number, number]> = {
    size: BRUSH_LIMITS.size,
    hardness: [0, 100],
    opacity: [1, 100],
    flow: [1, 100],
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** One Properties number, kept inside its limits (loud on not-a-number). */
export function clampPs(key: PsBrushKey, v: number): number {
    if (!Number.isFinite(v)) throw new Error(`Brush ${key} must be a number (got ${String(v)}).`);
    const [lo, hi] = PS_LIMITS[key];
    return Math.round(clamp(v, lo, hi));
}

/** Stored brush settings → the four Photoshop numbers (hardness = 100 − softness, opacity = strength). */
export function psFromSettings(s: BrushSettings): PsBrush {
    return {
        size: Math.round(s.size),
        hardness: Math.round(100 - clamp(s.softness, 0, 100)),
        opacity: Math.round(clamp(s.strength, 0, 100)),
        flow: Math.round(clamp(s.flow, 0, 1) * 100),
    };
}

/** Sets ONE Photoshop number on the stored settings (the others and the spacing stay). */
export function setPsNumber(s: BrushSettings, key: PsBrushKey, v: number): BrushSettings {
    const n = clampPs(key, v);
    if (key === 'size') return { ...s, size: n };
    if (key === 'hardness') return { ...s, softness: 100 - n };
    if (key === 'opacity') return { ...s, strength: n };
    return { ...s, flow: n / 100 };
}

/** `]` / `[` — Photoshop-like size steps: 1 px under 10, 10 under 100, 25 under 200, 50 under 300, then 100. */
export function stepBrushSize(size: number, dir: 1 | -1): number {
    const ref = dir > 0 ? size : size - 1;
    const step = ref < 10 ? 1 : ref < 100 ? 10 : ref < 200 ? 25 : ref < 300 ? 50 : 100;
    const next = dir > 0 ? Math.floor(size / step) * step + step : Math.ceil(size / step) * step - step;
    return clampPs('size', next);
}

/** Shift+`]` / Shift+`[` — hardness in 25 % steps (0 · 25 · 50 · 75 · 100), like Photoshop. */
export function stepBrushHardness(hardness: number, dir: 1 | -1): number {
    const next = dir > 0 ? Math.floor(hardness / 25) * 25 + 25 : Math.ceil(hardness / 25) * 25 - 25;
    return clampPs('hardness', next);
}

/** What one dab of a stroke needs, in picture px / 0–1 units. */
export interface PsDab { radius: number; inner: number; flow: number; opacity: number; spacingPx: number }

export function psDab(s: BrushSettings): PsDab {
    if (!(s.size > 0)) throw new Error(`Brush size must be above 0 (got ${s.size}).`);
    const ps = psFromSettings(s);
    const radius = s.size / 2;
    return {
        radius,
        inner: radius * (ps.hardness / 100),
        flow: clamp(ps.flow, 0, 100) / 100,
        opacity: clamp(ps.opacity, 0, 100) / 100,
        spacingPx: Math.max(1, s.size * s.spacing),
    };
}

/** 0–1 falloff at `dist` from the dab centre: 1 inside the hard core, straight fade to 0 at the rim. */
export function psFalloff(dist: number, d: Pick<PsDab, 'radius' | 'inner'>): number {
    if (dist >= d.radius) return 0;
    if (dist <= d.inner) return 1;
    return 1 - (dist - d.inner) / (d.radius - d.inner);
}

/** Pixel box a dab touched (inclusive x0/y0, exclusive x1/y1). */
export interface PxRect { x0: number; y0: number; x1: number; y1: number }

/** Lays one dab into the stroke's coverage buffer (w×h, 0–1). Returns the box it touched, null if off the picture. */
export function accumulateDab(cov: Float32Array, w: number, h: number, cx: number, cy: number, d: PsDab): PxRect | null {
    if (cov.length !== w * h) throw new Error(`Brush: coverage buffer is ${cov.length} px, the layer is ${w}×${h}.`);
    const x0 = Math.max(0, Math.floor(cx - d.radius)), x1 = Math.min(w, Math.ceil(cx + d.radius) + 1);
    const y0 = Math.max(0, Math.floor(cy - d.radius)), y1 = Math.min(h, Math.ceil(cy + d.radius) + 1);
    if (x0 >= x1 || y0 >= y1) return null;
    for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
            const f = psFalloff(Math.hypot(x + 0.5 - cx, y + 0.5 - cy), d);
            if (f <= 0) continue;
            const i = y * w + x;
            cov[i] += (1 - cov[i]) * d.flow * f;
        }
    }
    return { x0, y0, x1, y1 };
}

/** What a stroke's pixels move toward. */
export interface StrokeTarget {
    /** Clone / Blur: RGBA pixels of the same size as the layer (clone reads them shifted by `off`). */
    data?: Uint8ClampedArray;
    off?: { dx: number; dy: number };
    /** Job 40 — the selection in THIS layer's pixels (w×h, 0–255). Given = the brush only works inside it. */
    sel?: Uint8ClampedArray;
}

/**
 * Writes `out` inside `r` from the stroke-start pixels, the coverage and Opacity:
 *   effect = opacity · cov;  out = start + (target − start) · effect   (RGBA, 0–255).
 * Pixels the stroke hasn't reached are left as `start`.
 */
export function applyStrokeRect(
    tool: ComposeBrushTool, r: PxRect, w: number, h: number,
    cov: Float32Array, opacity: number, start: Uint8ClampedArray, out: Uint8ClampedArray, target: StrokeTarget = {},
): void {
    if (start.length !== w * h * 4 || out.length !== w * h * 4) throw new Error(`Brush: pixel buffers don't match the ${w}×${h} layer.`);
    if ((tool === 'clone' || tool === 'blur') && (!target.data || target.data.length !== w * h * 4)) {
        throw new Error(tool === 'clone' ? 'Clone: pick where to copy from first.' : 'Blur: no blurred copy of the picture to paint from.');
    }
    if (tool === 'clone' && !target.off) throw new Error('Clone: pick where to copy from first.');
    if (target.sel && target.sel.length !== w * h) throw new Error(`Brush: the selection doesn't match the ${w}×${h} layer.`);
    const op = clamp(opacity, 0, 1);
    const sel = target.sel;
    for (let y = r.y0; y < r.y1; y++) {
        for (let x = r.x0; x < r.x1; x++) {
            const p = y * w + x, i = p * 4;
            const e = op * cov[p] * (sel ? sel[p] / 255 : 1);
            if (e <= 0) continue;
            if (tool === 'eraser') {
                out[i] = start[i]; out[i + 1] = start[i + 1]; out[i + 2] = start[i + 2];
                out[i + 3] = Math.round(start[i + 3] * (1 - e));
            } else if (tool === 'restore') {
                for (let c = 0; c < 3; c++) out[i + c] = Math.round(start[i + c] + (255 - start[i + c]) * e);
                out[i + 3] = Math.round(start[i + 3] + (255 - start[i + 3]) * e);
            } else {
                let j = i;
                if (tool === 'clone') {
                    const sx = x + target.off!.dx, sy = y + target.off!.dy;
                    if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue; // off the picture: nothing to copy
                    j = (sy * w + sx) * 4;
                }
                const t = target.data!;
                for (let c = 0; c < 4; c++) out[i + c] = Math.round(start[i + c] + (t[j + c] - start[i + c]) * e);
            }
        }
    }
}

/** `[` `]` → size, Shift+`[` `]` → hardness (Photoshop). Reads the physical key too, so Shift's `{` `}` count. */
export function bracketKey(e: { key: string; code?: string; shiftKey: boolean }): { k: 'size' | 'hardness'; dir: 1 | -1 } | null {
    const left = e.key === '[' || e.key === '{' || e.code === 'BracketLeft';
    const right = e.key === ']' || e.key === '}' || e.code === 'BracketRight';
    if (!left && !right) return null;
    return { k: e.shiftKey ? 'hardness' : 'size', dir: right ? 1 : -1 };
}

/** Blur brush: how blurry its target copy is (px) — grows with the brush, 2…24. */
export function psBlurPx(size: number): number {
    return Math.round(clamp(2 + size / 12, 2, 24));
}

/** Grows box `a` to hold box `b` (null-safe). */
export function unionRect(a: PxRect | null, b: PxRect | null): PxRect | null {
    if (!a) return b;
    if (!b) return a;
    return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}
