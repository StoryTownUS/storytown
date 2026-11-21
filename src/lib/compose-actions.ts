/**
 * compose-actions.ts — THE Compose actions, one module for two doors (Job 12, owner law "one action, two doors").
 *
 * The Layers panel buttons (src/components/image-editor/ComposeLayers.tsx `useComposeLayers`) AND the AD tool
 * `composeShotPicture` (src/lib/assistant-director/ad-compose.ts) both call these functions. No React here, no
 * fetch, no DOM: pixels come and go through the small `io` each caller passes (canvases in the editor,
 * decoded MediaKeys in the AD tool, fakes in tests).
 *
 * - `addPictureLayerAction` — a picture (its REAL w×h) as a new layer on top, centred + fit.
 * - `cutOutSendSize` / `cutOutAction` — Cut out: remover alpha (any size) → full-res mask, new layer above, source hidden.
 * - `saveAndFlattenCompose` — Flatten: every piece → the Bin (MediaKeys), the doc saved, then flattened at FULL size.
 * - `resolveLayerRef` — a layer by id or by name (never position); loud on unknown / ambiguous.
 * - `colorMatchAction` — "Match colour to the picture": a re-editable layer setting (0–100), applied at flatten.
 * - `applyComposeSteps` — the AD's list of steps, applied in order through the SAME doc ops as the buttons.
 */
import {
    flattenComposeDoc, moveLayer, removeLayer, saveComposeDoc, setBlur, setColorMatch, setCornerPin, setOpacity, setTransform, setVisible,
    type ComposeCanvas, type ComposeDoc, type ComposeImage, type ComposeTransform, type Corners, type CreateCanvas, type MoveTo,
} from './compose-doc';
import { BASE_LAYER_ID, addImageLayerDoc, alphaToMask, cutOutLayerDoc } from './compose-add-layer';
import { putMediaToBin } from './bin-media';
import { docToLayerPoint } from './compose-doc';
import {
    BRUSH_PRESETS, MAX_AREA_DABS, areaStrokePath, clampBrush, cloneOffset, pathDabs, presetSettings, strokeParams,
    type BrushPresetId, type ComposeBrushTool, type StrokeParams,
} from './compose-brush';
import {
    ADJUST_SLIDERS, CROP_ASPECTS, adjustImage, centeredRectForAspect, cropImage, isNoAdjust, rectToPixels, NO_ADJUST,
    type Adjustments, type CropRect,
} from './image-local-ops';

/** Longest side sent to the background remover (same cap as the AI tab's Rem BG). */
export const CUTOUT_SEND_PX = 2048;

/** The size of the copy sent to the remover (≤ 2048 px long side, never upscaled). */
export function cutOutSendSize(w: number, h: number): { w: number; h: number; k: number } {
    const k = Math.min(1, CUTOUT_SEND_PX / Math.max(w, h));
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), k };
}

/** RGBA pixels (ImageData-shaped). */
export interface Rgba { data: ArrayLike<number>; width: number; height: number }

/** Adds a picture of its OWN real size as a new layer on top (centred + fit inside the base). */
export function addPictureLayerAction(doc: ComposeDoc, l: { id: string; name: string; mediaKey: string; width: number; height: number }): ComposeDoc {
    if (!(l.width > 0 && l.height > 0)) throw new Error(`“${l.name}” has no pixels (${l.width}×${l.height}).`);
    return addImageLayerDoc(doc, l);
}

/**
 * Cut out (doc + mask): the remover's answer `cut` (often smaller) → its ALPHA scaled up to the layer's
 * REAL size W×H (times the layer's existing mask `keep`, so earlier erasing survives) → the new layer's mask.
 * New layer `newId` straight above the source, source hidden. Refuses the base.
 */
export function cutOutAction(
    doc: ComposeDoc, sourceId: string, newId: string, newMediaKey: string,
    cut: Rgba, layer: { W: number; H: number; keep?: ArrayLike<number> },
): { doc: ComposeDoc; mask: Uint8ClampedArray<ArrayBuffer> } {
    if (!(cut.width > 0 && cut.height > 0)) throw new Error('The background remover sent back an empty picture.');
    const nextDoc = cutOutLayerDoc(doc, sourceId, newId, newMediaKey); // throws on base / unknown id first
    const mask = alphaToMask(cut.data, cut.width, cut.height, layer.W, layer.H, layer.keep ? { keep: layer.keep } : {});
    return { doc: nextDoc, mask };
}

