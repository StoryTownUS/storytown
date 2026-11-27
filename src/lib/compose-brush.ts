/**
 * compose-brush.ts — the ONE brush engine for the image editor (Compose step 3). PURE maths +
 * thin canvas painters; no React.
 *
 * Used by:
 *  - the Inpaint mask brush (ImageEditLightbox `startDraw`): `maskCompositeOp` picks the
 *    eraser/brush composite, exactly as before (eraser = destination-out, brush = source-over).
 *  - the Compose Layers brushes (Eraser / Restore / Blur) on a layer's MASK at real picture pixels.
 *
 * Maths ported from ~/StoryTown/mockups/layers-tpl.html `dab()`:
 *   r = size/2 · inner = r·(1 − softness) · alpha = strength · radial gradient inner→r fades to 0.
 *   Eraser = destination-out, Restore = source-over (white), Blur = clip circle + ctx.filter blur.
 */

export type BrushPresetId = 'hard' | 'soft' | 'airbrush';
export type MaskBrushTool = 'eraser' | 'restore';
/** Picture brushes change the layer's PICTURE pixels (not its mask). Clone = Job 13. */
export type PictureBrushTool = 'blur' | 'clone';
export type ComposeBrushTool = MaskBrushTool | PictureBrushTool;

export interface BrushPreset {
    id: BrushPresetId;
    label: string;
    /** 0–100: how much of the radius fades out (0 = hard edge). */
    softness: number;
    /** 0–100: opacity of one dab at its centre. */
    strength: number;
    /** 0–1: build-up per dab (airbrush lays paint down slowly). */
    flow: number;
    /** Distance between dabs, as a fraction of the brush SIZE. */
    spacing: number;
}

export const BRUSH_PRESETS: Record<BrushPresetId, BrushPreset> = {
    hard: { id: 'hard', label: 'Hard', softness: 0, strength: 100, flow: 1, spacing: 0.15 },
    soft: { id: 'soft', label: 'Soft', softness: 60, strength: 100, flow: 1, spacing: 0.15 },
    airbrush: { id: 'airbrush', label: 'Airbrush', softness: 100, strength: 25, flow: 0.25, spacing: 0.08 },
};
export const BRUSH_PRESET_ORDER: BrushPresetId[] = ['hard', 'soft', 'airbrush'];

/** Number limits for the panel's drag-numbers (same as the mockup). */
export const BRUSH_LIMITS = {
    size: [4, 300] as const,
    softness: [0, 100] as const,
    strength: [1, 100] as const,
};

export interface BrushSettings {
    /** Brush diameter in REAL picture pixels. */
    size: number;
    softness: number;
    strength: number;
    flow: number;
    spacing: number;
}

