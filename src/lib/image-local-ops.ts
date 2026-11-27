/**
 * image-local-ops.ts — the editor's LOCAL tools (Crop, Adjust). Run in the browser on a canvas:
 * $0, instant, nothing leaves the machine. Each result becomes a new version like any AI tool.
 *
 * The pixel math is pure (no DOM) so it is unit-tested; the canvas wrappers below only do I/O.
 */

/** A crop rectangle in 0..1 of the image's width/height. */
export interface CropRect { x: number; y: number; w: number; h: number }

export const FULL_RECT: CropRect = { x: 0, y: 0, w: 1, h: 1 };

/** Aspect presets for the crop box. `ratio` = width / height in PIXELS; null = free; 'original' = the image's own. */
export const CROP_ASPECTS: Array<{ id: string; label: string; ratio: number | null | 'original' }> = [
    { id: 'free', label: 'Free', ratio: null },
    { id: 'original', label: 'Original', ratio: 'original' },
    { id: '16:9', label: '16:9', ratio: 16 / 9 },
    { id: '2.39:1', label: '2.39:1', ratio: 2.39 },
    { id: '4:3', label: '4:3', ratio: 4 / 3 },
    { id: '1:1', label: '1:1', ratio: 1 },
    { id: '4:5', label: '4:5', ratio: 4 / 5 },
    { id: '9:16', label: '9:16', ratio: 9 / 16 },
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The biggest centred rect of the given pixel aspect that fits the image. */
export function centeredRectForAspect(imgW: number, imgH: number, ratio: number | null): CropRect {
    if (!ratio || imgW <= 0 || imgH <= 0) return { ...FULL_RECT };
    const imgRatio = imgW / imgH;
    if (ratio >= imgRatio) {
        const h = imgRatio / ratio; // full width, shorter height
        return { x: 0, y: (1 - h) / 2, w: 1, h };
    }
    const w = ratio / imgRatio; // full height, narrower width
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
}

/** Keep a rect inside the image and at least `min` big. */
export function clampRect(r: CropRect, min = 0.03): CropRect {
    const w = Math.min(1, Math.max(min, r.w));
    const h = Math.min(1, Math.max(min, r.h));
    return { x: Math.min(1 - w, Math.max(0, r.x)), y: Math.min(1 - h, Math.max(0, r.y)), w, h };
}

/** Resize from a corner. `corner` is which corner is dragged; the opposite one stays put.
 *  `ratio` (pixel w/h) locks the shape; null = free. */
export function resizeFromCorner(
    start: CropRect, corner: 'nw' | 'ne' | 'sw' | 'se', dx: number, dy: number,
    imgW: number, imgH: number, ratio: number | null, min = 0.03,
): CropRect {
    const left = corner === 'nw' || corner === 'sw';
    const top = corner === 'nw' || corner === 'ne';
    const ax = left ? start.x + start.w : start.x;      // anchor (fixed corner)
    const ay = top ? start.y + start.h : start.y;
    let w = Math.max(min, start.w + (left ? -dx : dx));
    let h = Math.max(min, start.h + (top ? -dy : dy));
    // room available from the anchor toward the dragged side
    const maxW = left ? ax : 1 - ax;
    const maxH = top ? ay : 1 - ay;
    w = Math.min(w, maxW); h = Math.min(h, maxH);
    if (ratio) {
        const k = ratio * imgH / imgW; // normalised w / h for this pixel ratio
        // follow whichever side moved more, then fit both into the room available
        if (w / h > k) w = h * k; else h = w / k;
        if (w > maxW) { w = maxW; h = w / k; }
        if (h > maxH) { h = maxH; w = h * k; }
    }
    return { x: left ? ax - w : ax, y: top ? ay - h : ay, w, h };
}

/** Rect in whole source pixels (what the canvas actually copies). */
export function rectToPixels(r: CropRect, imgW: number, imgH: number) {
    const sx = Math.round(clamp01(r.x) * imgW);
    const sy = Math.round(clamp01(r.y) * imgH);
    const sw = Math.max(1, Math.min(imgW - sx, Math.round(r.w * imgW)));
    const sh = Math.max(1, Math.min(imgH - sy, Math.round(r.h * imgH)));
    return { sx, sy, sw, sh };
}

export const isFullRect = (r: CropRect) => r.x <= 0.0005 && r.y <= 0.0005 && r.w >= 0.999 && r.h >= 0.999;

// ─── Adjust ────────────────────────────────────────────────────────────────

/** Every slider is -100..100, 0 = unchanged. */
export interface Adjustments {
    exposure: number; contrast: number; highlights: number; shadows: number;
    saturation: number; warmth: number;
}
export const NO_ADJUST: Adjustments = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, warmth: 0 };
export const ADJUST_SLIDERS: Array<{ key: keyof Adjustments; label: string }> = [
    { key: 'exposure', label: 'Exposure' },
    { key: 'contrast', label: 'Contrast' },
    { key: 'highlights', label: 'Highlights' },
    { key: 'shadows', label: 'Shadows' },
    { key: 'saturation', label: 'Saturation' },
    { key: 'warmth', label: 'Warmth' },
];
export const isNoAdjust = (a: Adjustments) => (Object.keys(NO_ADJUST) as Array<keyof Adjustments>).every(k => !a[k]);

