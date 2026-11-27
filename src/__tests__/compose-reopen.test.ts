import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { addLayer, createComposeDoc, setCornerPin, setOpacity, setBlur, setVisible, validateComposeDoc, type ComposeDoc } from '@/lib/compose-doc';
import { BASE_LAYER_ID } from '@/lib/compose-add-layer';
import { composeRecipePatch, reopenComposeDoc, savedComposeDocKey } from '@/lib/compose-reopen';
import { undoStep } from '@/lib/compose-history';
import { isComposePart } from '@/lib/bin-grouping';
import { recipeLine, type ImageRecipe } from '@/lib/image-recipe';
import { presetSettings } from '@/lib/compose-brush';
import { ComposeLayersPanel, type ComposeLayersApi } from '@/components/image-editor/ComposeLayers';

const S = 1793567000000;
/** Shaped exactly like flatten() saves it: compose-pic / compose-mask keys, base + 2 layers, one corner-pinned. */
function flattenShapedDoc(): ComposeDoc {
    let d = createComposeDoc(`compose-pic:cdoc-x:${BASE_LAYER_ID}:${S}`, 400, 300, 'cdoc-x');
    d = addLayer(d, { id: 'layer-a', name: 'Sky', mediaKey: `compose-pic:cdoc-x:layer-a:${S}`, maskMediaKey: `compose-mask:cdoc-x:layer-a:${S}`,
        transform: { x: 12, y: -8, scale: 0.5, rotate: 30, flipX: true } });
    d = addLayer(d, { id: 'layer-b', name: 'Sign', mediaKey: `compose-pic:cdoc-x:layer-b:${S}`, maskMediaKey: `compose-mask:cdoc-x:layer-b:${S}` });
    d = setCornerPin(d, 'layer-b', [{ x: 10, y: 20 }, { x: 200, y: 30 }, { x: 190, y: 160 }, { x: 15, y: 150 }]);
    d = setOpacity(d, 'layer-a', 0.6);
    d = setBlur(d, 'layer-b', 3);
    d = setVisible(d, 'layer-a', false);
    return d;
}
const sizes: Record<string, [number, number]> = { [BASE_LAYER_ID]: [400, 300], 'layer-a': [800, 600], 'layer-b': [120, 90] };
const fakeLoad = (drop?: string) => async (key: string) => {
    if (drop && key === drop) return null;
    const id = key.split(':')[2];
    const [width, height] = sizes[id];
    return { width, height, key };
};

describe('reopenComposeDoc · a flattened doc comes back exactly', () => {
    it('round trips JSON → validateComposeDoc → reopen with same ids, names, order, transforms, opacity, blur, visible', async () => {
        const doc = flattenShapedDoc();
        const parsed: unknown = JSON.parse(JSON.stringify(doc));
        validateComposeDoc(parsed);
        const h = await reopenComposeDoc(parsed, fakeLoad());
        const back = h.present.doc;
        expect(back.layers.map(l => l.id)).toEqual(['layer-a', 'layer-b']);
        expect(back.layers.map(l => l.name)).toEqual(['Sky', 'Sign']);
        expect(back.layers.map(l => l.transform)).toEqual(doc.layers.map(l => l.transform));
        expect(back.layers[1].transform.corners).toEqual([{ x: 10, y: 20 }, { x: 200, y: 30 }, { x: 190, y: 160 }, { x: 15, y: 150 }]);
        expect(back.layers.map(l => [l.opacity, l.blur, l.visible])).toEqual([[0.6, 0, false], [1, 3, true]]);
        expect(back).toEqual(doc);
        // Every piece at its REAL size, keyed by layer id; masks keyed by layer id.
        expect(Object.keys(h.present.pix).sort()).toEqual([BASE_LAYER_ID, 'layer-a', 'layer-b'].sort());
        expect(h.present.pix['layer-a']).toMatchObject({ width: 800, height: 600 });
        expect(h.present.masks['layer-b']).toMatchObject({ key: `compose-mask:cdoc-x:layer-b:${S}` });
    });
    it('is ONE starting step — undo cannot go below it', async () => {
        const h = await reopenComposeDoc(JSON.parse(JSON.stringify(flattenShapedDoc())), fakeLoad());
        expect(h.past).toEqual([]);
        expect(h.future).toEqual([]);
        expect(undoStep(h)).toBe(h);
    });
    it('a missing layer picture throws an error naming that layer — nothing half-loaded', async () => {
        await expect(reopenComposeDoc(flattenShapedDoc(), fakeLoad(`compose-pic:cdoc-x:layer-b:${S}`))).rejects.toThrow(/“Sign” picture/);
    });
    it('a missing mask names its layer too', async () => {
        await expect(reopenComposeDoc(flattenShapedDoc(), fakeLoad(`compose-mask:cdoc-x:layer-a:${S}`))).rejects.toThrow(/“Sky” mask/);
    });
    it('a loader that throws counts as missing, and a bad document is refused loudly', async () => {
        await expect(reopenComposeDoc(flattenShapedDoc(), async () => { throw new Error('gone'); })).rejects.toThrow(/base picture.*gone/);
        await expect(reopenComposeDoc({ id: 'x', layers: 'nope' }, fakeLoad())).rejects.toThrow(/Compose/);
    });
});

