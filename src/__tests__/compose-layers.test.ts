import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import {
    BRUSH_PRESETS, applyMaskDab, clampBrush, clientToPicture, dabAlpha, fullMask, maskCompositeOp, matchPreset,
    paintBlurDab, presetSettings, strokeDabs, strokeParams,
} from '@/lib/compose-brush';
import { pushStep, redoStep, startHistory, undoStep, prunePixels, type ComposeStep } from '@/lib/compose-history';
import { addLayer, createComposeDoc, removeLayer, renameLayer, setVisible } from '@/lib/compose-doc';
import { ComposeLayersPanel, type ComposeLayersApi } from '@/components/image-editor/ComposeLayers';

describe('compose-brush · preset → stroke params', () => {
    it('Hard is a hard edge at full strength', () => {
        const p = strokeParams(presetSettings('hard', 40));
        expect(p).toEqual({ radius: 20, inner: 20, alpha: 1, spacingPx: 6 });
    });
    it('Soft fades the outer 60% of the radius', () => {
        const p = strokeParams(presetSettings('soft', 100));
        expect(p.radius).toBe(50);
        expect(p.inner).toBeCloseTo(20);
        expect(p.alpha).toBe(1);
    });
    it('Airbrush is all falloff and builds up slowly (strength × flow)', () => {
        const p = strokeParams(presetSettings('airbrush', 50));
        expect(p.inner).toBe(0);
        expect(p.alpha).toBeCloseTo(0.25 * 0.25);
        expect(p.spacingPx).toBeCloseTo(4);
    });
    it('picking a preset keeps the size; the matching preset word lights', () => {
        const s = presetSettings('airbrush', 77);
        expect(s.size).toBe(77);
        expect(matchPreset(s)).toBe('airbrush');
        expect(matchPreset({ softness: 33, strength: 50 })).toBeNull();
        expect(Object.keys(BRUSH_PRESETS)).toEqual(['hard', 'soft', 'airbrush']);
    });
    it('clamps numbers to their limits and throws on junk', () => {
        expect(clampBrush('size', 9999)).toBe(300);
        expect(clampBrush('strength', 0)).toBe(1);
        expect(() => clampBrush('size', NaN)).toThrow(/number/);
        expect(() => strokeParams({ size: 0, softness: 0, strength: 100, flow: 1, spacing: 0.1 })).toThrow(/above 0/);
    });
    it('dabAlpha: full in the core, linear to 0 at the rim', () => {
        const p = { radius: 10, inner: 5, alpha: 0.8, spacingPx: 1 };
        expect(dabAlpha(0, p)).toBe(0.8);
        expect(dabAlpha(7.5, p)).toBeCloseTo(0.4);
        expect(dabAlpha(10, p)).toBe(0);
    });
    it('strokeDabs: evenly spaced, carry keeps spacing across segments', () => {
        const a = strokeDabs({ x: 0, y: 0 }, { x: 10, y: 0 }, 4);
        expect(a.dabs.map(d => d.x)).toEqual([4, 8]);
        expect(a.carry).toBeCloseTo(2);
        const b = strokeDabs({ x: 10, y: 0 }, { x: 20, y: 0 }, 4, a.carry);
        expect(b.dabs.map(d => d.x)).toEqual([12, 16, 20]);
        expect(() => strokeDabs({ x: 0, y: 0 }, { x: 1, y: 1 }, 0)).toThrow();
    });
    it('maps a pointer on a contain-fit box to real picture pixels', () => {
        // 2000×1000 picture in a 400×400 box → scale 0.2, letterboxed 100px top
        const pt = clientToPicture(200, 200, { left: 0, top: 0, width: 400, height: 400 }, 2000, 1000);
        expect(pt).toEqual({ x: 1000, y: 500 });
    });
});

describe('compose-brush · Eraser / Restore on a mask (pure pixels)', () => {
    const at = (m: ReturnType<typeof fullMask>, x: number, y: number) => m.data[(y * m.width + x) * 4 + 3];
    it('composites match the Inpaint brush: eraser = destination-out, restore = source-over', () => {
        expect(maskCompositeOp('eraser')).toBe('destination-out');
        expect(maskCompositeOp('restore')).toBe('source-over');
    });
    it('Hard eraser clears the centre and leaves the far corner alone', () => {
        const m = fullMask(20, 20);
        applyMaskDab(m, 10, 10, strokeParams(presetSettings('hard', 8)), 'eraser');
        expect(at(m, 10, 10)).toBe(0);
        expect(at(m, 0, 0)).toBe(255);
    });
    it('Soft eraser leaves a partial edge', () => {
        const m = fullMask(40, 40);
        applyMaskDab(m, 20, 20, strokeParams(presetSettings('soft', 30)), 'eraser');
        const edge = at(m, 20 + 11, 20);
        expect(at(m, 20, 20)).toBe(0);
        expect(edge).toBeGreaterThan(0);
        expect(edge).toBeLessThan(255);
    });
    it('Restore paints the erased spot back', () => {
        const m = fullMask(20, 20);
        const p = strokeParams(presetSettings('hard', 8));
        applyMaskDab(m, 10, 10, p, 'eraser');
        applyMaskDab(m, 10, 10, p, 'restore');
        expect(at(m, 10, 10)).toBe(255);
    });
    it('Airbrush builds up over repeated dabs', () => {
        const m = fullMask(20, 20);
        const p = strokeParams(presetSettings('airbrush', 10));
        applyMaskDab(m, 10, 10, p, 'eraser');
        const one = at(m, 10, 10);
        applyMaskDab(m, 10, 10, p, 'eraser');
        expect(one).toBeLessThan(255);
        expect(at(m, 10, 10)).toBeLessThan(one);
    });
});

