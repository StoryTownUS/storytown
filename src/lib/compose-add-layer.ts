/**
 * compose-add-layer.ts — Compose step 5 maths (PURE: no React, no canvas, no fetch).
 *
 * - `fitLayerTransform` — a new picture layer starts centred and fit INSIDE the base
 *   (scale ≤ 1, aspect kept). The layer keeps its REAL pixels; only the step-4 scale shrinks it.
 * - `addImageLayerDoc` — adds that layer (by id) on top.
 * - `alphaToMask` — the background remover's (often smaller) picture → its ALPHA, scaled up to
 *   the layer's real size, as a white-with-alpha mask (the Cut out keeps full resolution).
 * - `cutOutLayerDoc` — puts the "<name> cut out" layer straight above the source (same
 *   transform / opacity / blur) and hides the source (never deletes it). Refuses the base.
 */
import { addLayer, moveLayer, setVisible, getLayer, type ComposeDoc, type ComposeTransform } from './compose-doc';

/** The base picture's id in the Layers list (it is the doc's base, not an entry in doc.layers). */
export const BASE_LAYER_ID = 'base';

/** Centred (x = y = 0 from the doc centre), scale = min(1, fit), aspect kept, no turn/flip. */
export function fitLayerTransform(layerW: number, layerH: number, docW: number, docH: number): ComposeTransform {
    for (const [v, what] of [[layerW, 'layer width'], [layerH, 'layer height'], [docW, 'picture width'], [docH, 'picture height']] as const) {
        if (!(Number.isFinite(v) && v > 0)) throw new Error(`Compose: ${what} must be above 0 (got ${v}).`);
    }
    const scale = Math.min(1, docW / layerW, docH / layerH);
    return { x: 0, y: 0, scale, rotate: 0, flipX: false, flipY: false };
}

/** Adds a picture layer (its own w×h) on top, centred + fit inside the base. */
export function addImageLayerDoc(
    doc: ComposeDoc,
    l: { id: string; name: string; mediaKey: string; width: number; height: number },
): ComposeDoc {
    const name = l.name.trim() || `Layer ${doc.layers.length + 1}`;
    return addLayer(doc, { id: l.id, name, mediaKey: l.mediaKey, transform: fitLayerTransform(l.width, l.height, doc.width, doc.height) });
}

/**
 * Small RGBA picture (sw×sh) → a W×H mask (white, alpha = the picture's alpha), sampled
 * 'bilinear' (default, smooth edge) or 'nearest'. Pixel centres line up (no half-pixel shift).
 * `keep` (optional, W×H RGBA) = the layer's existing mask: its alpha multiplies in, so
 * earlier erasing survives the cut-out.
 */
export function alphaToMask(
    src: ArrayLike<number>, sw: number, sh: number, W: number, H: number,
    opts: { mode?: 'nearest' | 'bilinear'; keep?: ArrayLike<number> } = {},
): Uint8ClampedArray<ArrayBuffer> {
    if (!(Number.isInteger(sw) && sw > 0 && Number.isInteger(sh) && sh > 0)) throw new Error(`Compose: cut-out picture size must be whole positive pixels (got ${sw}×${sh}).`);
    if (!(Number.isInteger(W) && W > 0 && Number.isInteger(H) && H > 0)) throw new Error(`Compose: layer size must be whole positive pixels (got ${W}×${H}).`);
    if (src.length !== sw * sh * 4) throw new Error(`Compose: cut-out pixels are ${src.length} values, expected ${sw * sh * 4} (${sw}×${sh} RGBA).`);
    if (opts.keep && opts.keep.length !== W * H * 4) throw new Error('Compose: the layer mask is not the layer size.');
    const mode = opts.mode ?? 'bilinear';
    const out = new Uint8ClampedArray(W * H * 4);
    const fx = sw / W, fy = sh / H;
    const a = (x: number, y: number) => src[(y * sw + x) * 4 + 3];
    for (let y = 0; y < H; y++) {
        const syf = (y + 0.5) * fy - 0.5;
        const y0 = Math.min(sh - 1, Math.max(0, Math.floor(syf)));
        const y1 = Math.min(sh - 1, y0 + 1);
        const ty = Math.min(1, Math.max(0, syf - y0));
        const yn = Math.min(sh - 1, Math.max(0, Math.floor((y + 0.5) * fy)));
        for (let x = 0; x < W; x++) {
            let v: number;
            if (mode === 'nearest') {
                v = a(Math.min(sw - 1, Math.max(0, Math.floor((x + 0.5) * fx))), yn);
            } else {
                const sxf = (x + 0.5) * fx - 0.5;
                const x0 = Math.min(sw - 1, Math.max(0, Math.floor(sxf)));
                const x1 = Math.min(sw - 1, x0 + 1);
                const tx = Math.min(1, Math.max(0, sxf - x0));
                const top = a(x0, y0) * (1 - tx) + a(x1, y0) * tx;
                const bot = a(x0, y1) * (1 - tx) + a(x1, y1) * tx;
                v = top * (1 - ty) + bot * ty;
            }
            const i = (y * W + x) * 4;
            if (opts.keep) v = (v * opts.keep[i + 3]) / 255;
            out[i] = 255; out[i + 1] = 255; out[i + 2] = 255; out[i + 3] = v;
        }
    }
    return out;
}

/**
 * The doc side of Cut out: new layer `newId` ("<name> cut out", same transform / opacity / blur)
 * straight ABOVE the source, source hidden (not deleted). The base can't be cut out — throws.
 */
export function cutOutLayerDoc(doc: ComposeDoc, sourceId: string, newId: string, mediaKey: string, maskMediaKey?: string): ComposeDoc {
    if (sourceId === BASE_LAYER_ID) {
        throw new Error('The picture itself can’t be cut out — it is the base. Add it as a layer first, then Cut out that layer.');
    }
    const src = getLayer(doc, sourceId); // throws on an unknown id
    let d = addLayer(doc, {
        id: newId, name: `${src.name} cut out`, mediaKey,
        ...(maskMediaKey ? { maskMediaKey } : {}),
        transform: { ...src.transform, ...(src.transform.corners ? { corners: src.transform.corners.map(p => ({ ...p })) as ComposeTransform['corners'] } : {}) },
        opacity: src.opacity, blur: src.blur, visible: true,
    });
    // addLayer puts it on top; walk it down until it sits right above the source.
    const want = d.layers.findIndex(l => l.id === sourceId) + 1;
    while (d.layers.findIndex(l => l.id === newId) > want) d = moveLayer(d, newId, 'down');
    return setVisible(d, sourceId, false);
}