/** Everything one dab needs, already in picture pixels / 0–1 units. */
export interface StrokeParams {
    radius: number;
    /** Radius of the fully-opaque core. */
    inner: number;
    /** Per-dab opacity at the core, 0–1 (strength × flow). */
    alpha: number;
    /** Pixels between dabs along a stroke (≥ 1). */
    spacingPx: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function clampBrush(key: keyof typeof BRUSH_LIMITS, v: number): number {
    const [lo, hi] = BRUSH_LIMITS[key];
    if (!Number.isFinite(v)) throw new Error(`Brush ${key} must be a number (got ${String(v)}).`);
    return Math.round(clamp(v, lo, hi));
}

/** Preset → full settings at a given size (picking a preset keeps the size). */
export function presetSettings(id: BrushPresetId, size: number): BrushSettings {
    const p = BRUSH_PRESETS[id];
    if (!p) throw new Error(`Unknown brush preset "${String(id)}".`);
    return { size: clampBrush('size', size), softness: p.softness, strength: p.strength, flow: p.flow, spacing: p.spacing };
}

/** Which preset (if any) the current numbers match — the panel lights that word. */
export function matchPreset(s: Pick<BrushSettings, 'softness' | 'strength'>): BrushPresetId | null {
    for (const id of BRUSH_PRESET_ORDER) {
        const p = BRUSH_PRESETS[id];
        if (p.softness === s.softness && p.strength === s.strength) return id;
    }
    return null;
}

export function strokeParams(s: BrushSettings): StrokeParams {
    if (!(s.size > 0)) throw new Error(`Brush size must be above 0 (got ${s.size}).`);
    const radius = s.size / 2;
    const inner = radius * (1 - clamp(s.softness, 0, 100) / 100);
    const alpha = (clamp(s.strength, 0, 100) / 100) * clamp(s.flow, 0, 1);
    const spacingPx = Math.max(1, s.size * s.spacing);
    return { radius, inner, alpha, spacingPx };
}

/**
 * Dab centres from `from` to `to`, `spacingPx` apart. `carry` = leftover distance from the
 * previous segment so a slow drag doesn't pile dabs up. Returns the dabs and the new carry.
 */
export function strokeDabs(
    from: { x: number; y: number }, to: { x: number; y: number }, spacingPx: number, carry = 0,
): { dabs: { x: number; y: number }[]; carry: number } {
    if (!(spacingPx > 0)) throw new Error(`Brush spacing must be above 0 (got ${spacingPx}).`);
    const dx = to.x - from.x, dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    const dabs: { x: number; y: number }[] = [];
    let d = spacingPx - carry;
    while (d <= len) {
        const t = len === 0 ? 0 : d / len;
        dabs.push({ x: from.x + dx * t, y: from.y + dy * t });
        d += spacingPx;
    }
    return { dabs, carry: len - (d - spacingPx) };
}

/** Coverage 0–1 of one dab at `dist` from its centre (1 inside the core, linear fade to the rim). */
export function dabAlpha(dist: number, p: StrokeParams): number {
    if (dist >= p.radius) return 0;
    if (dist <= p.inner) return p.alpha;
    return p.alpha * (1 - (dist - p.inner) / (p.radius - p.inner));
}

/** The Inpaint mask brush and the Compose mask brushes share this: erase = cut, otherwise paint. */
export function maskCompositeOp(tool: MaskBrushTool): GlobalCompositeOperation {
    return tool === 'eraser' ? 'destination-out' : 'source-over';
}

// ── Pure pixel version (tests + exact reference for the canvas painter) ──

export interface MaskPixels { width: number; height: number; data: Uint8ClampedArray }

/** A fully-kept mask (white, opaque) — a fresh layer shows everything. */
export function fullMask(width: number, height: number): MaskPixels {
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    return { width, height, data };
}

/**
 * Applies one dab to the mask's alpha, the way the canvas composite does:
 *  eraser  (destination-out): a' = a · (1 − k)
 *  restore (source-over white): a' = a + (255 − a) · k
 */
export function applyMaskDab(mask: MaskPixels, cx: number, cy: number, p: StrokeParams, tool: MaskBrushTool): void {
    const x0 = Math.max(0, Math.floor(cx - p.radius)), x1 = Math.min(mask.width - 1, Math.ceil(cx + p.radius));
    const y0 = Math.max(0, Math.floor(cy - p.radius)), y1 = Math.min(mask.height - 1, Math.ceil(cy + p.radius));
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            const k = dabAlpha(Math.hypot(x + 0.5 - cx, y + 0.5 - cy), p);
            if (k <= 0) continue;
            const i = (y * mask.width + x) * 4;
            if (tool === 'eraser') {
                mask.data[i + 3] = Math.round(mask.data[i + 3] * (1 - k));
            } else {
                mask.data[i] = mask.data[i + 1] = mask.data[i + 2] = 255;
                mask.data[i + 3] = Math.round(mask.data[i + 3] + (255 - mask.data[i + 3]) * k);
            }
        }
    }
}

// ── Clone brush (Job 13) — same dabs / falloff / presets, copies pixels from a source offset ──

/** RGBA picture pixels. */
export interface PicturePixels { width: number; height: number; data: Uint8ClampedArray }

/** Offset from the stroke start to the Alt+click source point (picture px): source pixel = target + offset. */
export function cloneOffset(source: { x: number; y: number }, start: { x: number; y: number }): { dx: number; dy: number } {
    if (![source.x, source.y, start.x, start.y].every(Number.isFinite)) throw new Error('Clone: the source point or the stroke is off the picture.');
    return { dx: Math.round(source.x - start.x), dy: Math.round(source.y - start.y) };
}

/**
 * One Clone dab, pure (tests + exact reference for `paintCloneDab`): every pixel inside the dab takes the
 * `src` pixel at (x + dx, y + dy), mixed in by the dab's coverage k (same `dabAlpha` as every brush):
 *   dst' = dst + (src − dst) · k   (all 4 channels). Source pixels off the picture are skipped.
 * `src` is the layer's picture as it was when the stroke began (no smearing what was just cloned).
 */