describe('compose-brush · Blur never silently no-ops', () => {
    it('throws a plain error when ctx.filter is unsupported', () => {
        const ctx = { save() {}, restore() {} } as unknown as CanvasRenderingContext2D; // no `filter`
        expect(() => paintBlurDab(ctx, {} as CanvasImageSource, 5, 5, strokeParams(presetSettings('soft', 10)))).toThrow(/can’t blur/);
    });
    it('throws when the browser ignores the filter value', () => {
        const ctx = { filter: 'none', save() {}, restore() {} } as unknown as CanvasRenderingContext2D;
        Object.defineProperty(ctx, 'filter', { get: () => 'none', set: () => {} });
        expect(() => paintBlurDab(ctx, {} as CanvasImageSource, 5, 5, strokeParams(presetSettings('soft', 10)))).toThrow(/can’t blur/);
    });
});

describe('compose-history · undo/redo of layer ops by id', () => {
    const base = createComposeDoc('pic:base', 100, 50, 'doc1');
    const step = (doc: typeof base, label: string, masks: Record<string, number> = {}): ComposeStep<number> => ({ doc, masks, pix: {}, label });
    it('add → rename → hide → delete, then undo all the way back and redo', () => {
        let h = startHistory(step(base, 'Open'));
        const d1 = addLayer(base, { id: 'L1', mediaKey: 'pic:L1', name: 'Layer 1' });
        h = pushStep(h, step(d1, 'New layer'));
        const d2 = addLayer(d1, { id: 'L2', mediaKey: 'pic:L2', name: 'Layer 2' });
        h = pushStep(h, step(d2, 'New layer'));
        h = pushStep(h, step(renameLayer(d2, 'L1', 'Sky'), 'Rename'));
        h = pushStep(h, step(setVisible(h.present.doc, 'L2', false), 'Hide'));
        h = pushStep(h, step(removeLayer(h.present.doc, 'L1'), 'Delete'));
        expect(h.present.doc.layers.map(l => l.id)).toEqual(['L2']);

        h = undoStep(h); // undo delete
        expect(h.present.doc.layers.find(l => l.id === 'L1')?.name).toBe('Sky');
        h = undoStep(h); // undo hide
        expect(h.present.doc.layers.find(l => l.id === 'L2')?.visible).toBe(true);
        h = undoStep(h); // undo rename
        expect(h.present.doc.layers.find(l => l.id === 'L1')?.name).toBe('Layer 1');
        h = redoStep(redoStep(h));
        expect(h.present.doc.layers.find(l => l.id === 'L2')?.visible).toBe(false);
        expect(h.future).toHaveLength(1);
        // a new step after undo drops redo
        h = pushStep(undoStep(h), step(h.present.doc, 'Stroke'));
        expect(h.future).toHaveLength(0);
    });
    it('strokes keep their mask snapshot per layer id; undo past the start is a no-op', () => {
        let h = startHistory(step(base, 'Open'));
        h = pushStep(h, step(base, 'Eraser', { L1: 1 }));
        h = pushStep(h, step(base, 'Eraser', { L1: 2 }));
        h = undoStep(h);
        expect(h.present.masks.L1).toBe(1);
        h = undoStep(undoStep(h));
        expect(h.past).toHaveLength(0);
        expect(h.present.label).toBe('Open');
    });
    it('caps history and prunes snapshots of deleted layers', () => {
        let h = startHistory(step(base, 's0'));
        for (let i = 1; i <= 5; i++) h = pushStep(h, step(base, `s${i}`), 3);
        expect(h.past.map(s => s.label)).toEqual(['s2', 's3', 's4']);
        expect(prunePixels({ a: 1, b: 2 }, ['b'])).toEqual({ b: 2 });
    });
});

describe('ComposeLayersPanel · plain text render', () => {
    const doc = addLayer(createComposeDoc('pic:base', 100, 50, 'doc1'), { id: 'L1', mediaKey: 'pic:L1', name: 'Sky' });
    const noop = () => {};
    const api = {
        ready: true, doc, selectedId: 'L1', setSelectedId: noop, tool: 'eraser', setTool: noop,
        brush: presetSettings('soft', 60), pickPreset: noop, setBrushNumber: noop, canUndo: false, canRedo: false,
        undo: noop, redo: noop, toggleVisible: noop, rename: noop, remove: noop, addFromPicture: noop,
        flatten: async () => ({ url: '', docKey: '', width: 0, height: 0 }), previewRef: { current: null },
        onPointerDown: noop, onPointerMove: noop, onPointerUp: noop,
    } as unknown as ComposeLayersApi;
    const html = renderToStaticMarkup(React.createElement(ComposeLayersPanel, { api }));
    it('lists layers top-first with the base last, and the save notice', () => {
        expect(html.indexOf('Sky')).toBeLessThan(html.indexOf('Picture'));
        expect(html).toContain('Not saved to the shot until Save as new version');
    });
    it('Job 38 — Size · Hardness · Opacity · Flow as plain numbers (no preset words, no sliders)', () => {
        for (const w of ['Size', 'Hardness', 'Opacity', 'Flow']) expect(html).toContain(`<span>${w}</span>`);
        expect(html).toContain('aria-valuenow="60"'); // Size 60 px
        expect(html).toContain('aria-valuenow="40"'); // Soft = Hardness 40 %
        expect(html).not.toContain('>Airbrush<');
        expect(html).not.toMatch(/type="checkbox"|role="switch"|type="range"/);
    });
});
