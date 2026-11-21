/**
 * compose-color-match.ts — "Match colour to the picture" (Job 13). PURE: no canvas, no React.
 *
 * Per RGB channel: the layer's mean + spread (standard deviation) are moved onto the base picture's,
 *   t = (v − meanLayer) · (spreadBase / spreadLayer) + meanBase,   out = v + (t − v) · strength/100.
 * Only pixels the layer actually shows count (picture alpha × mask alpha ≥ 8/255), so a cut-out's empty
 * surround does not drag the mean to black. RGB (not Lab) — simpler, and good enough for a plate match.
 *
 * Used by flattenComposeDoc (compose-doc.ts) for a layer with `colorMatch` > 0 — it is a re-editable
 * LAYER SETTING, so the original pixels are never changed. Panel + AD set it through
 * compose-actions `colorMatchAction` (one action, two doors).
 */

export interface ChannelStats {
    /** Mean of R, G, B (0–255). */
    mean: [number, number, number];
    /** Spread (standard deviation) of R, G, B. */
    spread: [number, number, number];
    /** How many pixels counted. */
    count: number;
}

export const COLOR_MATCH_LIMITS = [0, 100] as const;

/** Lowest combined alpha (0–255) a pixel needs to count. */
const MIN_ALPHA = 8;

/** Strength 0–100 (whole number). Loud on a non-number. */
export function clampColorMatch(v: unknown): number {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`Colour match strength must be a number 0–100 (got ${JSON.stringify(v)}).`);
    return Math.round(Math.min(100, Math.max(0, n)));
}

/**
 * Mean + spread per channel of RGBA pixels. `maskAlpha` (same pixel count, RGBA) multiplies the picture's
 * own alpha — pixels hidden by the mask don't count. No counted pixel → count 0 (callers leave it alone).
 */
export function channelStats(data: ArrayLike<number>, maskAlpha?: ArrayLike<number>): ChannelStats {
    if (maskAlpha && maskAlpha.length !== data.length) {
        throw new Error(`Colour match: mask has ${maskAlpha.length / 4} pixels, the layer has ${data.length / 4}.`);
    }
    const sum = [0, 0, 0], sq = [0, 0, 0];
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
        const a = maskAlpha ? (data[i + 3] * maskAlpha[i + 3]) / 255 : data[i + 3];
        if (a < MIN_ALPHA) continue;
        count++;
        for (let c = 0; c < 3; c++) { const v = data[i + c]; sum[c] += v; sq[c] += v * v; }
    }
    if (count === 0) return { mean: [0, 0, 0], spread: [0, 0, 0], count: 0 };
    const mean = sum.map(s => s / count) as [number, number, number];
    const spread = sq.map((s, c) => Math.sqrt(Math.max(0, s / count - mean[c] * mean[c]))) as [number, number, number];
    return { mean, spread, count };
}

/**
 * The colour-matched copy of `data` (RGBA; alpha untouched). Strength 0 → an exact copy.
 * A flat channel (spread < 1) keeps its contrast and only shifts its mean (no divide-by-zero blow-up).
 */
export function colorMatchPixels(data: ArrayLike<number>, layer: ChannelStats, base: ChannelStats, strength: number): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(data.length);
    for (let i = 0; i < data.length; i++) out[i] = data[i];
    const k = clampColorMatch(strength) / 100;
    if (k === 0 || layer.count === 0 || base.count === 0) return out;
    const gain = [0, 1, 2].map(c => (layer.spread[c] >= 1 ? base.spread[c] / layer.spread[c] : 1));
    for (let i = 0; i < data.length; i += 4) {
        for (let c = 0; c < 3; c++) {
            const v = data[i + c];
            const t = (v - layer.mean[c]) * gain[c] + base.mean[c];
            out[i + c] = Math.round(v + (t - v) * k);
        }
    }
    return out;
}

/** One call: stats of the layer (through its mask) + the base → the matched layer pixels. */
export function colorMatchToBase(
    layer: ArrayLike<number>, base: ArrayLike<number> | ChannelStats, strength: number, maskAlpha?: ArrayLike<number>,
): Uint8ClampedArray<ArrayBuffer> {
    const b = 'mean' in (base as ChannelStats) ? (base as ChannelStats) : channelStats(base as ArrayLike<number>);
    return colorMatchPixels(layer, channelStats(layer, maskAlpha), b, strength);
}
