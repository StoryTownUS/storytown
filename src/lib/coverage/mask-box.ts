/* ═══════════════════════════════════════════════════════════════
   The AD's "draw the section" — pure maths (owner 2026-10-30: "if it is a target section of the image it is
   not a redo, it is an edit… a different tool, and he needs to draw the section he wants the changes in").

   The picture check (the AD's eye) names WHERE a problem is as a box in fractions of the picture
   [left, top, right, bottom], 0–1. The APP — not the AI — turns that box into the same mask the Image
   Editor's brush makes (WHITE = change, BLACK = keep), at the picture's exact pixel size, and sends it to
   the same Inpaint door. Pure: no DOM, no store — the canvas step lives in location-side-actions.
   ═══════════════════════════════════════════════════════════════ */

export interface MaskBox { left: number; top: number; right: number; bottom: number }

/** A little room around the piece so the fill blends in (fraction of the picture). */
export const BOX_PAD = 0.04;
/** Never a speck: the smallest box side, as a fraction of the picture. */
export const BOX_MIN = 0.08;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Read a box the eye (or the AD) gave — [l,t,r,b], {left,top,right,bottom} or "l,t,r,b"; fractions 0–1, or
 * 0–100 (percent) / 0–1000 (some models' grid). Sorted, padded, clamped to the picture, grown to BOX_MIN.
 * Unreadable / zero-area / whole-picture → null (then it is NOT a section edit — a full redo, asked as such).
 */
export function parseBox(v: unknown): MaskBox | null {
    let n: number[] | null = null;
    if (Array.isArray(v)) n = v.map(Number);
    else if (typeof v === 'string') n = v.split(/[\s,;]+/).filter(Boolean).map(Number);
    else if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        n = [o.left, o.top, o.right, o.bottom].map(Number);
    }
    if (!n || n.length !== 4 || n.some((x) => !Number.isFinite(x) || x < 0)) return null;
    const max = Math.max(...n);
    const scale = max <= 1 ? 1 : max <= 100 ? 100 : max <= 1000 ? 1000 : 0;
    if (!scale) return null;
    let [l, t, r, b] = n.map((x) => x / scale);
    [l, r] = [Math.min(l, r), Math.max(l, r)];
    [t, b] = [Math.min(t, b), Math.max(t, b)];
    if (r - l <= 0 || b - t <= 0) return null;
    l = clamp01(l - BOX_PAD); t = clamp01(t - BOX_PAD); r = clamp01(r + BOX_PAD); b = clamp01(b + BOX_PAD);
    const grow = (a: number, z: number): [number, number] => {
        if (z - a >= BOX_MIN) return [a, z];
        const mid = (a + z) / 2;
        const z2 = Math.min(1, clamp01(mid - BOX_MIN / 2) + BOX_MIN);
        return [Math.max(0, z2 - BOX_MIN), z2];
    };
    [l, r] = grow(l, r); [t, b] = grow(t, b);
    // Most of the picture → that is a redo, not a section edit.
    if ((r - l) * (b - t) > 0.8) return null;
    const q = (x: number) => Math.round(x * 1000) / 1000;
    return { left: q(l), top: q(t), right: q(r), bottom: q(b) };
}

/** Several problems on one wall → ONE box around them all (one edit, one picture). */
export function unionBoxes(boxes: Array<MaskBox | null | undefined>): MaskBox | null {
    const bs = boxes.filter((b): b is MaskBox => !!b);
    if (!bs.length) return null;
    const u = { left: Math.min(...bs.map((b) => b.left)), top: Math.min(...bs.map((b) => b.top)), right: Math.max(...bs.map((b) => b.right)), bottom: Math.max(...bs.map((b) => b.bottom)) };
    return (u.right - u.left) * (u.bottom - u.top) > 0.8 ? null : u;
}

/** The box in the picture's pixels (whole pixels, inside the picture). */
export function boxToPixels(box: MaskBox, w: number, h: number): { x: number; y: number; w: number; h: number } {
    const x = Math.floor(box.left * w), y = Math.floor(box.top * h);
    return { x, y, w: Math.max(1, Math.ceil(box.right * w) - x), h: Math.max(1, Math.ceil(box.bottom * h) - y) };
}

/** Plain words for where the box is — what the director reads ("the top right"). */
export function boxWords(box: MaskBox): string {
    const cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2;
    const v = cy < 0.36 ? 'top' : cy > 0.64 ? 'bottom' : 'middle';
    const hz = cx < 0.36 ? 'left' : cx > 0.64 ? 'right' : 'centre';
    const where = v === 'middle' && hz === 'centre' ? 'the centre' : v === 'middle' ? `the ${hz}` : hz === 'centre' ? `the ${v}` : `the ${v} ${hz}`;
    const pct = Math.round((box.right - box.left) * (box.bottom - box.top) * 100);
    return `${where} (about ${pct}% of the picture)`;
}

/** The engine for a section edit: the image tool's own Inpaint pick when it takes a mask, else the first one that does. */
export function maskEngine<T extends { supportsMask: boolean }>(options: T[], picked: T | undefined): T | undefined {
    return picked?.supportsMask ? picked : options.find((o) => o.supportsMask);
}

/** The picture's shape as the nearest ratio the picture models take (same snap as the Image Editor's area edit). */
export function snapRatio(w: number, h: number): string {
    const r = w / h;
    const opts: Array<[string, number]> = [['16:9', 16 / 9], ['9:16', 9 / 16], ['1:1', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['21:9', 21 / 9], ['3:2', 1.5], ['2:3', 2 / 3]];
    return opts.reduce((best, o) => (Math.abs(o[1] - r) < Math.abs(best[1] - r) ? o : best))[0];
}
