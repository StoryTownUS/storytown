import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addLayer, createComposeDoc, setVisible, setOpacity, setColorMatch, setTransform, validateComposeDoc } from '@/lib/compose-doc';
import { BASE_LAYER_ID } from '@/lib/compose-add-layer';
import {
    dropIndex, duplicateLayerDoc, flattenPlan, layerBelow, layerCommandBlock, layerMenuItems, layerShortcut, mergeDownPlan,
    newEmptyLayerDoc, nextLayerName, reorderLayerDoc, stepLayerDoc,
} from '@/lib/compose-layer-ops';
import { presetSettings } from '@/lib/compose-brush';
import { ComposeLayerList, ComposeToolSettings, type ComposeLayersApi } from '@/components/image-editor/ComposeLayers';

// Bottom → top: A, B, C.
const doc0 = () => {
    let d = createComposeDoc('shot-img:p:s:base', 200, 100, 'doc');
    for (const id of ['A', 'B', 'C']) d = addLayer(d, { id, mediaKey: `compose-pic:doc:${id}`, name: `Layer ${id === 'A' ? 1 : id === 'B' ? 2 : 3}` });
    return d;
};
const ids = (d: ReturnType<typeof doc0>) => d.layers.map(l => l.id);

describe('compose-layer-ops — Job 39 layers work as layers', () => {
    it('New layer: empty, named Layer N+1, straight above the active layer (the base → bottom)', () => {
        const d = newEmptyLayerDoc(doc0(), { id: 'N', mediaKey: 'compose-pic:doc:N', aboveId: 'A' });
        expect(ids(d)).toEqual(['A', 'N', 'B', 'C']);
        expect(d.layers[1]).toMatchObject({ name: 'Layer 4', opacity: 1, visible: true });
        expect(ids(newEmptyLayerDoc(doc0(), { id: 'N', mediaKey: 'compose-pic:doc:N', aboveId: BASE_LAYER_ID }))).toEqual(['N', 'A', 'B', 'C']);
        validateComposeDoc(d);
    });
    it('nextLayerName never reuses a number', () => {
        const d = { ...doc0(), layers: doc0().layers.filter(l => l.id !== 'A') };
        expect(nextLayerName(d)).toBe('Layer 4');
    });
    it('Duplicate: settings copied, "copy" name, straight above; the base duplicates as "Picture copy" at the bottom', () => {
        let d = setOpacity(doc0(), 'A', 0.5);
        d = setColorMatch(d, 'A', 40);
        d = setTransform(d, 'A', { x: 12, rotate: 30 });
        const out = duplicateLayerDoc(d, 'A', { id: 'A2', mediaKey: 'compose-pic:doc:A2' });
        expect(ids(out)).toEqual(['A', 'A2', 'B', 'C']);
        expect(out.layers[1]).toMatchObject({ name: 'Layer 1 copy', opacity: 0.5, colorMatch: 40, transform: { x: 12, rotate: 30 } });
        expect(out.layers[1].maskMediaKey).toBeUndefined();
        expect(out.layers[1].transform).not.toBe(d.layers[0].transform);
        const b = duplicateLayerDoc(doc0(), BASE_LAYER_ID, { id: 'P', mediaKey: 'compose-pic:doc:P' });
        expect(ids(b)).toEqual(['P', 'A', 'B', 'C']);
        expect(b.layers[0].name).toBe('Picture copy');
        expect(() => duplicateLayerDoc(doc0(), 'A', { id: 'B', mediaKey: 'compose-pic:doc:B' })).toThrow(/already exists/);
    });
    it('Drag to reorder: lands on the target row; the base row = the bottom; same slot = same doc', () => {
        const d = doc0();
        expect(ids(reorderLayerDoc(d, 'C', dropIndex(d, 'A')))).toEqual(['C', 'A', 'B']);
        expect(ids(reorderLayerDoc(d, 'A', dropIndex(d, 'C')))).toEqual(['B', 'C', 'A']);
        expect(ids(reorderLayerDoc(d, 'B', dropIndex(d, BASE_LAYER_ID)))).toEqual(['B', 'A', 'C']);
        expect(reorderLayerDoc(d, 'B', 1)).toBe(d);
    });
    it('Bring forward / Send backward + their limits', () => {
        const d = doc0();
        expect(ids(stepLayerDoc(d, 'A', 'forward'))).toEqual(['B', 'A', 'C']);
        expect(ids(stepLayerDoc(d, 'C', 'backward'))).toEqual(['A', 'C', 'B']);
        expect(() => stepLayerDoc(d, 'C', 'forward')).toThrow(/top layer/);
        expect(() => stepLayerDoc(d, 'A', 'backward')).toThrow(/above the picture/);
        expect(layerCommandBlock(d, BASE_LAYER_ID, 'forward')).toMatch(/bottom/);
    });
    it('Merge down onto a layer: raster = see-through base + [lower, upper]; lower keeps id + name, reset to identity', () => {
        let d = setOpacity(doc0(), 'B', 0.4);
        d = setTransform(d, 'B', { x: 5, scale: 2 });
        const plan = mergeDownPlan(d, 'C', 'compose-pic:doc:see-through');
        expect(plan.into).toBe('B');
        expect(plan.raster.baseMediaKey).toBe('compose-pic:doc:see-through');
        expect(plan.raster.layers.map(l => l.id)).toEqual(['B', 'C']);
        expect(plan.raster.layers[0].opacity).toBe(0.4); // drawn as it looks
        const next = plan.next('compose-pic:doc:B-merged');
        expect(ids(next)).toEqual(['A', 'B']);
        expect(next.layers[1]).toMatchObject({ id: 'B', name: 'Layer 2', mediaKey: 'compose-pic:doc:B-merged', opacity: 1, blur: 0, transform: { x: 0, y: 0, scale: 1, rotate: 0 } });
        validateComposeDoc(next);
    });
    it('Merge down of the bottom layer goes into the picture (real base, layer removed)', () => {
        const plan = mergeDownPlan(doc0(), 'A', 'x');
        expect(plan.into).toBe(BASE_LAYER_ID);
        expect(plan.raster.baseMediaKey).toBe('shot-img:p:s:base');
        expect(plan.raster.layers.map(l => l.id)).toEqual(['A']);
        expect(ids(plan.next(''))).toEqual(['B', 'C']);
        expect(layerBelow(doc0(), 'A')).toBe(BASE_LAYER_ID);
    });
    it('Merge down refuses hidden layers and the base, loudly', () => {
        expect(() => mergeDownPlan(setVisible(doc0(), 'C', false), 'C', 'x')).toThrow(/hidden/);
        expect(() => mergeDownPlan(setVisible(doc0(), 'B', false), 'C', 'x')).toThrow(/below\) is hidden/);
        expect(() => mergeDownPlan(doc0(), BASE_LAYER_ID, 'x')).toThrow(/nothing below/);
    });
    it('Flatten: whole doc rastered, only the base left, hidden layers counted as discarded', () => {
        const d = setVisible(doc0(), 'B', false);
        const p = flattenPlan(d);
        expect(p.raster).toBe(d);
        expect(p.next.layers).toEqual([]);
        expect(p.dropped).toBe(1);
        expect(() => flattenPlan(p.next)).toThrow(/Nothing to flatten/);
    });
    it('menu: Photoshop words + keys, Hide ↔ Show, base items dimmed with a reason', () => {
        const items = layerMenuItems(setVisible(doc0(), 'B', false), 'B');
        expect(items.map(i => i.label)).toEqual(['New layer', 'Duplicate layer', 'Delete layer', 'Rename layer…', 'Show layer', 'Bring forward', 'Send backward', 'Merge down', 'Flatten image']);
        expect(items.find(i => i.cmd === 'duplicate')!.keys).toBe('Ctrl+J');
        expect(items.find(i => i.cmd === 'mergeDown')!.disabled).toMatch(/hidden/);
        const base = layerMenuItems(doc0(), BASE_LAYER_ID);
        expect(base.find(i => i.cmd === 'delete')!.disabled).toMatch(/base/);
        expect(base.find(i => i.cmd === 'duplicate')!.disabled).toBeNull();
    });
    it('Photoshop keys', () => {
        const k = (key: string, code: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) =>
            layerShortcut({ key, code, ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, ...mods });
        expect(k('j', 'KeyJ')).toBe('duplicate');
        expect(k('e', 'KeyE')).toBe('mergeDown');
        expect(k(']', 'BracketRight')).toBe('forward');
        expect(k('[', 'BracketLeft')).toBe('backward');
        expect(k('N', 'KeyN', { shiftKey: true, altKey: true })).toBe('new');
        expect(k('j', 'KeyJ', { ctrlKey: false, metaKey: true })).toBe('duplicate');
        expect(k('j', 'KeyJ', { ctrlKey: false })).toBeNull();
        expect(k('E', 'KeyE', { shiftKey: true })).toBeNull();
        expect(k('z', 'KeyZ')).toBeNull();
    });
});