/**
 * "Match colour to the picture" (Job 13) — THE one for the panel and the AD `colorMatch` step. Saves the
 * strength (0–100, 0 = off) as a LAYER SETTING; flattenComposeDoc applies it (compose-color-match), so it
 * stays re-editable and the layer's pixels never change. Refuses the base (it IS the picture).
 */
export function colorMatchAction(doc: ComposeDoc, layerId: string, strength: number): ComposeDoc {
    if (layerId === BASE_LAYER_ID) throw new Error('The picture is what layers are matched TO — pick a layer to match its colour.');
    return setColorMatch(doc, layerId, strength);
}

/**
 * A layer by id, else by name (case-insensitive, trimmed). "base" / "picture" = the base picture.
 * Unknown → a plain error listing the layers; two layers with that name → asks for the id.
 */
export function resolveLayerRef(doc: ComposeDoc, ref: unknown): string {
    const r = String(ref ?? '').trim();
    if (!r) throw new Error('Say which layer (its name or id).');
    if (r === BASE_LAYER_ID || /^(the\s+)?(base|picture)$/i.test(r)) return BASE_LAYER_ID;
    if (doc.layers.some(l => l.id === r)) return r;
    const byName = doc.layers.filter(l => l.name.trim().toLowerCase() === r.toLowerCase());
    if (byName.length === 1) return byName[0].id;
    const list = doc.layers.map(l => `“${l.name}” (${l.id})`).join(', ') || 'none yet';
    if (byName.length > 1) throw new Error(`Two layers are called “${r}” — say which by id: ${list}.`);
    throw new Error(`There is no layer “${r}”. Layers: ${list}.`);
}

/** What flatten saved + the full-size canvas. */
export interface ComposeFlattenResult { doc: ComposeDoc; docKey: string; canvas: ComposeCanvas; width: number; height: number; layers: number }

/**
 * Flatten — THE one: every picture + mask → the Bin (durable MediaKeys, `putMediaToBin`), the doc points at
 * them and is saved (`saveComposeDoc`), then flattened at the base's FULL size from those same pixels.
 * A missing piece throws before anything is written.
 */
export async function saveAndFlattenCompose<T extends ComposeImage>(
    doc: ComposeDoc,
    px: { pic: (id: string) => T | undefined; mask: (id: string) => T | undefined },
    io: { toBlob: (img: T) => Promise<Blob>; createCanvas?: CreateCanvas; stamp?: number },
): Promise<ComposeFlattenResult> {
    const stamp = io.stamp ?? Date.now();
    const need = (img: T | undefined, what: string): T => { if (!img) throw new Error(`Layers: no pixels in memory for ${what}.`); return img; };
    const base = need(px.pic(BASE_LAYER_ID), 'the picture');
    const pieces = doc.layers.map(l => ({ l, pic: need(px.pic(l.id), `“${l.name}”`), mask: need(px.mask(l.id), `“${l.name}” mask`) }));
    let d = doc;
    const baseKey = `compose-pic:${d.id}:${BASE_LAYER_ID}:${stamp}`;
    await putMediaToBin(await io.toBlob(base), { mediaKey: baseKey, type: 'edit', label: 'Layers · picture', tags: ['compose-layer'] });
    d = { ...d, baseMediaKey: baseKey };
    const byKey = new Map<string, ComposeImage>([[baseKey, base]]);
    const layers = [];
    for (const { l, pic, mask } of pieces) {
        const mediaKey = `compose-pic:${d.id}:${l.id}:${stamp}`;
        const maskMediaKey = `compose-mask:${d.id}:${l.id}:${stamp}`;
        await putMediaToBin(await io.toBlob(pic), { mediaKey, type: 'edit', label: `Layers · ${l.name}`, tags: ['compose-layer'] });
        await putMediaToBin(await io.toBlob(mask), { mediaKey: maskMediaKey, type: 'edit', label: `Layers · ${l.name} mask`, tags: ['compose-mask'] });
        byKey.set(mediaKey, pic); byKey.set(maskMediaKey, mask);
        layers.push({ ...l, mediaKey, maskMediaKey });
    }
    d = { ...d, layers };
    const docKey = await saveComposeDoc(d, { label: 'Layers document' });
    const canvas = await flattenComposeDoc(d, async k => {
        const c = byKey.get(k);
        if (!c) throw new Error(`Layers: no pixels for "${k}".`);
        return c;
    }, io.createCanvas);
    if (canvas.width !== d.width || canvas.height !== d.height) {
        throw new Error(`Compose: flatten came back ${canvas.width}×${canvas.height}, the picture is ${d.width}×${d.height}.`);
    }
    return { doc: d, docKey, canvas, width: canvas.width, height: canvas.height, layers: d.layers.length };
}

