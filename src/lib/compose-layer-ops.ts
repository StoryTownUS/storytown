/**
 * compose-layer-ops.ts — v2.2 Job 39: Photoshop layer commands on a ComposeDoc. PURE: no React, no canvas.
 *
 * New layer · Duplicate (Ctrl+J) · Delete · Hide/show · Rename · Merge down (Ctrl+E) · Flatten ·
 * Bring forward / Send backward (Ctrl+] / Ctrl+[) · drag to reorder. Every op works by layer id and returns
 * a NEW doc (the hook turns each into ONE compose-history step). Pixel work (merge / flatten) is planned here
 * and done by the hook through `flattenComposeDoc` on the `raster` doc this file hands back.
 */
import { BASE_LAYER_ID } from './compose-add-layer';
import { IDENTITY_TRANSFORM, addLayer, moveLayer, type ComposeDoc, type ComposeLayer } from './compose-doc';

export type LayerCommand =
    | 'new' | 'duplicate' | 'delete' | 'toggle' | 'rename' | 'mergeDown' | 'flatten' | 'forward' | 'backward';

const indexOf = (doc: ComposeDoc, id: string): number => {
    const i = doc.layers.findIndex(l => l.id === id);
    if (i < 0) throw new Error(`Layers: no layer with id "${id}".`);
    return i;
};

/** "Layer N" — one more than the highest "Layer k" already in the doc (never reuses a number). */
export function nextLayerName(doc: ComposeDoc): string {
    let n = 0;
    for (const l of doc.layers) {
        const m = /^Layer (\d+)$/.exec(l.name);
        if (m) n = Math.max(n, Number(m[1]));
    }
    return `Layer ${Math.max(n, doc.layers.length) + 1}`;
}

/** Puts the (already added, top-most) layer `id` straight above `aboveId` (the base → the bottom slot). */
function placeAbove(doc: ComposeDoc, id: string, aboveId: string): ComposeDoc {
    const to = aboveId === BASE_LAYER_ID ? 0 : indexOf(doc, aboveId) + 1;
    return reorderLayerDoc(doc, id, to);
}

/** New layer: empty, transparent, full size, identity, straight above the active layer (Photoshop). */
export function newEmptyLayerDoc(doc: ComposeDoc, l: { id: string; mediaKey: string; aboveId: string; name?: string }): ComposeDoc {
    const d = addLayer(doc, { id: l.id, mediaKey: l.mediaKey, name: l.name ?? nextLayerName(doc) });
    return placeAbove(d, l.id, l.aboveId);
}

/** Duplicate layer: same settings (transform, opacity, blur, colour match, shown), "<name> copy", straight above.
 *  The base duplicates as a plain full-size layer "Picture copy". Pixels are the hook's job (copy of the canvases). */
export function duplicateLayerDoc(doc: ComposeDoc, srcId: string, l: { id: string; mediaKey: string }): ComposeDoc {
    if (srcId === BASE_LAYER_ID) {
        const d = addLayer(doc, { id: l.id, mediaKey: l.mediaKey, name: 'Picture copy' });
        return placeAbove(d, l.id, BASE_LAYER_ID);
    }
    const src = doc.layers[indexOf(doc, srcId)];
    const { maskMediaKey: _m, colorMatch, ...rest } = src;
    const copy: ComposeLayer = {
        ...rest,
        id: l.id,
        mediaKey: l.mediaKey,
        name: `${src.name} copy`,
        transform: { ...src.transform, ...(src.transform.corners ? { corners: src.transform.corners.map(p => ({ ...p })) as typeof src.transform.corners } : {}) },
        ...(colorMatch ? { colorMatch } : {}),
    };
    if (doc.layers.some(x => x.id === l.id)) throw new Error(`Layers: a layer with id "${l.id}" already exists.`);
    return placeAbove({ ...doc, layers: [...doc.layers, copy] }, l.id, srcId);
}

/** Drag to reorder: layer `id` ends at bottom→top index `to` (clamped). Same order back = same doc. */
export function reorderLayerDoc(doc: ComposeDoc, id: string, to: number): ComposeDoc {
    const i = indexOf(doc, id);
    const at = Math.max(0, Math.min(doc.layers.length - 1, Math.round(to)));
    if (at === i) return doc;
    const layers = doc.layers.slice();
    const [l] = layers.splice(i, 1);
    layers.splice(at, 0, l);
    return { ...doc, layers };
}

/** Where a row dropped on `targetId` lands (bottom→top index). The base row = the bottom. */
export function dropIndex(doc: ComposeDoc, targetId: string): number {
    return targetId === BASE_LAYER_ID ? 0 : indexOf(doc, targetId);
}

/** The layer straight below `id` (the base under the bottom layer). */
export function layerBelow(doc: ComposeDoc, id: string): string {
    const i = indexOf(doc, id);
    return i === 0 ? BASE_LAYER_ID : doc.layers[i - 1].id;
}

