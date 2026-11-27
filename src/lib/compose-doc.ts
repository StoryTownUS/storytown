/**
 * compose-doc.ts — the Compose layer document (job 7, build step 2). PURE: no React, no UI.
 *
 * A ComposeDoc is a base picture plus a stack of layers drawn on top of it, at the base
 * picture's REAL pixel size. Every op works by layer **id** (never array index) and returns
 * a NEW doc, so the UI can keep old docs as undo steps.
 *
 * Durable: the doc is saved as a JSON blob through `putMediaToBin` (the Bin chokepoint) under a
 * `compose-doc:{docId}:{stamp}` MediaKey. Pictures inside the doc are MediaKeys only — a
 * `blob:` / `data:` / object URL is refused on every write and on load (vanishing-image law).
 *
 * Maths ported from ~/StoryTown/mockups/layers-tpl.html (mask = destination-in, layer blur =
 * ctx.filter, transform = translate→rotate→scale around the layer centre). Corner pin
 * (`transform.corners`, exact homography, step 4) REPLACES x/y/scale/rotate while set; flips still
 * mirror the picture inside the pin. Drawn through compose-homography (WebGL, else a fine 2D mesh).
 */
import { putMediaToBin } from './bin-media';
import { getMedia } from './media-store';
import { channelStats, clampColorMatch, colorMatchPixels, type ChannelStats } from './compose-color-match';
import { applyHomography, drawWarpedMesh, invertHomography, solveHomography, sourceQuad, warpWebGL, type MeshCtx } from './compose-homography';

// ── Types ─────────────────────────────────────────────────────────────

export interface ComposePoint { x: number; y: number }

export interface ComposeTransform {
    /** Offset of the layer centre from the document centre, in document pixels. */
    x: number;
    y: number;
    /** 1 = the layer's own pixel size. */
    scale: number;
    /** Degrees, clockwise. */
    rotate: number;
    flipX: boolean;
    flipY: boolean;
    /** Exact corner pin (homography), document pixels, order TL, TR, BR, BL. While set it replaces x/y/scale/rotate. */
    corners?: [ComposePoint, ComposePoint, ComposePoint, ComposePoint];
}

export interface ComposeLayer {
    id: string;
    name: string;
    mediaKey: string;
    /** Alpha mask (white/opaque = keep). Same pixel size as the layer picture. */
    maskMediaKey?: string;
    transform: ComposeTransform;
    /** 0–1 */
    opacity: number;
    /** Gaussian blur radius, px. */
    blur: number;
    visible: boolean;
    /** Job 13 — "Match colour to the picture" strength 0–100 (absent = off). Applied at flatten, pixels untouched. */
    colorMatch?: number;
}

export interface ComposeDoc {
    id: string;
    baseMediaKey: string;
    /** The base picture's REAL pixel size. Flatten never downscales. */
    width: number;
    height: number;
    /** Bottom → top draw order. */
    layers: ComposeLayer[];
}

export type MoveTo = 'up' | 'down' | 'top' | 'bottom';

export const COMPOSE_DOC_KEY_PREFIX = 'compose-doc:';
export const composeDocKey = (docId: string, stamp: number = Date.now()) =>
    `${COMPOSE_DOC_KEY_PREFIX}${docId}:${stamp}`;

export const IDENTITY_TRANSFORM: ComposeTransform = {
    x: 0, y: 0, scale: 1, rotate: 0, flipX: false, flipY: false,
};

// ── Guards ────────────────────────────────────────────────────────────

/** A picture reference must be a durable MediaKey, never a browser-session URL. */
export function assertDurableKey(key: unknown, what: string): asserts key is string {
    if (typeof key !== 'string' || key.trim() === '') {
        throw new Error(`Compose: ${what} must be a non-empty MediaKey string.`);
    }
    if (/^(blob:|data:|https?:|file:)/i.test(key.trim())) {
        throw new Error(`Compose: ${what} is a URL ("${key.slice(0, 40)}…"), not a MediaKey — save it to the Bin first (putMediaToBin) and pass the key.`);
    }
}

function findIndex(doc: ComposeDoc, id: string): number {
    const i = doc.layers.findIndex(l => l.id === id);
    if (i < 0) throw new Error(`Compose: no layer with id "${id}".`);
    return i;
}

