/**
 * cut-out-free.ts — Job 45: the FREE Cut out (Layers → Cut out and the AI tab's Rem BG), pure parts.
 *
 * Model: BiRefNet lite (Zheng Peng et al., MIT), ONNX export `onnx-community/BiRefNet_lite-ONNX` (MIT) pinned at
 * CUTOUT_MODEL.revision, half precision (~115 MB). Fixed 1024×1024 input. Runs in a Web Worker through
 * onnxruntime-web (src/services/cut-out-free/worker.ts); the picture never leaves the browser. The file is served from
 * OUR origin (`/local-ai/models/…`, filled by scripts/local-ai/fetch-browser-models.mjs) or our own storage
 * (NEXT_PUBLIC_LOCAL_AI_MODELS_URL); never from Hugging Face at runtime.
 *
 * The model sees a 1024² copy, but the mask is made at the picture's FULL size: its raw scores (logits) are scaled
 * up first and only then turned into 0..255, so the edge stays smooth and sharp instead of blocky.
 */
import type { HostedFile } from './object-select';
import { resample } from './remove-fill';

export const CUTOUT_MODEL = {
    id: 'onnx-community/BiRefNet_lite-ONNX',
    name: 'BiRefNet lite',
    upstream: 'ZhengPeng7/BiRefNet',
    revision: 'de15b22ba131738a16dff04aab8bdf8dc32e3ac1',
    licence: 'MIT',
    files: [
        { path: 'onnx/model_fp16.onnx', bytes: 114538221, sha256: 'd39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402' },
    ] as HostedFile[],
} as const;

/** The model's fixed input side. */
export const CUTOUT_SIZE = 1024;

/** The plain progress line while the model downloads. */
export const cutOutReadyLine = (pct: number) => `Getting cut out ready… ${Math.max(0, Math.min(100, Math.round(pct)))}%`;

// ── which engine (Free on this computer / the paid one with the user's key) ─────────────────────────────────────
export type CutOutEngineChoice = 'free' | 'paid';
export const CUT_OUT_ENGINE_KEY = 'storytown.cutOutEngine';
const listeners = new Set<() => void>();
let memo: CutOutEngineChoice | null = null;

/** The picked engine; 'free' unless the user picked the paid one (kept in localStorage, shared by both buttons). */
/** Owner 2026-11-02: free Cut out is greyed out ("Coming soon") until Job 49 gives it a no-graphics-card path. */
export const FREE_CUT_OUT_AVAILABLE = false;

export function getCutOutEngine(): CutOutEngineChoice {
    if (!FREE_CUT_OUT_AVAILABLE) return 'paid';
    if (memo) return memo;
    let v: string | null = null;
    try { v = typeof localStorage !== 'undefined' ? localStorage.getItem(CUT_OUT_ENGINE_KEY) : null; } catch { /* private mode */ }
    memo = v === 'paid' ? 'paid' : 'free';
    return memo;
}
export function setCutOutEngine(v: CutOutEngineChoice): void {
    memo = v;
    try { localStorage.setItem(CUT_OUT_ENGINE_KEY, v); } catch { /* still works this session */ }
    listeners.forEach(f => f());
}
export function subscribeCutOutEngine(fn: () => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
}
/** Test hook: forget the cached pick. */
export function resetCutOutEngineMemo(): void { memo = null; }

// ── pixels ──────────────────────────────────────────────────────────────────────────────────────────────────────
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

/** RGBA w×h → the model input: planar RGB 1024², ImageNet-normalised (area-averaged down, bilinear up). */
export function cutOutInput(rgba: ArrayLike<number>, w: number, h: number): Float32Array {
    const S = CUTOUT_SIZE;
    const small = resample(rgba, w, h, 4, { x0: 0, y0: 0, x1: w, y1: h }, S, S);
    const out = new Float32Array(3 * S * S);
    for (let i = 0; i < S * S; i++) {
        for (let c = 0; c < 3; c++) out[c * S * S + i] = (small[i * 4 + c] / 255 - MEAN[c]) / STD[c];
    }
    return out;
}

/**
 * The model answer (1024² logits) → the mask at the picture's FULL size w×h, 0..255.
 * Logits are scaled up bilinearly, THEN squashed (sigmoid) — a sharp, smooth edge at any size.
 */
export function maskFromLogits(logits: ArrayLike<number>, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
    const S = CUTOUT_SIZE;
    const big = resample(logits, S, S, 1, { x0: 0, y0: 0, x1: S, y1: S }, w, h);
    const out = new Uint8ClampedArray(w * h);
    for (let i = 0; i < w * h; i++) out[i] = 255 / (1 + Math.exp(-big[i]));
    return out;
}

/** The cut-out picture: same RGB, alpha = the mask (an already see-through pixel stays see-through). */
export function applyCutOutMask(rgba: ArrayLike<number>, mask: ArrayLike<number>): Uint8ClampedArray<ArrayBuffer> {
    const n = mask.length;
    const out = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
        const p = i * 4;
        out[p] = rgba[p]; out[p + 1] = rgba[p + 1]; out[p + 2] = rgba[p + 2];
        out[p + 3] = Math.min(rgba[p + 3], mask[i]);
    }
    return out;
}

/** How much of the picture the mask keeps (0..1) — 0 means the model found no subject (a loud error upstream). */
export function maskCoverage(mask: ArrayLike<number>): number {
    let keep = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i] >= 128) keep++;
    return mask.length ? keep / mask.length : 0;
}

export type Segment = (input: Float32Array) => Promise<ArrayLike<number>>;

/** The whole free Cut out (worker + tests share it): picture → full-size mask. */
export async function freeCutOutMask(rgba: ArrayLike<number>, w: number, h: number, segment: Segment): Promise<Uint8ClampedArray<ArrayBuffer>> {
    if (!(w > 0 && h > 0)) throw new Error('Cut out: the picture is empty.');
    const logits = await segment(cutOutInput(rgba, w, h));
    if (logits.length !== CUTOUT_SIZE * CUTOUT_SIZE) throw new Error(`Cut out: the model answered ${logits.length} values, expected ${CUTOUT_SIZE}².`);
    return maskFromLogits(logits, w, h);
}
