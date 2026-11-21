// Job 40 — the selection panel + stage overlay render (plain words + numbers, marching ants).
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { createComposeDoc } from '@/lib/compose-doc';
import { rectSel } from '@/lib/compose-selection';
import { DragNumber } from '@/components/image-editor/ComposeLayers';
import { ComposeSelectionOverlay, ComposeSelectionSettings } from '@/components/image-editor/ComposeSelection';

const doc = createComposeDoc('k', 40, 30, 'd1');
const base = {
    viewDoc: doc, selMode: 'new' as const, feather: 0, marqueeShape: 'rect' as const, lassoKind: 'free' as const,
    setSelMode: () => {}, setFeather: () => {}, setMarqueeShape: () => {}, setLassoKind: () => {},
    runSelectionKey: () => true, applySelectionShape: () => {},
};

describe('ComposeSelectionSettings', () => {
    it('Marquee: shape words, mode words, Feather px, size, commands dimmed with no selection', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeSelectionSettings, { api: { ...base, selection: null }, tool: 'marquee', DragNumber }));
        for (const w of ['Rectangle', 'Ellipse', 'New', 'Add', 'Subtract', 'Feather', '0 px', 'Deselect', 'Inverse', 'Layer via copy', 'Layer via cut']) expect(html).toContain(w);
        expect(html).toContain('none');
        expect(html).toMatch(/aria-disabled="true"[^>]*>Deselect</);
        expect(html).not.toMatch(/<input|<select|class="st-select/);
    });
    it('Lasso: Lasso / Polygonal words; a selection shows its size and live commands', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeSelectionSettings, {
            api: { ...base, lassoKind: 'poly' as const, selection: rectSel(40, 30, { x0: 2, y0: 3, x1: 12, y1: 8 }) }, tool: 'lasso', DragNumber,
        }));
        expect(html).toContain('Polygonal');
        expect(html).toContain('10×5');
        expect(html).not.toMatch(/aria-disabled="true"[^>]*>Deselect</);
    });
});

describe('ComposeSelectionOverlay', () => {
    it('marching ants over the picture (doc px viewBox); pointer-through unless a selection tool is picked', () => {
        const sel = rectSel(40, 30, { x0: 2, y0: 3, x1: 6, y1: 7 });
        const idle = renderToStaticMarkup(React.createElement(ComposeSelectionOverlay, { api: { ...base, selection: sel }, tool: null }));
        expect(idle).toContain('viewBox="0 0 40 30"');
        expect(idle).toContain('iel-sel-ants');
        expect(idle).toContain('M2 3H6');
        expect(idle).not.toContain('is-drawing');
        const drawing = renderToStaticMarkup(React.createElement(ComposeSelectionOverlay, { api: { ...base, selection: null }, tool: 'marquee' }));
        expect(drawing).toContain('is-drawing');
        expect(drawing).not.toContain('iel-sel-ants');
    });
});

describe('Job 41 — Magic wand / Quick selection panel + overlay', () => {
    const smart = { ...base, selection: null, tolerance: 32, contiguous: true, sampleAll: false, quickSize: 30, quickHardness: 100 };
    it('Magic wand: Tolerance number, Contiguous + Sample all layers as plain words, Job 40 Mode + Feather', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeSelectionSettings, { api: { ...smart, wandKind: 'magic' as const }, tool: 'wand', DragNumber }));
        for (const w of ['Magic wand', 'Quick selection', 'Tolerance', '32', 'Contiguous', 'Sample all layers', 'New', 'Add', 'Subtract', 'Feather']) expect(html).toContain(w);
        expect(html).not.toContain('Hardness');
        expect(html).not.toMatch(/<input|<select|class="st-select/);
    });
    it('Quick selection: brush Size + Hardness, no Tolerance', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeSelectionSettings, { api: { ...smart, wandKind: 'quick' as const }, tool: 'wand', DragNumber }));
        for (const w of ['Size', '30 px', 'Hardness', '100%', 'Alt = subtract']) expect(html).toContain(w);
        expect(html).not.toContain('Tolerance');
    });
    it('the overlay takes the pointer for the wand; a live Quick stroke shows its ants', () => {
        const preview = rectSel(40, 30, { x0: 1, y0: 1, x1: 5, y1: 5 });
        const html = renderToStaticMarkup(React.createElement(ComposeSelectionOverlay, { api: { ...base, selection: null, wandKind: 'quick' as const, quickPreview: preview }, tool: 'wand' }));
        expect(html).toContain('is-drawing');
        expect(html).toContain('is-quick');
        expect(html).toContain('iel-sel-ants');
    });
});