function patchLayer(doc: ComposeDoc, id: string, patch: (l: ComposeLayer) => ComposeLayer): ComposeDoc {
    const i = findIndex(doc, id);
    const layers = doc.layers.slice();
    layers[i] = patch(layers[i]);
    return { ...doc, layers };
}

const finite = (n: unknown, what: string): number => {
    if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`Compose: ${what} must be a finite number (got ${String(n)}).`);
    return n;
};

// ── Construction ──────────────────────────────────────────────────────

let _seq = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(++_seq).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function createComposeDoc(baseMediaKey: string, width: number, height: number, id: string = uid('cdoc')): ComposeDoc {
    assertDurableKey(baseMediaKey, 'base picture');
    if (!(Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0)) {
        throw new Error(`Compose: base size must be whole positive pixels (got ${width}×${height}).`);
    }
    return { id, baseMediaKey, width, height, layers: [] };
}

export type NewLayer = Pick<ComposeLayer, 'mediaKey'> & Partial<Omit<ComposeLayer, 'mediaKey' | 'transform'>> & {
    transform?: Partial<ComposeTransform>;
};

/** Adds a layer on TOP of the stack. */
export function addLayer(doc: ComposeDoc, input: NewLayer): ComposeDoc {
    assertDurableKey(input.mediaKey, 'layer picture');
    if (input.maskMediaKey !== undefined) assertDurableKey(input.maskMediaKey, 'layer mask');
    const id = input.id ?? uid('clayer');
    if (doc.layers.some(l => l.id === id)) throw new Error(`Compose: a layer with id "${id}" already exists.`);
    const layer: ComposeLayer = {
        id,
        name: input.name ?? `Layer ${doc.layers.length + 1}`,
        mediaKey: input.mediaKey,
        ...(input.maskMediaKey ? { maskMediaKey: input.maskMediaKey } : {}),
        transform: { ...IDENTITY_TRANSFORM, ...(input.transform ?? {}) },
        opacity: clamp01(input.opacity ?? 1),
        blur: Math.max(0, input.blur ?? 0),
        visible: input.visible ?? true,
    };
    return { ...doc, layers: [...doc.layers, layer] };
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, finite(n, 'opacity')));

// ── Ops (by id, new doc each time) ────────────────────────────────────

export function removeLayer(doc: ComposeDoc, id: string): ComposeDoc {
    findIndex(doc, id);
    return { ...doc, layers: doc.layers.filter(l => l.id !== id) };
}

export function renameLayer(doc: ComposeDoc, id: string, name: string): ComposeDoc {
    return patchLayer(doc, id, l => ({ ...l, name }));
}

export function setVisible(doc: ComposeDoc, id: string, visible: boolean): ComposeDoc {
    return patchLayer(doc, id, l => ({ ...l, visible }));
}

export function setOpacity(doc: ComposeDoc, id: string, opacity: number): ComposeDoc {
    return patchLayer(doc, id, l => ({ ...l, opacity: clamp01(opacity) }));
}

export function setBlur(doc: ComposeDoc, id: string, blur: number): ComposeDoc {
    return patchLayer(doc, id, l => ({ ...l, blur: Math.max(0, finite(blur, 'blur')) }));
}

/** Job 13 — colour match strength 0–100; 0 turns it off (the key is dropped). */
export function setColorMatch(doc: ComposeDoc, id: string, strength: number): ComposeDoc {
    const v = clampColorMatch(strength);
    return patchLayer(doc, id, l => {
        const { colorMatch: _old, ...rest } = l;
        return v > 0 ? { ...rest, colorMatch: v } : rest;
    });
}

export function setMask(doc: ComposeDoc, id: string, maskMediaKey: string | undefined): ComposeDoc {
    if (maskMediaKey !== undefined) assertDurableKey(maskMediaKey, 'layer mask');
    return patchLayer(doc, id, l => {
        const { maskMediaKey: _old, ...rest } = l;
        return maskMediaKey ? { ...rest, maskMediaKey } : rest;
    });
}