describe('Compose recipe', () => {
    it('reads "Compose · N layers · W×H" and carries the composeDocKey', () => {
        const patch = composeRecipePatch({ docKey: `compose-doc:cdoc-x:${S}`, layers: 2, width: 400, height: 300 });
        const r = { v: 1, app: 'storytown', tool: 'Layers', mode: 'layers', modelName: 'Nano Banana 2', prompt: 'x', references: [], createdAt: S, ...patch } as ImageRecipe;
        expect(recipeLine(r)).toBe('Compose · 2 layers · 400×300');
        expect(savedComposeDocKey(JSON.parse(JSON.stringify(r)))).toBe(`compose-doc:cdoc-x:${S}`);
        expect(savedComposeDocKey({ options: { composeDocKey: 'img:abc' } })).toBeNull();
        expect(savedComposeDocKey(undefined)).toBeNull();
    });
});

describe('isComposePart · the Bin hides Flatten pieces', () => {
    it('is true for the three prefixes and the three tags, false for a normal picture', () => {
        expect(isComposePart({ mediaKey: `compose-doc:cdoc-x:${S}` })).toBe(true);
        expect(isComposePart({ mediaKey: `compose-pic:cdoc-x:layer-a:${S}` })).toBe(true);
        expect(isComposePart({ mediaKey: `compose-mask:cdoc-x:layer-a:${S}` })).toBe(true);
        expect(isComposePart({ mediaKey: 'edit:abc', tags: ['compose-layer'] })).toBe(true);
        expect(isComposePart({ mediaKey: 'edit:abc', tags: ['compose-mask'] })).toBe(true);
        expect(isComposePart({ mediaKey: 'edit:abc', tags: ['compose-doc'] })).toBe(true);
        expect(isComposePart({ mediaKey: 'img:abc123' })).toBe(false);
        expect(isComposePart({ mediaKey: 'img:abc123', tags: ['hero'] })).toBe(false);
    });
});

describe('ComposeLayersPanel · saved layers offer', () => {
    const doc = createComposeDoc('pic:base', 100, 50, 'doc1');
    const noop = () => {};
    const api = (savedOffer: string | null) => ({
        ready: true, doc, viewDoc: doc, selectedId: BASE_LAYER_ID, setSelectedId: noop, tool: null, setTool: noop,
        brush: presetSettings('soft', 60), pickPreset: noop, setBrushNumber: noop, canUndo: false, canRedo: false,
        undo: noop, redo: noop, toggleVisible: noop, rename: noop, remove: noop, addFromPicture: noop, takes: [], takePick: false,
        busy: null, savedOffer, openSaved: async () => {}, startFresh: noop, layerSize: () => ({ w: 100, h: 50 }),
        transformMode: 'move', previewRef: { current: null }, onPointerDown: noop, onPointerMove: noop, onPointerUp: noop,
    }) as unknown as ComposeLayersApi;
    it('shows "Saved layers: Open · Start fresh" for a Compose version', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeLayersPanel, { api: api(`compose-doc:cdoc-x:${S}`) }));
        expect(html).toContain('Saved layers:');
        expect(html).toContain('>Open<');
        expect(html).toContain('>Start fresh<');
        expect(html).not.toMatch(/type="checkbox"|role="switch"/);
    });
    it('shows nothing about saved layers otherwise', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeLayersPanel, { api: api(null) }));
        expect(html).not.toContain('Saved layers');
        expect(html).not.toContain('Start fresh');
    });
});
