import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { BASE_LAYER_ID, addImageLayerDoc, alphaToMask, cutOutLayerDoc, fitLayerTransform } from '@/lib/compose-add-layer';
import { addLayer, createComposeDoc, getLayer } from '@/lib/compose-doc';
import { pushStep, startHistory, undoStep, type ComposeStep } from '@/lib/compose-history';
import { presetSettings } from '@/lib/compose-brush';
import { ComposeLayersPanel, type ComposeLayersApi } from '@/components/image-editor/ComposeLayers';

describe('fitLayerTransform · centred, scale ≤ 1, aspect kept', () => {
    it('wide 4000×1000 into 2048×1152 fits the width', () => {
        const t = fitLayerTransform(4000, 1000, 2048, 1152);
        expect(t.x).toBe(0);
        expect(t.y).toBe(0);
        expect(t.scale).toBeCloseTo(2048 / 4000);
        expect(4000 * t.scale).toBeLessThanOrEqual(2048 + 1e-9);
        expect(1000 * t.scale).toBeLessThanOrEqual(1152);
        expect(t.rotate).toBe(0);
        expect(t.flipX || t.flipY).toBe(false);
    });
    it('tall 1000×3000 into 2048×1152 fits the height', () => {
        const t = fitLayerTransform(1000, 3000, 2048, 1152);
        expect(t.scale).toBeCloseTo(1152 / 3000);
        expect(3000 * t.scale).toBeCloseTo(1152);
        expect(1000 * t.scale).toBeLessThanOrEqual(2048);
    });
    it('smaller than the picture → scale 1 (never blown up)', () => {
        expect(fitLayerTransform(300, 200, 2048, 1152).scale).toBe(1);
    });
    it('junk sizes throw', () => {
        expect(() => fitLayerTransform(0, 10, 100, 100)).toThrow(/above 0/);
        expect(() => fitLayerTransform(10, NaN, 100, 100)).toThrow(/above 0/);
    });
});

describe('alphaToMask · small alpha → full-size mask', () => {
    // 2×1 RGBA: left pixel opaque, right transparent
    const small = new Uint8ClampedArray([10, 20, 30, 255, 1, 2, 3, 0]);
    it('keeps size = layer size, white RGB, alpha from the picture (nearest)', () => {
        const m = alphaToMask(small, 2, 1, 4, 2, { mode: 'nearest' });
        expect(m.length).toBe(4 * 2 * 4);
        const alphas = Array.from({ length: 8 }, (_, i) => m[i * 4 + 3]);
        expect(alphas).toEqual([255, 255, 0, 0, 255, 255, 0, 0]);
        expect([m[0], m[1], m[2]]).toEqual([255, 255, 255]);
    });
    it('bilinear makes a soft edge between the two, same size', () => {
        const m = alphaToMask(small, 2, 1, 4, 1);
        expect(m.length).toBe(16);
        const a = [m[3], m[7], m[11], m[15]];
        expect(a[0]).toBe(255);
        expect(a[3]).toBe(0);
        expect(a[1]).toBeGreaterThan(a[2]);
        expect(a[1]).toBeLessThanOrEqual(255);
    });
    it('keep: earlier erasing survives (alphas multiply)', () => {
        const keep = new Uint8ClampedArray(4 * 2 * 4).fill(255);
        keep[3] = 0; // first pixel erased already
        const m = alphaToMask(small, 2, 1, 4, 2, { mode: 'nearest', keep });
        expect(m[3]).toBe(0);
        expect(m[7]).toBe(255);
    });
    it('wrong pixel counts throw (loud)', () => {
        expect(() => alphaToMask(new Uint8ClampedArray(4), 2, 1, 4, 2)).toThrow(/expected 8/);
        expect(() => alphaToMask(small, 2, 1, 0, 2)).toThrow(/layer size/);
    });
});

