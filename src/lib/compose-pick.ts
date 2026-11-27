/**
 * compose-pick.ts — Job 38: Move tool "Auto-select layer" (Photoshop). PURE: which layer is under a point?
 * Topmost VISIBLE layer whose outline (its transformed corners) holds the point and whose pixel there is not
 * see-through; nothing hit → the base picture. Layers draw bottom → top, so the last in `doc.layers` is on top.
 */
import { BASE_LAYER_ID } from './compose-add-layer';
import { docToLayerPoint, transformCorners, type ComposeDoc, type ComposePoint } from './compose-doc';

/** Point inside a 4-corner outline (ray casting — also right for a crossed / non-convex corner pin). */
export function pointInQuad(p: ComposePoint, q: ReadonlyArray<ComposePoint>): boolean {
    let inside = false;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
        const a = q[i], b = q[j];
        if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

/**
 * The layer id under `pt` (picture px). `sizeOf(id)` = the layer's own pixel size; `opaqueAt(id, layerPt)`
 * (optional) says whether the layer shows a pixel there — erased / see-through spots fall through to the layer below.
 */
export function layerAtPoint(
    doc: ComposeDoc, pt: ComposePoint,
    sizeOf: (id: string) => { w: number; h: number },
    opaqueAt?: (id: string, layerPt: ComposePoint) => boolean,
): string {
    for (let k = doc.layers.length - 1; k >= 0; k--) {
        const l = doc.layers[k];
        if (!l.visible || l.opacity <= 0) continue;
        const { w, h } = sizeOf(l.id);
        if (!pointInQuad(pt, transformCorners(l.transform, w, h, doc.width, doc.height))) continue;
        if (opaqueAt) {
            const lp = docToLayerPoint(l.transform, w, h, doc.width, doc.height, pt);
            if (!opaqueAt(l.id, lp)) continue;
        }
        return l.id;
    }
    return BASE_LAYER_ID;
}