// ── The AD's steps ────────────────────────────────────────────────────

/** A box in picture pixels, or 0–1 of the picture when every number is ≤ 1; or `{ find }` = ask the eye where. */
export type AdArea = { x: number; y: number; w: number; h: number } | { find: string };

/** One AD step. Layers are named by id or name (`layer`), NEVER by position. */
export type ComposeAdStep =
    | { op: 'brush'; layer: string; tool: ComposeBrushTool; preset?: BrushPresetId; size?: number; softness?: number; strength?: number; area: AdArea; source?: AdArea | { dx: number; dy: number } }
    | { op: 'addLayer'; mediaKey?: string; take?: string; name?: string }
    | { op: 'cutOut'; layer: string }
    | { op: 'setTransform'; layer: string; x?: number; y?: number; scale?: number; rotate?: number; flipX?: boolean; flipY?: boolean }
    | { op: 'cornerPin'; layer: string; corners: Array<{ x: number; y: number }> }
    | { op: 'opacity'; layer: string; value: number }
    | { op: 'blur'; layer: string; value: number }
    | { op: 'colorMatch'; layer: string; strength?: number }
    | { op: 'hide' | 'show'; layer: string }
    | { op: 'moveLayer'; layer: string; to: MoveTo }
    | { op: 'removeLayer'; layer: string };

export const COMPOSE_AD_OPS = ['addLayer', 'cutOut', 'setTransform', 'cornerPin', 'opacity', 'blur', 'colorMatch', 'hide', 'show', 'moveLayer', 'removeLayer', 'brush'] as const;
export const BRUSH_AD_TOOLS: ComposeBrushTool[] = ['eraser', 'restore', 'blur', 'clone'];

/** What the eye answers for `{ find }` (ad-continuity `locateInShotPicture`): a 0–1 box, or none + what it sees. */
export type AdLocate = { box: { left: number; top: number; right: number; bottom: number }; note?: string } | { box: null; seen: string };

/** One brush stroke for the io to paint: dabs in the LAYER's own pixels, THE stroke params, Clone offset. */
export interface BrushStrokeJob<T> { tool: ComposeBrushTool; pic: T; mask?: T; dabs: { x: number; y: number }[]; p: StrokeParams; off?: { dx: number; dy: number } }

/** How many steps call the PAID background remover (the spend gate prices these). */
export function countCutOuts(steps: unknown): number {
    return Array.isArray(steps) ? steps.filter(s => s && typeof s === 'object' && (s as { op?: unknown }).op === 'cutOut').length : 0;
}