/** Why a command can't run on `id` right now — null when it can. Loud words the menu shows dimmed. */
export function layerCommandBlock(doc: ComposeDoc, id: string, cmd: LayerCommand): string | null {
    const base = id === BASE_LAYER_ID;
    const i = base ? -1 : doc.layers.findIndex(l => l.id === id);
    if (!base && i < 0) return 'Pick a layer first.';
    switch (cmd) {
        case 'new': case 'duplicate': return null;
        case 'delete': return base ? 'The picture itself can’t be deleted — it is the base.' : null;
        case 'toggle': return base ? 'The base picture is always shown.' : null;
        case 'rename': return base ? 'The base picture keeps its name.' : null;
        case 'forward': return base ? 'The base picture stays at the bottom.' : i === doc.layers.length - 1 ? 'Already the top layer.' : null;
        case 'backward': return base ? 'The base picture stays at the bottom.' : i === 0 ? 'Already just above the picture.' : null;
        case 'flatten': return doc.layers.length === 0 ? 'Nothing to flatten — there is only the picture.' : null;
        case 'mergeDown': {
            if (base) return 'The base picture has nothing below it.';
            const l = doc.layers[i];
            if (!l.visible) return `“${l.name}” is hidden — show it to merge it down.`;
            const below = i === 0 ? null : doc.layers[i - 1];
            if (below && !below.visible) return `“${below.name}” (below) is hidden — show it to merge into it.`;
            return null;
        }
    }
}

/** Merge down plan. `raster` = what to draw (flattenComposeDoc) to get the merged pixels at doc size:
 *  onto the base → the real base + this layer; onto a layer → `transparentBase` + [lower, this].
 *  `next(mergedKey)` = the doc afterwards: the upper layer gone; a lower layer becomes the merged, full-size,
 *  identity, opacity 100 % layer (keeps its id + name, mask/colour match dropped — they are baked in). */
export function mergeDownPlan(doc: ComposeDoc, id: string, transparentBase: string): {
    into: string; raster: ComposeDoc; next: (mergedKey: string) => ComposeDoc;
} {
    const why = layerCommandBlock(doc, id, 'mergeDown');
    if (why) throw new Error(why);
    const i = indexOf(doc, id);
    const upper = doc.layers[i];
    const into = layerBelow(doc, id);
    if (into === BASE_LAYER_ID) {
        return {
            into,
            raster: { ...doc, layers: [upper] },
            next: () => ({ ...doc, layers: doc.layers.filter(l => l.id !== id) }),
        };
    }
    const lower = doc.layers[i - 1];
    return {
        into,
        raster: { ...doc, baseMediaKey: transparentBase, layers: [lower, upper] },
        next: (mergedKey: string) => ({
            ...doc,
            layers: doc.layers.filter(l => l.id !== id).map(l => (l.id !== lower.id ? l : {
                id: lower.id, name: lower.name, mediaKey: mergedKey,
                transform: { ...IDENTITY_TRANSFORM }, opacity: 1, blur: 0, visible: true,
            })),
        }),
    };
}

/** Flatten (Photoshop "Flatten Image"): every SHOWN layer drawn onto the base; hidden layers are discarded.
 *  `raster` = the whole doc (flattenComposeDoc skips hidden ones); `next` = the base alone. */
export function flattenPlan(doc: ComposeDoc): { raster: ComposeDoc; next: ComposeDoc; dropped: number } {
    const why = layerCommandBlock(doc, BASE_LAYER_ID, 'flatten');
    if (why) throw new Error(why);
    return { raster: doc, next: { ...doc, layers: [] }, dropped: doc.layers.filter(l => !l.visible).length };
}

/** Bring forward / Send backward (Ctrl+] / Ctrl+[). */
export function stepLayerDoc(doc: ComposeDoc, id: string, dir: 'forward' | 'backward'): ComposeDoc {
    const why = layerCommandBlock(doc, id, dir);
    if (why) throw new Error(why);
    return moveLayer(doc, id, dir === 'forward' ? 'up' : 'down');
}

/** The right-click menu (layer row AND picture), Photoshop words + keys. `disabled` = the reason, else null. */
export const LAYER_MENU: Array<{ cmd: LayerCommand; label: string; keys?: string; line?: boolean }> = [
    { cmd: 'new', label: 'New layer', keys: 'Ctrl+Shift+Alt+N' },
    { cmd: 'duplicate', label: 'Duplicate layer', keys: 'Ctrl+J' },
    { cmd: 'delete', label: 'Delete layer' },
    { cmd: 'rename', label: 'Rename layer…', line: true },
    { cmd: 'toggle', label: 'Hide layer' },
    { cmd: 'forward', label: 'Bring forward', keys: 'Ctrl+]', line: true },
    { cmd: 'backward', label: 'Send backward', keys: 'Ctrl+[' },
    { cmd: 'mergeDown', label: 'Merge down', keys: 'Ctrl+E', line: true },
    { cmd: 'flatten', label: 'Flatten image' },
];

export function layerMenuItems(doc: ComposeDoc, id: string) {
    const l = doc.layers.find(x => x.id === id);
    return LAYER_MENU.map(it => ({
        ...it,
        label: it.cmd === 'toggle' && l && !l.visible ? 'Show layer' : it.label,
        disabled: layerCommandBlock(doc, id, it.cmd),
    }));
}

/** Photoshop layer keys → command. Ctrl or Cmd. Ctrl+Shift+N is the browser's private window (can't be taken),
 *  so New layer = Ctrl+Shift+Alt+N (Photoshop's no-dialog New layer). Uses `code` so Shift / layouts don't matter. */
export function layerShortcut(e: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): LayerCommand | null {
    if (!(e.ctrlKey || e.metaKey)) return null;
    const code = e.code ?? '';
    const k = e.key.toLowerCase();
    if ((code === 'KeyN' || k === 'n') && e.shiftKey && e.altKey) return 'new';
    if (e.altKey) return null;
    if ((code === 'KeyJ' || k === 'j') && !e.shiftKey) return 'duplicate';
    if ((code === 'KeyE' || k === 'e') && !e.shiftKey) return 'mergeDown';
    if ((code === 'BracketRight' || k === ']') && !e.shiftKey) return 'forward';
    if ((code === 'BracketLeft' || k === '[') && !e.shiftKey) return 'backward';
    return null;
}