describe('cutOutLayerDoc · new layer above, source hidden, base refused', () => {
    const base = createComposeDoc('compose-pic:d:base', 2048, 1152, 'd');
    const doc = addLayer(addLayer(base, { id: 'A', mediaKey: 'compose-pic:d:A', name: 'Sky' }), { id: 'B', mediaKey: 'compose-pic:d:B', name: 'Hat' });
    it('a cut-out on the base id throws', () => {
        expect(() => cutOutLayerDoc(doc, BASE_LAYER_ID, 'X', 'compose-pic:d:X')).toThrow(/base/);
    });
    it('puts "<name> cut out" straight above the source and hides (not deletes) it', () => {
        const d = cutOutLayerDoc(doc, 'A', 'X', 'compose-pic:d:X');
        expect(d.layers.map(l => l.id)).toEqual(['A', 'X', 'B']);
        expect(getLayer(d, 'X').name).toBe('Sky cut out');
        expect(getLayer(d, 'A').visible).toBe(false);
        expect(getLayer(d, 'X').visible).toBe(true);
        expect(getLayer(d, 'X').transform).toEqual(getLayer(d, 'A').transform);
    });
    it('unknown id throws', () => {
        expect(() => cutOutLayerDoc(doc, 'nope', 'X', 'compose-pic:d:X')).toThrow(/no layer/);
    });
});

describe('addImageLayerDoc · one history step, found by id', () => {
    it('adds the layer fit inside the base as ONE undo step', () => {
        const d0 = createComposeDoc('compose-pic:d:base', 2048, 1152, 'd');
        const s0: ComposeStep = { doc: d0, masks: {}, pix: {}, label: 'Open' };
        const d1 = addImageLayerDoc(d0, { id: 'L9', name: 'Take C', mediaKey: 'compose-pic:d:L9', width: 4000, height: 1000 });
        const h = pushStep(startHistory(s0), { doc: d1, masks: { L9: 'mask' }, pix: { L9: 'pix' }, label: 'Add Take C' });
        expect(h.past.length).toBe(1);
        const l = getLayer(h.present.doc, 'L9');
        expect(l.name).toBe('Take C');
        expect(l.transform.scale).toBeCloseTo(2048 / 4000);
        expect(h.present.pix.L9).toBe('pix');
        expect(undoStep(h).present.doc.layers).toEqual([]);
    });
    it('refuses a URL as the key (durable rule)', () => {
        const d0 = createComposeDoc('compose-pic:d:base', 100, 100, 'd');
        expect(() => addImageLayerDoc(d0, { id: 'x', name: 'f', mediaKey: 'blob:http://x/1', width: 10, height: 10 })).toThrow(/MediaKey/);
    });
});

describe('ComposeLayersPanel · Add layer + Cut out words', () => {
    afterEach(() => vi.restoreAllMocks());
    it('shows Bin · Take · Computer and Cut out, no boxes/toggles, no paid calls', () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in tests'));
        const doc = addLayer(createComposeDoc('compose-pic:d:base', 100, 50, 'd'), { id: 'L1', mediaKey: 'compose-pic:d:L1', name: 'Sky' });
        const noop = () => {};
        const api = {
            ready: true, doc, selectedId: 'L1', setSelectedId: noop, tool: 'eraser', setTool: noop,
            brush: presetSettings('soft', 60), pickPreset: noop, setBrushNumber: noop, canUndo: false, canRedo: false,
            undo: noop, redo: noop, toggleVisible: noop, rename: noop, remove: noop, addFromPicture: noop,
            addLayerFromImage: async () => {}, addFromBin: async () => {}, addFromFile: async () => {},
            takes: [{ url: 'u1', name: 'Take A' }], takePick: true, setTakePick: noop, pickTake: noop,
            busy: 'Cutting out…', cutOut: async () => {},
            flatten: async () => ({ url: '', docKey: '', width: 0, height: 0 }), previewRef: { current: null },
            onPointerDown: noop, onPointerMove: noop, onPointerUp: noop,
        } as unknown as ComposeLayersApi;
        const html = renderToStaticMarkup(React.createElement(ComposeLayersPanel, { api }));
        expect(html).toContain('+ Add layer');
        expect(html).toContain('>Bin<');
        expect(html).toContain('>Take<');
        expect(html).toContain('>Computer<');
        expect(html).toContain('>Cut out<');
        expect(html).toContain('Cutting out…');
        expect(html).toContain('accept="image/*"');
        expect(html).toContain('Click a version in the strip below');
        expect(html).not.toMatch(/type="checkbox"|role="switch"|type="range"/);
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});