/** Merges a partial transform. Pass `corners: undefined` to clear the corner pin. */
export function setTransform(doc: ComposeDoc, id: string, patch: Partial<ComposeTransform>): ComposeDoc {
    return patchLayer(doc, id, l => {
        const t: ComposeTransform = { ...l.transform, ...patch };
        if ('corners' in patch && patch.corners === undefined) delete t.corners;
        if (t.corners) t.corners = t.corners.map(p => ({ x: p.x, y: p.y })) as ComposeTransform['corners'];
        return { ...l, transform: t };
    });
}

/** 'up' = one step toward the top (drawn later). */
export function moveLayer(doc: ComposeDoc, id: string, to: MoveTo): ComposeDoc {
    const i = findIndex(doc, id);
    const layers = doc.layers.slice();
    const [layer] = layers.splice(i, 1);
    const last = layers.length; // insertion slot for "top"
    const at = to === 'top' ? last
        : to === 'bottom' ? 0
            : to === 'up' ? Math.min(last, i + 1)
                : to === 'down' ? Math.max(0, i - 1)
                    : (() => { throw new Error(`Compose: unknown move "${String(to)}".`); })();
    layers.splice(at, 0, layer);
    return { ...doc, layers };
}

// ── Transform ops (step 4) ────────────────────────────────────────────

export type Corners = NonNullable<ComposeTransform['corners']>;

/** Where a w×h layer's corners (TL, TR, BR, BL) sit in the document under x/y/scale/rotate (or its pin). */
export function transformCorners(t: ComposeTransform, w: number, h: number, docW: number, docH: number): Corners {
    if (t.corners) return t.corners.map(p => ({ x: p.x, y: p.y })) as Corners;
    const cx = docW / 2 + t.x, cy = docH / 2 + t.y;
    const r = (t.rotate * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
    const hw = (w / 2) * t.scale, hh = (h / 2) * t.scale;
    return ([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]] as const)
        .map(([lx, ly]) => ({ x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos })) as Corners;
}

/** Normalises degrees to (-180, 180]. */
export const normDeg = (d: number) => { const r = ((finite(d, 'rotate') % 360) + 360) % 360; return r > 180 ? r - 360 : r; };

/** Puts the layer centre at (x, y) from the document centre. A pinned layer shifts all 4 corners together. */
export function moveLayerTo(doc: ComposeDoc, id: string, x: number, y: number): ComposeDoc {
    finite(x, 'x'); finite(y, 'y');
    const l = getLayer(doc, id);
    if (l.transform.corners) {
        const c = l.transform.corners;
        const cx = (c[0].x + c[1].x + c[2].x + c[3].x) / 4 - doc.width / 2;
        const cy = (c[0].y + c[1].y + c[2].y + c[3].y) / 4 - doc.height / 2;
        return setTransform(doc, id, { corners: c.map(p => ({ x: p.x + x - cx, y: p.y + y - cy })) as Corners });
    }
    return setTransform(doc, id, { x, y });
}

export function scaleLayer(doc: ComposeDoc, id: string, scale: number): ComposeDoc {
    if (!(finite(scale, 'scale') > 0)) throw new Error(`Compose: scale must be above 0 (got ${scale}).`);
    return setTransform(doc, id, { scale });
}

export function rotateLayer(doc: ComposeDoc, id: string, degrees: number): ComposeDoc {
    return setTransform(doc, id, { rotate: normDeg(degrees) });
}

/** Mirrors the layer left↔right ('x') or top↔bottom ('y'). */
export function flipLayer(doc: ComposeDoc, id: string, axis: 'x' | 'y'): ComposeDoc {
    const t = getLayer(doc, id).transform;
    return setTransform(doc, id, axis === 'x' ? { flipX: !t.flipX } : { flipY: !t.flipY });
}

/** Sets an exact corner pin (TL, TR, BR, BL, document px). Refuses a crossed / flat shape loudly. */
export function setCornerPin(doc: ComposeDoc, id: string, corners: Corners): ComposeDoc {
    solveHomography(sourceQuad(1, 1), corners); // throws on a degenerate / folded shape
    return setTransform(doc, id, { corners });
}

/** Turns Perspective on: the pin starts exactly where the layer is now (no jump). */
export function startCornerPin(doc: ComposeDoc, id: string, layerW: number, layerH: number): ComposeDoc {
    const l = getLayer(doc, id);
    if (l.transform.corners) return doc;
    return setTransform(doc, id, { corners: transformCorners(l.transform, layerW, layerH, doc.width, doc.height) });
}