export interface ComposeStepsIO<T extends ComposeImage> {
    /** A MediaKey (Bin picture or a take) → its pixels at REAL size; null when it is not in the store. */
    load: (mediaKey: string) => Promise<T | null>;
    /** A take of THIS shot (letter / label / ref) → its MediaKey; throws a plain error when unknown. */
    takeKey: (take: string) => string;
    /** A white, fully-kept mask of w×h. */
    fullMask: (w: number, h: number) => T;
    /** The RGBA values of an image (w×h×4). */
    rgba: (img: T) => ArrayLike<number>;
    /** RGBA values → an image. */
    fromRgba: (data: Uint8ClampedArray<ArrayBuffer>, w: number, h: number) => T;
    /** THE paid remover: picture → cut-out pixels (only the alpha is used; may be smaller). */
    removeBackground: (img: T) => Promise<Rgba>;
    newId?: () => string;
    /**
     * Paints one brush stroke dab by dab with THE brush engine (compose-brush `paintBrushDab` on canvases;
     * `applyBrushDab` in tests). Returns NEW pixels (never paints the input in place — a cut-out shares its
     * source's picture). Missing → the `brush` step refuses loudly.
     */
    paintStroke?: (job: BrushStrokeJob<T>) => { pic: T; mask?: T };
    /** `{ find: "<thing>" }` → where it is in the shot's current picture (the vision eye). */
    locate?: (thing: string) => Promise<AdLocate>;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * An AD area → a box in PICTURE pixels. `{x,y,w,h}`: pixels, or 0–1 of the picture when every number is ≤ 1.
 * `{find}`: asks the eye; not there → throws "I don't see …" (the caller saves nothing).
 */
export async function resolveAdArea(
    v: unknown, picW: number, picH: number, locate: ComposeStepsIO<never>['locate'], what = 'area',
): Promise<{ x: number; y: number; w: number; h: number; note?: string }> {
    const a = v as Record<string, unknown> | null;
    if (!a || typeof a !== 'object') throw new Error(`${what} must be a box {x, y, w, h} (picture pixels or 0–1) or {find: "<thing>"}`);
    if (typeof a.find === 'string') {
        const thing = a.find.trim();
        if (!thing) throw new Error(`${what}.find is empty — say what to find`);
        if (!locate) throw new Error(`can't look for “${thing}” here (no eye connected) — give the ${what} as a box`);
        const r = await locate(thing);
        if (!r.box) throw new Error(`I don't see “${thing}” in the shot — I see: ${r.seen}. Nothing was changed`);
        const b = r.box;
        return { x: b.left * picW, y: b.top * picH, w: (b.right - b.left) * picW, h: (b.bottom - b.top) * picH, ...(r.note ? { note: r.note } : {}) };
    }
    const n = [a.x, a.y, a.w, a.h];
    if (!n.every(isNum)) throw new Error(`${what} needs x, y, w, h numbers (or {find: "<thing>"})`);
    const [x, y, w, h] = n as number[];
    if (!(w > 0 && h > 0)) throw new Error(`${what} w and h must be above 0`);
    const frac = n.every(k => (k as number) <= 1);
    return frac ? { x: x * picW, y: y * picH, w: w * picW, h: h * picH } : { x, y, w, h };
}

export interface ComposeStepsResult<T> {
    doc: ComposeDoc;
    pics: Map<string, T>;
    masks: Map<string, T>;
    /** One plain line per step, in order. */
    done: string[];
    cutOuts: number;
}

const num = (v: unknown, what: string): number => {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${what} must be a number (got ${JSON.stringify(v)}).`);
    return n;
};
const notBase = (id: string, what: string) => {
    if (id === BASE_LAYER_ID) throw new Error(`The picture itself is the base — it can’t be ${what}. Add it as a layer first (addLayer with take = this take), then ${what.replace(/d$/, '')} that layer.`);
};

/**
 * Applies the AD's steps in order with the SAME doc ops as the panel. All-or-nothing: the first bad step
 * throws "Step N (op): why" and the caller saves nothing.
 */
export async function applyComposeSteps<T extends ComposeImage>(
    start: { doc: ComposeDoc; base: T },
    steps: unknown,
    io: ComposeStepsIO<T>,
): Promise<ComposeStepsResult<T>> {
    if (!Array.isArray(steps) || steps.length === 0) throw new Error('Give at least one step.');
    let seq = 0;
    const newId = io.newId ?? (() => `layer-${(++seq).toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
    let doc = start.doc;
    const pics = new Map<string, T>([[BASE_LAYER_ID, start.base]]);
    const masks = new Map<string, T>();
    const done: string[] = [];
    let cutOuts = 0;
    const pendingKey = (id: string) => `compose-pic:${doc.id}:${id}`;
    const nameOf = (id: string) => (id === BASE_LAYER_ID ? 'the picture' : `“${doc.layers.find(l => l.id === id)?.name ?? id}”`);

    for (let i = 0; i < steps.length; i++) {
        const s = steps[i] as Record<string, unknown> | null;
        const op = String(s?.op ?? '');
        try {
            if (!s || typeof s !== 'object') throw new Error('a step must be an object with an "op"');
            if (op === 'addLayer') {
                const hasKey = typeof s.mediaKey === 'string' && s.mediaKey.trim() !== '';
                const hasTake = typeof s.take === 'string' && s.take.trim() !== '';
                if (hasKey === hasTake) throw new Error('give exactly one of mediaKey (a Bin picture) or take (a take of this shot)');
                const key = hasKey ? String(s.mediaKey).trim() : io.takeKey(String(s.take).trim());
                const img = await io.load(key);
                if (!img) throw new Error(`the picture “${key}” is not in the media store`);
                const id = newId();
                const name = (typeof s.name === 'string' && s.name.trim()) || (hasTake ? `Take ${String(s.take).trim().replace(/^take\s*/i, '')}` : 'Bin picture');
                doc = addPictureLayerAction(doc, { id, name, mediaKey: pendingKey(id), width: img.width, height: img.height });
                pics.set(id, img);
                masks.set(id, io.fullMask(img.width, img.height));
                done.push(`added “${name}” (${img.width}×${img.height}, id ${id})`);
                continue;
            }
            const layerId = resolveLayerRef(doc, s.layer);
            switch (op) {
                case 'cutOut': {
                    notBase(layerId, 'cut out');
                    const pic = pics.get(layerId), mask = masks.get(layerId);
                    if (!pic || !mask) throw new Error(`no pixels for ${nameOf(layerId)}`);
                    const cut = await io.removeBackground(pic);
                    cutOuts++;
                    const id = newId();
                    const r = cutOutAction(doc, layerId, id, pendingKey(id), cut, { W: pic.width, H: pic.height, keep: io.rgba(mask) });
                    const srcName = nameOf(layerId);
                    doc = r.doc;
                    pics.set(id, pic); // the ORIGINAL full-res pixels
                    masks.set(id, io.fromRgba(r.mask, pic.width, pic.height));
                    done.push(`cut out ${srcName} → “${doc.layers.find(l => l.id === id)!.name}” (id ${id}), ${srcName} hidden`);
                    break;
                }
                case 'setTransform': {
                    notBase(layerId, 'moved');
                    const patch: Partial<ComposeTransform> = {};
                    for (const k of ['x', 'y', 'scale', 'rotate'] as const) if (s[k] !== undefined) patch[k] = num(s[k], k);
                    for (const k of ['flipX', 'flipY'] as const) if (s[k] !== undefined) patch[k] = s[k] === true;
                    if (patch.scale !== undefined && !(patch.scale > 0)) throw new Error('scale must be above 0');
                    if (Object.keys(patch).length === 0) throw new Error('give at least one of x, y, scale, rotate, flipX, flipY');
                    // Move/scale/rotate replace a corner pin (same as the panel: the pin wins while it is set).
                    doc = setTransform(doc, layerId, { ...patch, corners: undefined });
                    done.push(`${nameOf(layerId)}: ${Object.entries(patch).map(([k, v]) => `${k} ${v}`).join(', ')}`);
                    break;
                }
                case 'cornerPin': {
                    notBase(layerId, 'corner-pinned');
                    const c = s.corners;
                    if (!Array.isArray(c) || c.length !== 4) throw new Error('corners must be 4 points {x, y} in picture pixels: top-left, top-right, bottom-right, bottom-left');
                    const corners = c.map((p, j) => ({ x: num((p as { x?: unknown })?.x, `corner ${j + 1} x`), y: num((p as { y?: unknown })?.y, `corner ${j + 1} y`) })) as Corners;
                    doc = setCornerPin(doc, layerId, corners); // refuses a flat / crossed shape
                    done.push(`${nameOf(layerId)}: corner pin set`);
                    break;
                }
                case 'opacity': {
                    notBase(layerId, 'faded');
                    const v = num(s.value, 'opacity');
                    if (v < 0 || v > 1) throw new Error('opacity is 0–1');
                    doc = setOpacity(doc, layerId, v);
                    done.push(`${nameOf(layerId)}: opacity ${v}`);
                    break;
                }
                case 'blur': {
                    notBase(layerId, 'blurred');
                    const v = num(s.value, 'blur');
                    if (v < 0) throw new Error('blur is 0 or more (px)');
                    doc = setBlur(doc, layerId, v);
                    done.push(`${nameOf(layerId)}: blur ${v}px`);
                    break;
                }
                case 'colorMatch': {
                    const v = s.strength === undefined ? 100 : num(s.strength, 'strength');
                    if (v < 0 || v > 100) throw new Error('strength is 0–100 (0 = off)');
                    doc = colorMatchAction(doc, layerId, v); // THE same function as the panel's "Match colour to the picture"
                    done.push(`${nameOf(layerId)}: colour matched to the picture (${Math.round(v)})`);
                    break;
                }
                case 'hide': case 'show':
                    notBase(layerId, op === 'hide' ? 'hidden' : 'shown');
                    doc = setVisible(doc, layerId, op === 'show');
                    done.push(`${nameOf(layerId)} ${op === 'show' ? 'shown' : 'hidden'}`);
                    break;
                case 'moveLayer': {
                    notBase(layerId, 'moved');
                    const to = String(s.to ?? '');
                    if (!['up', 'down', 'top', 'bottom'].includes(to)) throw new Error('to must be up, down, top or bottom');
                    doc = moveLayer(doc, layerId, to as MoveTo);
                    done.push(`${nameOf(layerId)} moved ${to}`);
                    break;
                }
                case 'removeLayer': {
                    notBase(layerId, 'removed');
                    const n = nameOf(layerId);
                    doc = removeLayer(doc, layerId);
                    pics.delete(layerId); masks.delete(layerId);
                    done.push(`${n} removed`);
                    break;
                }
                case 'brush': {
                    const tool = String(s.tool ?? '') as ComposeBrushTool;
                    if (!BRUSH_AD_TOOLS.includes(tool)) throw new Error(`tool must be one of ${BRUSH_AD_TOOLS.join(', ')}`);
                    if (!io.paintStroke) throw new Error('brushes can’t paint here (no canvas)');
                    const maskTool = tool === 'eraser' || tool === 'restore';
                    // Same refusals as the hand brush in the Layers panel.
                    if (maskTool && layerId === BASE_LAYER_ID) throw new Error(`the picture itself can’t be ${tool === 'eraser' ? 'erased' : 'restored'} — add it as a layer (addLayer with take = this take) and brush that`);
                    const layer = doc.layers.find(l => l.id === layerId);
                    if (layer && !layer.visible) throw new Error(`${nameOf(layerId)} is hidden — show it before painting on it`);
                    const pic = pics.get(layerId), mask = masks.get(layerId);
                    if (!pic || (maskTool && !mask)) throw new Error(`no pixels for ${nameOf(layerId)}`);

                    // The area (picture pixels) → the layer's OWN pixels (bounding box of its 4 corners), clipped to the layer.
                    const toLayer = (pt: { x: number; y: number }) => (layer ? docToLayerPoint(layer.transform, pic.width, pic.height, doc.width, doc.height, pt) : pt);
                    const area = await resolveAdArea(s.area, doc.width, doc.height, io.locate, 'area');
                    const cs = [{ x: area.x, y: area.y }, { x: area.x + area.w, y: area.y }, { x: area.x + area.w, y: area.y + area.h }, { x: area.x, y: area.y + area.h }].map(toLayer);
                    const x0 = Math.max(0, Math.round(Math.min(...cs.map(c => c.x)))), x1 = Math.min(pic.width, Math.round(Math.max(...cs.map(c => c.x))));
                    const y0 = Math.max(0, Math.round(Math.min(...cs.map(c => c.y)))), y1 = Math.min(pic.height, Math.round(Math.max(...cs.map(c => c.y))));
                    if (x1 - x0 < 1 || y1 - y0 < 1) throw new Error(`the area isn’t on ${nameOf(layerId)}`);
                    const rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };

                    // THE brush settings: a preset (default soft), then the numbers the AD gave; the brush never outgrows the box.
                    const presetId = String(s.preset ?? 'soft') as BrushPresetId;
                    if (!BRUSH_PRESETS[presetId]) throw new Error(`preset must be one of ${Object.keys(BRUSH_PRESETS).join(', ')}`);
                    const fit = Math.floor(Math.min(rect.w, rect.h));
                    const want = s.size === undefined ? Math.max(4, Math.round(Math.min(rect.w, rect.h) / 3)) : num(s.size, 'size');
                    const settings = presetSettings(presetId, want);
                    if (s.softness !== undefined) settings.softness = clampBrush('softness', num(s.softness, 'softness'));
                    if (s.strength !== undefined) settings.strength = clampBrush('strength', num(s.strength, 'strength'));
                    settings.size = Math.min(settings.size, fit);
                    if (settings.size < 1) throw new Error(`the area is too small to brush (${rect.w}×${rect.h} px)`);
                    const p = strokeParams(settings);
                    const dabs = pathDabs(areaStrokePath(rect, settings.size), p.spacingPx);
                    if (dabs.length > MAX_AREA_DABS) throw new Error(`a ${settings.size}px brush needs ${dabs.length} dabs for this area — use a bigger size`);

                    let off: { dx: number; dy: number } | undefined;
                    let srcText = '';
                    if (tool === 'clone') {
                        const src = s.source as Record<string, unknown> | undefined;
                        if (!src || typeof src !== 'object') throw new Error('clone needs a source: a box {x, y, w, h}, an offset {dx, dy} (picture pixels) or {find: "<plain wall>"}');
                        let from: { x: number; y: number };
                        if (src.find === undefined && (src.dx !== undefined || src.dy !== undefined)) {
                            from = { x: area.x + num(src.dx ?? 0, 'source dx'), y: area.y + num(src.dy ?? 0, 'source dy') };
                            srcText = ` from offset ${Math.round(from.x - area.x)},${Math.round(from.y - area.y)}`;
                        } else {
                            const sb = await resolveAdArea(src, doc.width, doc.height, io.locate, 'source');
                            from = { x: sb.x, y: sb.y };
                            srcText = ` from ${Math.round(sb.x)},${Math.round(sb.y)}`;
                        }
                        // Same offset maths as the hand's Alt+click: source point vs the stroke's start, in the layer's pixels.
                        off = cloneOffset(toLayer(from), toLayer({ x: area.x, y: area.y }));
                        if (off.dx === 0 && off.dy === 0) throw new Error('the clone source is the area itself — pick a different place to copy from');
                    }
                    const out = io.paintStroke({ tool, pic, mask: maskTool ? mask : undefined, dabs, p, off });
                    pics.set(layerId, out.pic);
                    if (maskTool && out.mask) masks.set(layerId, out.mask);
                    done.push(`${tool} (${presetId}, ${settings.size}px) on ${nameOf(layerId)} over ${rect.w}×${rect.h} at ${rect.x},${rect.y}${srcText}${area.note ? ` (${area.note})` : ''}`);
                    break;
                }
                default:
                    throw new Error(`unknown op — use one of ${COMPOSE_AD_OPS.join(', ')}${PICTURE_AD_OPS.includes(op as PictureAdOp) ? ' (crop / adjust go LAST, after every layer step)' : ''}`);
            }
        } catch (err) {
            throw new Error(`Step ${i + 1} (${op || 'no op'}): ${err instanceof Error ? err.message : String(err)}`);
        }
    }
    return { doc, pics, masks, done, cutOuts };
}

// ── Crop + Adjust for the AD (Job 20) — THE Local-tab functions (image-local-ops cropImage / adjustImage) ──

export const PICTURE_AD_OPS = ['crop', 'adjust'] as const;
export type PictureAdOp = typeof PICTURE_AD_OPS[number];
export const isPictureAdStep = (s: unknown): boolean => !!s && typeof s === 'object' && PICTURE_AD_OPS.includes((s as { op?: unknown }).op as PictureAdOp);

/** A checked crop / adjust step, with the size the picture has AFTER it. */
export type PictureStepPlan =
    | { op: 'crop'; rect: CropRect; turns: number; w: number; h: number }
    | { op: 'adjust'; adjust: Adjustments; w: number; h: number };

/** "16:9" / "2.39:1" / "original" / "free" / a number (w ÷ h) → the pixel ratio; null = no shape. */
function aspectRatio(v: unknown, w: number, h: number): number | null {
    if (isNum(v)) { if (!(v > 0)) throw new Error('aspect must be above 0'); return v; }
    const t = String(v ?? '').trim().toLowerCase();
    const preset = CROP_ASPECTS.find(a => a.id === t || a.label.toLowerCase() === t);
    if (preset) return preset.ratio === 'original' ? w / h : preset.ratio;
    const m = t.match(/^(\d+(?:\.\d+)?)\s*[:x×/]\s*(\d+(?:\.\d+)?)$/);
    if (m && Number(m[2]) > 0 && Number(m[1]) > 0) return Number(m[1]) / Number(m[2]);
    throw new Error(`aspect must be like "16:9", "2.39:1", "1:1", "original" (presets: ${CROP_ASPECTS.map(a => a.label).join(', ')})`);
}

/**
 * Checks every crop / adjust step BEFORE anything runs (so a bad one saves nothing). Sizes are followed
 * through the list: a crop's `rect` in pixels is read against the picture as it is at that step.
 * `first` = the step number of the first one (for "Step N" errors).
 */
export function planPictureSteps(steps: unknown[], w: number, h: number, first = 1): PictureStepPlan[] {
    const plans: PictureStepPlan[] = [];
    steps.forEach((raw, j) => {
        const s = raw as Record<string, unknown>;
        const op = String(s?.op ?? '');
        try {
            if (op === 'crop') {
                if (s.rect !== undefined && s.aspect !== undefined) throw new Error('give rect OR aspect, not both');
                const turns = s.turns === undefined ? 0 : num(s.turns, 'turns');
                if (!Number.isInteger(turns)) throw new Error('turns = whole quarter turns (1 = 90° clockwise, -1 = 90° back)');
                let rect: CropRect = { x: 0, y: 0, w: 1, h: 1 };
                if (s.rect !== undefined) {
                    const r = s.rect as Record<string, unknown>;
                    const n = [r?.x, r?.y, r?.w, r?.h];
                    if (!n.every(isNum)) throw new Error('rect needs x, y, w, h (picture pixels, or 0–1 when every number is ≤ 1)');
                    const [x, y, rw, rh] = n as number[];
                    const frac = n.every(k => (k as number) <= 1);
                    rect = frac ? { x, y, w: rw, h: rh } : { x: x / w, y: y / h, w: rw / w, h: rh / h };
                    if (!(rect.w > 0 && rect.h > 0)) throw new Error('rect w and h must be above 0');
                    if (rect.x < -1e-6 || rect.y < -1e-6 || rect.x + rect.w > 1 + 1e-6 || rect.y + rect.h > 1 + 1e-6) throw new Error(`rect goes off the ${w}×${h} picture`);
                } else if (s.aspect !== undefined) {
                    rect = centeredRectForAspect(w, h, aspectRatio(s.aspect, w, h));
                } else if (turns % 4 === 0) {
                    throw new Error('give rect, aspect or turns — nothing to crop');
                }
                const px = rectToPixels(rect, w, h);
                const swap = ((turns % 4) + 4) % 2 === 1;
                plans.push({ op: 'crop', rect, turns, w: swap ? px.sh : px.sw, h: swap ? px.sw : px.sh });
                w = plans[plans.length - 1].w; h = plans[plans.length - 1].h;
            } else if (op === 'adjust') {
                const keys = ADJUST_SLIDERS.map(a => a.key);
                const extra = Object.keys(s).filter(k => k !== 'op' && !keys.includes(k as keyof Adjustments));
                if (extra.length) throw new Error(`unknown setting ${extra.join(', ')} — adjust takes ${keys.join(', ')} (each -100 to 100, 0 = unchanged)`);
                const adjust: Adjustments = { ...NO_ADJUST };
                for (const k of keys) {
                    if (s[k] === undefined) continue;
                    const v = num(s[k], k);
                    if (v < -100 || v > 100) throw new Error(`${k} is -100 to 100`);
                    adjust[k] = v;
                }
                if (isNoAdjust(adjust)) throw new Error(`nothing to adjust — give at least one of ${keys.join(', ')}`);
                plans.push({ op: 'adjust', adjust, w, h });
            } else {
                throw new Error(`crop / adjust finish the picture — put every layer and brush step BEFORE them`);
            }
        } catch (err) {
            throw new Error(`Step ${first + j} (${op || 'no op'}): ${err instanceof Error ? err.message : String(err)}`);
        }
    });
    return plans;
}

/**
 * Runs checked crop / adjust steps through THE same functions the Local tab's Crop and Adjust buttons call
 * (image-local-ops `cropImage(url, rect, turns)` / `adjustImage(url, adjustments)`). Image in, image out (data URLs).
 */
export async function runPictureSteps(url: string, plans: PictureStepPlan[]): Promise<{ url: string; w: number; h: number; done: string[] }> {
    let cur = url;
    const done: string[] = [];
    let w = 0, h = 0;
    for (const pl of plans) {
        if (pl.op === 'crop') {
            const out = await cropImage(cur, pl.rect, pl.turns);
            cur = out.url; w = out.w; h = out.h;
            done.push(`cropped to ${out.w}×${out.h}${pl.turns % 4 ? ` (turned ${(((pl.turns % 4) + 4) % 4) * 90}°)` : ''}`);
        } else {
            cur = await adjustImage(cur, pl.adjust);
            w = pl.w; h = pl.h;
            done.push(`adjusted ${Object.entries(pl.adjust).filter(([, v]) => v).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ')}`);
        }
    }
    return { url: cur, w, h, done };
}
