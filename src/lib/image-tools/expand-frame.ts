/* ═══════════════════════════════════════════════════════════════
   expand-frame — the picture editor's Expand SHAPES and starting placement (AD-T4b, 2026-11-06).
   ───────────────────────────────────────────────────────────────
   ONE list, TWO doors: the editor's "Target aspect" buttons and the AD's expandPicture `ratio`
   both read EXPAND_RATIOS; both place the original with placeForRatio (the editor's own
   "centered contain-fit" reset, moved here unchanged, plus the side the original sits on).
   The frame itself is picture-actions' frameFromPlace (which re-exports these).
   PURE: no imports, so the AD registry can read the list without pulling in the picture runs.
   ═══════════════════════════════════════════════════════════════ */

/** The editor's Expand target shapes, in the order its buttons show them. */
export const EXPAND_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'] as const;
export type ExpandRatio = (typeof EXPAND_RATIOS)[number];

/** Where the original sits in the bigger frame (the new space goes on the other side(s)). */
export const EXPAND_PLACES = ['center', 'left', 'right', 'top', 'bottom'] as const;
export type ExpandPlace = (typeof EXPAND_PLACES)[number];

/** Hole #42 · "Add space": fit a shape (two sides) or all round (zoom out, every side). The editor's choice. */
export const EXPAND_SPACE_MODES = ['shape', 'round'] as const;
export type ExpandSpaceMode = (typeof EXPAND_SPACE_MODES)[number];
/** Hole #42 · the most "all round" space Expand offers, in % per side (100% = 3× as wide and tall). The math is
 *  picture-actions' frameAllRound; this lives here so the AD's tool list can name it without the heavy import. */
export const EXPAND_ALL_ROUND_MAX = 100;
/** The editor's starting "all round" percent. */
export const EXPAND_ALL_ROUND_DEFAULT = 20;

/** The original fitted inside a `ratio` frame at full size (fractions of the frame: fx/fy = top-left, fw = width).
 *  Wider than the ratio → the frame grows top + bottom; taller → left + right. Never crops.
 *  `where` slides the original to one side along the axis that grows (the other axis has no room). */
export function placeForRatio(w: number, h: number, ratio: string, where: ExpandPlace = 'center'): { fx: number; fy: number; fw: number } {
    const imgAR = w / h;
    const [tw, th] = ratio.split(':').map(Number);
    const frameAR = tw / th;
    if (imgAR > frameAR) {
        const fh = frameAR / imgAR;
        const fy = where === 'top' ? 0 : where === 'bottom' ? 1 - fh : (1 - fh) / 2;
        return { fx: 0, fy, fw: 1 };
    }
    const fw = imgAR / frameAR;
    const fx = where === 'left' ? 0 : where === 'right' ? 1 - fw : (1 - fw) / 2;
    return { fx, fy: 0, fw };
}

/** A shape "a:b" in lowest terms (16:9 stays 16:9; 32:18 → 16:9). Exact sizes are multiples of these. */
export function shapeUnits(ratio: string): [number, number] {
    const [a, b] = ratio.split(':').map(Number);
    const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
    const g = gcd(a, b) || 1;
    return [a / g, b / g];
}

/** True when w×h is EXACTLY the shape (AD-F4: w*9 === h*16 for 16:9 — no "about"). */
export function isExactShape(w: number, h: number, ratio: string): boolean {
    const [a, b] = shapeUnits(ratio);
    return w * b === h * a;
}

/** The smallest size that is exactly `ratio` and at least minW × minH (grow only, never smaller). */
export function exactShapeSize(minW: number, minH: number, ratio: string): { width: number; height: number } {
    const [a, b] = shapeUnits(ratio);
    const k = Math.max(Math.ceil(minW / a - 1e-9), Math.ceil(minH / b - 1e-9), 1);
    return { width: a * k, height: b * k };
}

/** The biggest box inside w×h that is exactly `ratio`, centred (AD-F4: trim an engine's rounded answer —
 *  a crop at the same scale, never a stretch). An exact w×h comes back whole. */
export function exactCropBox(w: number, h: number, ratio: string): { x: number; y: number; width: number; height: number } {
    const [a, b] = shapeUnits(ratio);
    const k = Math.min(Math.floor(w / a), Math.floor(h / b));
    const width = a * k, height = b * k;
    return { x: Math.floor((w - width) / 2), y: Math.floor((h - height) / 2), width, height };
}

/** The shape of a w×h picture in plain words: the ratio only when it is EXACT (AD-F4), else the honest shape. */
export function shapeWords(w: number, h: number, ratio: string): string {
    if (isExactShape(w, h, ratio)) return ratio;
    return `not ${ratio} (about ${(w / h).toFixed(2)}:1)`;
}