export function clearCornerPin(doc: ComposeDoc, id: string): ComposeDoc {
    return setTransform(doc, id, { corners: undefined });
}

/** Centre of a quad (mean of its 4 corners). */
export function quadCentre(c: Corners): ComposePoint {
    return { x: (c[0].x + c[1].x + c[2].x + c[3].x) / 4, y: (c[0].y + c[1].y + c[2].y + c[3].y) / 4 };
}

/**
 * Document pixel → the layer's own pixel (w×h). The exact inverse of how flatten draws it, so the
 * Eraser / Restore / Blur brushes paint under the pointer on a moved, turned, flipped or pinned layer.
 */
export function docToLayerPoint(t: ComposeTransform, w: number, h: number, docW: number, docH: number, p: ComposePoint): ComposePoint {
    if (t.corners) return applyHomography(invertHomography(solveHomography(sourceQuad(w, h, t.flipX, t.flipY), t.corners)), p);
    const dx = p.x - (docW / 2 + t.x), dy = p.y - (docH / 2 + t.y);
    const r = (-t.rotate * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
    const rx = dx * cos - dy * sin, ry = dx * sin + dy * cos;
    return { x: w / 2 + rx / (t.scale * (t.flipX ? -1 : 1)), y: h / 2 + ry / (t.scale * (t.flipY ? -1 : 1)) };
}

/** Scales (factor) and turns (degrees, clockwise) a corner pin about its own centre — Move-mode handles on a pinned layer. */
export function pinAbout(c: Corners, factor: number, degrees: number): Corners {
    const o = quadCentre(c);
    const r = (degrees * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
    return c.map(p => {
        const dx = (p.x - o.x) * factor, dy = (p.y - o.y) * factor;
        return { x: o.x + dx * cos - dy * sin, y: o.y + dx * sin + dy * cos };
    }) as Corners;
}

export function getLayer(doc: ComposeDoc, id: string): ComposeLayer {
    return doc.layers[findIndex(doc, id)];
}

// ── Flatten (full size, never downscaled) ─────────────────────────────

/** Anything drawImage accepts that also tells us its pixel size. */
export type ComposeImage = CanvasImageSource & { width: number; height: number };
export type ComposeCanvas = (OffscreenCanvas | HTMLCanvasElement);
export type LoadImage = (mediaKey: string) => Promise<ComposeImage>;
export type CreateCanvas = (w: number, h: number) => ComposeCanvas;

const defaultCreateCanvas: CreateCanvas = (w, h) => {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        return c;
    }
    throw new Error('Compose: no canvas available in this environment (pass createCanvas).');
};

type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
function ctxOf(c: ComposeCanvas): Ctx2D {
    const ctx = c.getContext('2d') as Ctx2D | null;
    if (!ctx) throw new Error('Compose: could not get a 2D canvas context.');
    return ctx;
}

/**
 * Draws base + visible layers (bottom → top) on ONE canvas of exactly doc.width × doc.height.
 * Layer: mask (destination-in) → opacity → blur → transform around its centre.
 * A layer with a corner pin is warped by its exact homography onto a doc-size scratch canvas
 * (WebGL when available, else the fine 2D mesh), then drawn with its opacity / blur.
 * `opts.warp = 'mesh'` forces the 2D fallback (tests, or when WebGL misbehaves).
 */
export async function flattenComposeDoc(
    doc: ComposeDoc,
    loadImage: LoadImage,
    createCanvas: CreateCanvas = defaultCreateCanvas,
    opts: { warp?: 'auto' | 'mesh'; matchTo?: CanvasImageSource } = {},
): Promise<ComposeCanvas> {
    validateComposeDoc(doc);
    const out = createCanvas(doc.width, doc.height);
    if (out.width !== doc.width || out.height !== doc.height) {
        throw new Error(`Compose: canvas came back ${out.width}×${out.height}, expected ${doc.width}×${doc.height}.`);
    }
    const ctx = ctxOf(out);
    const base = await loadImage(doc.baseMediaKey);
    ctx.drawImage(base, 0, 0, doc.width, doc.height);
    let baseStats: ChannelStats | null = null;

    for (const layer of doc.layers) {
        if (!layer.visible || layer.opacity <= 0) continue;
        const img = await loadImage(layer.mediaKey);
        let src: CanvasImageSource = img;
        const mask = layer.maskMediaKey ? await loadImage(layer.maskMediaKey) : null;
        if (layer.colorMatch && layer.colorMatch > 0) {
            // Job 13 — colour match: the layer's RGB mean + spread (what its mask shows) → the base picture's.
            // Job 39 — `opts.matchTo`: Merge down onto a see-through base still matches to the REAL picture.
            baseStats ??= channelStats(readPixels(opts.matchTo ?? base, doc.width, doc.height, createCanvas));
            const tmp = createCanvas(img.width, img.height);
            const t = ctxOf(tmp);
            t.drawImage(img, 0, 0);
            const px = t.getImageData(0, 0, img.width, img.height);
            const maskAlpha = mask ? readPixels(mask, img.width, img.height, createCanvas) : undefined;
            px.data.set(colorMatchPixels(px.data, channelStats(px.data, maskAlpha), baseStats, layer.colorMatch));
            t.putImageData(px, 0, 0);
            src = tmp;
        }
        if (mask) {
            const tmp = createCanvas(img.width, img.height);
            const t = ctxOf(tmp);
            t.drawImage(src, 0, 0);
            t.globalCompositeOperation = 'destination-in';
            t.drawImage(mask, 0, 0, img.width, img.height);
            src = tmp;
        }
        const { x, y, scale, rotate, flipX, flipY, corners } = layer.transform;
        if (corners) {
            let warped: CanvasImageSource | null = null;
            if (opts.warp !== 'mesh') warped = warpWebGL(src as TexImageSource, img.width, img.height, corners, doc.width, doc.height, flipX, flipY);
            if (!warped) {
                const tmp = createCanvas(doc.width, doc.height);
                drawWarpedMesh(ctxOf(tmp) as unknown as MeshCtx, src, img.width, img.height, corners, flipX, flipY);
                warped = tmp;
            }
            ctx.save();
            ctx.globalAlpha = layer.opacity;
            ctx.filter = layer.blur > 0 ? `blur(${layer.blur}px)` : 'none';
            ctx.drawImage(warped, 0, 0, doc.width, doc.height);
            ctx.restore();
            continue;
        }
        ctx.save();
        ctx.globalAlpha = layer.opacity;
        ctx.filter = layer.blur > 0 ? `blur(${layer.blur}px)` : 'none';
        ctx.translate(doc.width / 2 + x, doc.height / 2 + y);
        ctx.rotate((rotate * Math.PI) / 180);
        ctx.scale(scale * (flipX ? -1 : 1), scale * (flipY ? -1 : 1));
        ctx.drawImage(src, -img.width / 2, -img.height / 2, img.width, img.height);
        ctx.restore();
    }
    return out;
}

/** RGBA values of `img` drawn at w×h (a scratch canvas). */
function readPixels(img: CanvasImageSource, w: number, h: number, createCanvas: CreateCanvas): Uint8ClampedArray {
    const c = createCanvas(w, h);
    const x = ctxOf(c);
    x.drawImage(img, 0, 0, w, h);
    return x.getImageData(0, 0, w, h).data;
}

// ── Validate / save / load ────────────────────────────────────────────

/** Throws a loud, specific error if `v` is not a well-formed ComposeDoc. */
export function validateComposeDoc(v: unknown): asserts v is ComposeDoc {
    const bad = (why: string): never => { throw new Error(`Compose: bad document — ${why}.`); };
    if (!v || typeof v !== 'object') bad('not an object');
    const d = v as Record<string, unknown>;
    if (typeof d.id !== 'string' || !d.id) bad('missing id');
    assertDurableKey(d.baseMediaKey, 'base picture');
    if (!Number.isInteger(d.width) || (d.width as number) <= 0) bad(`width must be whole positive pixels (got ${String(d.width)})`);
    if (!Number.isInteger(d.height) || (d.height as number) <= 0) bad(`height must be whole positive pixels (got ${String(d.height)})`);
    if (!Array.isArray(d.layers)) bad('layers is not a list');
    const seen = new Set<string>();
    (d.layers as unknown[]).forEach((raw, i) => {
        if (!raw || typeof raw !== 'object') bad(`layer ${i} is not an object`);
        const l = raw as Record<string, unknown>;
        if (typeof l.id !== 'string' || !l.id) bad(`layer ${i} has no id`);
        if (seen.has(l.id as string)) bad(`duplicate layer id "${String(l.id)}"`);
        seen.add(l.id as string);
        if (typeof l.name !== 'string') bad(`layer "${String(l.id)}" has no name`);
        assertDurableKey(l.mediaKey, `layer "${String(l.id)}" picture`);
        if (l.maskMediaKey !== undefined) assertDurableKey(l.maskMediaKey, `layer "${String(l.id)}" mask`);
        if (typeof l.visible !== 'boolean') bad(`layer "${String(l.id)}" visible is not true/false`);
        if (typeof l.opacity !== 'number' || l.opacity < 0 || l.opacity > 1) bad(`layer "${String(l.id)}" opacity must be 0–1`);
        if (typeof l.blur !== 'number' || !Number.isFinite(l.blur) || l.blur < 0) bad(`layer "${String(l.id)}" blur must be ≥ 0`);
        if (l.colorMatch !== undefined && (typeof l.colorMatch !== 'number' || !(l.colorMatch >= 0 && l.colorMatch <= 100))) bad(`layer "${String(l.id)}" colorMatch must be 0–100`);
        const t = l.transform as Record<string, unknown> | undefined;
        if (!t || typeof t !== 'object') bad(`layer "${String(l.id)}" has no transform`);
        for (const k of ['x', 'y', 'scale', 'rotate'] as const) {
            if (typeof t![k] !== 'number' || !Number.isFinite(t![k] as number)) bad(`layer "${String(l.id)}" transform.${k} is not a number`);
        }
        for (const k of ['flipX', 'flipY'] as const) {
            if (typeof t![k] !== 'boolean') bad(`layer "${String(l.id)}" transform.${k} is not true/false`);
        }
        if (t!.corners !== undefined) {
            const c = t!.corners as unknown[];
            if (!Array.isArray(c) || c.length !== 4 || !c.every(p => p && typeof p === 'object'
                && Number.isFinite((p as ComposePoint).x) && Number.isFinite((p as ComposePoint).y))) {
                bad(`layer "${String(l.id)}" corners must be 4 {x,y} points`);
            }
        }
    });
}

/**
 * Saves the doc as JSON through the Bin chokepoint. Returns the MediaKey of the saved doc.
 * NOTE: `compose-doc:` keys classify as 'image' in bin-grouping `mediaRole` — the Bin UI must
 * not try to show this JSON as a picture (handled when the Compose UI lands, steps 3–6).
 */
export async function saveComposeDoc(doc: ComposeDoc, opts: { label?: string; folderId?: string } = {}): Promise<string> {
    validateComposeDoc(doc);
    const mediaKey = composeDocKey(doc.id);
    const blob = new Blob([JSON.stringify(doc)], { type: 'application/json' });
    await putMediaToBin(blob, {
        mediaKey,
        type: 'edit',
        label: opts.label ?? 'Compose document',
        folderId: opts.folderId,
        tags: ['compose-doc'],
        lineage: {
            modifier: 'compose',
            recipe: {
                tool: 'compose',
                params: { baseMediaKey: doc.baseMediaKey, layerCount: doc.layers.length, width: doc.width, height: doc.height },
                engine: 'local-canvas',
                timestamp: Date.now(),
            },
            recipeLine: `Compose document · ${doc.layers.length} layer(s) · ${doc.width}×${doc.height}`,
        },
    });
    return mediaKey;
}

export async function loadComposeDoc(mediaKey: string): Promise<ComposeDoc> {
    if (!mediaKey.startsWith(COMPOSE_DOC_KEY_PREFIX)) {
        throw new Error(`Compose: "${mediaKey}" is not a compose document key.`);
    }
    const blob = await getMedia(mediaKey);
    if (!blob) throw new Error(`Compose: document "${mediaKey}" is not in the media store.`);
    let parsed: unknown;
    try {
        parsed = JSON.parse(await blob.text());
    } catch (e) {
        throw new Error(`Compose: document "${mediaKey}" is not valid JSON (${(e as Error).message}).`);
    }
    validateComposeDoc(parsed);
    return parsed;
}