export function applyCloneDab(dst: PicturePixels, src: PicturePixels, cx: number, cy: number, off: { dx: number; dy: number }, p: StrokeParams): void {
    const x0 = Math.max(0, Math.floor(cx - p.radius)), x1 = Math.min(dst.width - 1, Math.ceil(cx + p.radius));
    const y0 = Math.max(0, Math.floor(cy - p.radius)), y1 = Math.min(dst.height - 1, Math.ceil(cy + p.radius));
    for (let y = y0; y <= y1; y++) {
        const sy = y + off.dy;
        if (sy < 0 || sy >= src.height) continue;
        for (let x = x0; x <= x1; x++) {
            const sx = x + off.dx;
            if (sx < 0 || sx >= src.width) continue;
            const k = dabAlpha(Math.hypot(x + 0.5 - cx, y + 0.5 - cy), p);
            if (k <= 0) continue;
            const i = (y * dst.width + x) * 4, j = (sy * src.width + sx) * 4;
            for (let c = 0; c < 4; c++) dst.data[i + c] = Math.round(dst.data[i + c] + (src.data[j + c] - dst.data[i + c]) * k);
        }
    }
}

// ── Canvas painters (real picture pixels) ──

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** One Eraser / Restore dab on a layer MASK canvas (white = keep). */
export function paintMaskDab(ctx: Ctx2D, cx: number, cy: number, p: StrokeParams, tool: MaskBrushTool): void {
    const g = ctx.createRadialGradient(cx, cy, p.inner, cx, cy, p.radius);
    g.addColorStop(0, `rgba(255,255,255,${p.alpha})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.globalCompositeOperation = maskCompositeOp(tool);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, p.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

/** Blur radius (px) the Blur brush applies at a given strength. */
export function blurPxFor(p: StrokeParams): number {
    return Math.max(1, Math.round(2 + 10 * p.alpha));
}

/** True when this 2D context honours `ctx.filter` (Safari < 18 silently ignores it). */
export function supportsCtxFilter(ctx: Ctx2D): boolean {
    if (!('filter' in ctx)) return false;
    const prev = ctx.filter;
    ctx.filter = 'blur(1px)';
    const ok = ctx.filter === 'blur(1px)';
    ctx.filter = prev;
    return ok;
}

/**
 * One Blur dab: re-draws `source` blurred, clipped to the brush circle, onto the layer's picture
 * canvas. Throws a plain error when the browser can't blur a canvas — never a silent no-op.
 */
export function paintBlurDab(ctx: Ctx2D, source: CanvasImageSource, cx: number, cy: number, p: StrokeParams): void {
    if (!supportsCtxFilter(ctx)) {
        throw new Error('This browser can’t blur inside a canvas, so the Blur brush can’t work here. Try Chrome, Edge or Firefox.');
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, p.radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalAlpha = Math.max(0.05, p.alpha);
    ctx.filter = `blur(${blurPxFor(p)}px)`;
    ctx.drawImage(source, 0, 0);
    ctx.restore();
}

/**
 * One Clone dab on a layer's PICTURE canvas: `source` (the picture at stroke start) shifted by the offset,
 * cut to the dab's soft circle (radial gradient, destination-in on a small `scratch` canvas), drawn on.
 * Same falloff as `applyCloneDab` / every other brush (equal to it for opaque pixels; the canvas
 * blends see-through source pixels source-over).
 */
export function paintCloneDab(
    ctx: Ctx2D, source: CanvasImageSource, scratch: HTMLCanvasElement | OffscreenCanvas,
    cx: number, cy: number, off: { dx: number; dy: number }, p: StrokeParams,
): void {
    const d = Math.ceil(p.radius * 2) + 2;
    if (scratch.width !== d) scratch.width = d;
    if (scratch.height !== d) scratch.height = d;
    const s = scratch.getContext('2d') as Ctx2D | null;
    if (!s) throw new Error('Clone: could not get a 2D canvas context.');
    const ox = Math.round(cx) - d / 2, oy = Math.round(cy) - d / 2;
    const lx = cx - ox, ly = cy - oy;
    s.save();
    s.clearRect(0, 0, d, d);
    s.globalCompositeOperation = 'source-over';
    s.drawImage(source, -(ox + off.dx), -(oy + off.dy));
    const g = s.createRadialGradient(lx, ly, p.inner, lx, ly, p.radius);
    g.addColorStop(0, `rgba(0,0,0,${p.alpha})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    s.globalCompositeOperation = 'destination-in';
    s.fillStyle = g;
    s.fillRect(0, 0, d, d);
    s.restore();
    ctx.drawImage(scratch, ox, oy);
}

/** Maps a pointer on an `object-fit: contain` canvas box to REAL picture pixels. */
export function clientToPicture(
    clientX: number, clientY: number,
    box: { left: number; top: number; width: number; height: number },
    picW: number, picH: number,
): { x: number; y: number } {
    const s = Math.min(box.width / picW, box.height / picH);
    const ox = box.left + (box.width - picW * s) / 2, oy = box.top + (box.height - picH * s) / 2;
    return { x: (clientX - ox) / s, y: (clientY - oy) / s };
}

// ── One dab, any tool (Job 20) — the hand brush (ComposeLayers) AND the AD `brush` step both paint through these ──

/** What a dab paints on. Getters are lazy: the base picture has no mask, the mask tools never touch the picture. */
export interface BrushDabTarget {
    pic: () => Ctx2D;
    mask: () => Ctx2D;
    /** The layer's picture as it was when the stroke began (Blur / Clone read from it). */
    srcSnap?: CanvasImageSource;
    /** Small scratch canvas for Clone. */
    scratch?: HTMLCanvasElement | OffscreenCanvas;
    /** Clone offset (source = target + offset). */
    off?: { dx: number; dy: number };
}

/** THE per-dab dispatch on canvases: Eraser/Restore → mask, Blur/Clone → picture. */
export function paintBrushDab(tool: ComposeBrushTool, t: BrushDabTarget, pt: { x: number; y: number }, p: StrokeParams): void {
    if (tool === 'blur') {
        if (!t.srcSnap) throw new Error('Blur: no snapshot of the picture to blur from.');
        paintBlurDab(t.pic(), t.srcSnap, pt.x, pt.y, p);
    } else if (tool === 'clone') {
        if (!t.srcSnap || !t.scratch || !t.off) throw new Error('Clone: pick where to copy from first.');
        paintCloneDab(t.pic(), t.srcSnap, t.scratch, pt.x, pt.y, t.off, p);
    } else {
        paintMaskDab(t.mask(), pt.x, pt.y, p, tool);
    }
}

/**
 * Pure twin of `paintBrushDab` (tests + node): Eraser/Restore → `applyMaskDab`, Clone → `applyCloneDab`.
 * Blur needs a real canvas filter, so it throws here instead of faking a blur.
 */
export function applyBrushDab(
    tool: ComposeBrushTool,
    t: { pic: PicturePixels; mask?: MaskPixels; src?: PicturePixels; off?: { dx: number; dy: number } },
    pt: { x: number; y: number }, p: StrokeParams,
): void {
    if (tool === 'blur') throw new Error('Blur needs a browser canvas.');
    if (tool === 'clone') {
        if (!t.src || !t.off) throw new Error('Clone: pick where to copy from first.');
        applyCloneDab(t.pic, t.src, pt.x, pt.y, t.off, p);
        return;
    }
    if (!t.mask) throw new Error('This layer has no mask to paint on.');
    applyMaskDab(t.mask, pt.x, pt.y, p, tool);
}

/**
 * A stroke path → its dabs, exactly as a hand stroke lays them: one dab where the pointer goes down, then
 * `strokeDabs` along each move with the carry kept (same spacing as the Layers panel).
 */
export function pathDabs(path: { x: number; y: number }[], spacingPx: number): { x: number; y: number }[] {
    if (path.length === 0) return [];
    const out = [path[0]];
    let carry = 0;
    for (let i = 1; i < path.length; i++) {
        const r = strokeDabs(path[i - 1], path[i], spacingPx, carry);
        out.push(...r.dabs);
        carry = r.carry;
    }
    return out;
}

/** Most dabs one AD area fill may lay (a tiny brush over a huge box would hang the tab). */
export const MAX_AREA_DABS = 60000;

/**
 * The AD's "paint this box": ONE serpentine stroke covering the rect (picture/layer pixels), rows half a radius
 * apart, every dab centre kept a full radius inside so NOTHING outside the box is touched (the corners get the
 * brush's round edge). Throws on an empty box or a brush bigger than the box (the caller shrinks it first).
 */
export function areaStrokePath(r: { x: number; y: number; w: number; h: number }, size: number): { x: number; y: number }[] {
    if (!(r.w > 0 && r.h > 0)) throw new Error('The area is empty.');
    if (!(size > 0) || size > Math.min(r.w, r.h) + 1e-9) throw new Error(`A ${size}px brush doesn't fit a ${Math.round(r.w)}×${Math.round(r.h)} area.`);
    const rad = size / 2;
    const xa = r.x + rad, xb = r.x + r.w - rad;
    const ya = r.y + rad, yb = r.y + r.h - rad;
    const step = Math.max(1, rad / 2);
    const rows: number[] = [];
    for (let y = ya; y <= yb + 1e-9; y += step) rows.push(y);
    if (rows.length === 0 || rows[rows.length - 1] < yb - 1e-9) rows.push(yb);
    const path: { x: number; y: number }[] = [];
    rows.forEach((y, i) => {
        const [a, b] = i % 2 === 0 ? [xa, xb] : [xb, xa];
        path.push({ x: a, y }, { x: b, y });
    });
    return path;
}