/** Apply adjustments IN PLACE to RGBA pixels. Alpha is untouched. */
export function applyAdjustments(px: Uint8ClampedArray, a: Adjustments): void {
    if (isNoAdjust(a)) return;
    const expo = Math.pow(2, a.exposure / 100);        // ±1 stop
    const con = Math.max(0, 1 + a.contrast / 100);      // 0..2 around mid-grey
    const sat = Math.max(0, 1 + a.saturation / 100);    // 0 = greyscale .. 2
    const hi = a.highlights / 100 * 0.35;
    const sh = a.shadows / 100 * 0.35;
    const warm = a.warmth / 100 * 0.08;
    for (let i = 0; i < px.length; i += 4) {
        let r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
        r *= expo; g *= expo; b *= expo;
        r = (r - 0.5) * con + 0.5; g = (g - 0.5) * con + 0.5; b = (b - 0.5) * con + 0.5;
        if (hi || sh) {
            const L = Math.min(1, Math.max(0, 0.2126 * r + 0.7152 * g + 0.0722 * b));
            const lift = hi * L * L + sh * (1 - L) * (1 - L);
            r += lift; g += lift; b += lift;
        }
        if (sat !== 1) {
            const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            r = L + (r - L) * sat; g = L + (g - L) * sat; b = L + (b - L) * sat;
        }
        if (warm) { r += warm; b -= warm; }
        px[i] = r * 255; px[i + 1] = g * 255; px[i + 2] = b * 255; // Uint8ClampedArray clamps + rounds
    }
}

// ─── Canvas I/O (browser only) ─────────────────────────────────────────────

export function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("couldn't read this image"));
        img.src = url;
    });
}

function canvasToDataUrl(c: HTMLCanvasElement): string {
    const url = c.toDataURL('image/png');
    if (!url.startsWith('data:image/png')) throw new Error('the browser could not encode the result');
    return url;
}

/** Crop (and optionally turn 90° steps) → PNG data URL at full resolution. */
export async function cropImage(url: string, rect: CropRect, quarterTurns = 0): Promise<{ url: string; w: number; h: number }> {
    const img = await loadImage(url);
    const { sx, sy, sw, sh } = rectToPixels(rect, img.naturalWidth, img.naturalHeight);
    const turns = ((quarterTurns % 4) + 4) % 4;
    const swap = turns % 2 === 1;
    const c = document.createElement('canvas');
    c.width = swap ? sh : sw; c.height = swap ? sw : sh;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('no canvas available');
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(turns * Math.PI / 2);
    ctx.drawImage(img, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
    return { url: canvasToDataUrl(c), w: c.width, h: c.height };
}

/** Full-resolution adjust → PNG data URL. */
export async function adjustImage(url: string, a: Adjustments): Promise<string> {
    const img = await loadImage(url);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no canvas available');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    applyAdjustments(data.data, a);
    ctx.putImageData(data, 0, 0);
    return canvasToDataUrl(c);
}