describe('ComposeLayerList + Properties · Job 39 render', () => {
    const noop = () => {};
    const doc = setOpacity(addLayer(createComposeDoc('pic:base', 100, 50, 'doc1'), { id: 'L1', mediaKey: 'pic:L1', name: 'Sky' }), 'L1', 0.6);
    const api = {
        ready: true, doc, viewDoc: doc, selectedId: 'L1', setSelectedId: noop, tool: null, setTool: noop,
        brush: presetSettings('soft', 60), pickPreset: noop, setBrushNumber: noop, canUndo: false, canRedo: false,
        undo: noop, redo: noop, toggleVisible: noop, rename: noop, remove: noop, addFromPicture: noop,
        takes: [], takePick: false, setTakePick: noop, busy: null, savedOffer: null, layerSize: () => ({ w: 1, h: 1 }),
        runLayerCommand: noop, reorderTo: noop, previewLayerOpacity: noop, commitLayerOpacity: noop,
        renamingId: null, setRenamingId: noop, menu: null, openMenu: noop, closeMenu: noop,
    } as unknown as ComposeLayersApi;
    const list = renderToStaticMarkup(React.createElement(ComposeLayerList, { api }));
    it('eye per layer, active row marked, rows draggable (not the base), opacity shown when < 100 %', () => {
        expect(list).toContain('aria-label="Hide Sky"');
        expect(list).toMatch(/data-layer-id="L1" role="option" aria-selected="true" class="iel-layers-item is-on"[^>]*draggable="true"/);
        expect(list).toMatch(/data-layer-id="base"[^>]*draggable="false"/);
        expect(list).toContain('>60%<');
    });
    it('panel words: New · Duplicate · Delete · Merge down · Flatten', () => {
        for (const w of ['>New<', '>Duplicate<', '>Delete<', '>Merge down<', '>Flatten<']) expect(list).toContain(w);
        expect(list).toContain('title="Duplicate (Ctrl+J)"');
    });
    it('Properties shows the picked layer’s opacity %', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeToolSettings, { api, tool: 'move' }));
        expect(html).toContain('<span>Layer opacity</span>');
        expect(html).toContain('aria-valuenow="60"');
        const baseHtml = renderToStaticMarkup(React.createElement(ComposeToolSettings, { api: { ...api, selectedId: BASE_LAYER_ID }, tool: 'move' }));
        expect(baseHtml).not.toContain('Layer opacity');
    });
});
