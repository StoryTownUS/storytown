// Job 42 — Free transform panel / handles + Expand / Contract words render (plain words + numbers).
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { createComposeDoc, transformCorners, type ComposeDoc } from '@/lib/compose-doc';
import { rectSel } from '@/lib/compose-selection';
import { FREE_IDENTITY, boxFrame, freeFrame } from '@/lib/compose-free-transform';
import { DragNumber, ComposeMoveSettings } from '@/components/image-editor/ComposeLayers';
import { ComposeSelectionSettings } from '@/components/image-editor/ComposeSelection';
import { ComposeFreeTransformHandles, ComposeFreeTransformPanel, type FreeSession } from '@/components/image-editor/ComposeFreeTransform';

const T0 = { x: 0, y: 0, scale: 1, rotate: 0, flipX: false, flipY: false };
const doc: ComposeDoc = {
    ...createComposeDoc('k', 400, 300, 'd1'),
    layers: [{ id: 'L1', name: 'Layer 1', mediaKey: 'k1', visible: true, opacity: 1, transform: { ...T0 } } as ComposeDoc['layers'][number]],
};
const q = transformCorners(T0, 100, 50, 400, 300);
const session = (floated = false): FreeSession => ({
    id: 'L1', t0: T0, layerQuad: q, frame: floated ? boxFrame({ x0: 10, y0: 10, x1: 60, y1: 40 }) : freeFrame(q),
    s: { ...FREE_IDENTITY, sx: 1.5, sy: 0.75, rot: -30 },
    base: { doc, pix: {}, masks: {}, label: 'x' }, floated, from: { doc, pix: {}, masks: {}, label: 'x' },
});
const noop = () => {};

describe('ComposeFreeTransformPanel', () => {
    it('W % · H % · Angle ° as plain numbers + Apply · Cancel words, no inputs', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeFreeTransformPanel, {
            api: { freeTransform: session(), setFreeState: noop, applyFreeTransform: noop, cancelFreeTransform: noop, freeWarning: null }, DragNumber,
        }));
        for (const w of ['Free transform', '150%', '75%', '-30°', 'Apply', 'Cancel', 'Enter applies']) expect(html).toContain(w);
        expect(html).not.toMatch(/<input|<select|class="st-select/);
    });
    it('says "selection" for a floated piece; nothing when no session', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeFreeTransformPanel, { api: { freeTransform: session(true), setFreeState: noop }, DragNumber }));
        expect(html).toContain('Free transform · selection');
        expect(renderToStaticMarkup(React.createElement(ComposeFreeTransformPanel, { api: { freeTransform: null }, DragNumber }))).toBe('');
    });
});

describe('ComposeFreeTransformHandles', () => {
    const api = { viewDoc: doc, selectedId: 'L1', tool: null, layerSize: () => ({ w: 100, h: 50 }), previewOp: noop, commitOp: noop };
    it('live: box + 8 handles + pivot over the picture, the stage takes the pointer', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeFreeTransformHandles, { api: { ...api, freeTransform: session() }, idle: false }));
        expect(html).toContain('viewBox="0 0 400 300"');
        expect(html).toContain('iel-free is-live');
        expect(html.match(/iel-free-h/g)).toHaveLength(8);
        expect(html).toContain('iel-free-pivot');
    });
    it('idle (V + Show transform controls): 8 handles + corner rings on the active layer; nothing on the base / with a selection', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeFreeTransformHandles, { api: { ...api, freeTransform: null }, idle: true }));
        expect(html).not.toContain('is-live');
        expect(html.match(/iel-free-h/g)).toHaveLength(8);
        expect(html.match(/iel-free-ring/g)).toHaveLength(4);
        expect(renderToStaticMarkup(React.createElement(ComposeFreeTransformHandles, { api: { ...api, selectedId: 'base' }, idle: true }))).toBe('');
        expect(renderToStaticMarkup(React.createElement(ComposeFreeTransformHandles, { api: { ...api, selection: rectSel(400, 300, { x0: 0, y0: 0, x1: 5, y1: 5 }) }, idle: true }))).toBe('');
        expect(renderToStaticMarkup(React.createElement(ComposeFreeTransformHandles, { api, idle: false }))).toBe('');
    });
});

describe('Move + selection Properties (Job 42 words)', () => {
    it('Move: Show transform controls On/Off + Free transform Ctrl+T', () => {
        const api = {
            ready: true, doc, viewDoc: doc, selectedId: 'L1', autoSelect: true, setAutoSelect: noop, showHandles: true, setShowHandles: noop,
            startFreeTransform: () => null, transformMode: 'move', setTransformMode: noop, previewOp: noop, commitOp: noop, pinWarning: null,
            layerSize: () => ({ w: 100, h: 50 }),
        } as unknown as Parameters<typeof ComposeMoveSettings>[0]['api'];
        const html = renderToStaticMarkup(React.createElement(ComposeMoveSettings, { api }));
        for (const w of ['Show transform controls', 'Free transform', 'Ctrl+T']) expect(html).toContain(w);
    });
    it('selection tools: Expand / Contract by N px words, dimmed with no selection', () => {
        const base = {
            viewDoc: doc, selMode: 'new' as const, feather: 0, setSelMode: noop, setFeather: noop, runSelectionKey: () => true,
            applySelectionShape: noop, growSelection: noop, startFreeTransform: noop,
        };
        const none = renderToStaticMarkup(React.createElement(ComposeSelectionSettings, { api: { ...base, selection: null }, tool: 'marquee', DragNumber }));
        for (const w of ['Expand / Contract by', '4 px', 'Expand', 'Contract', 'Free transform']) expect(none).toContain(w);
        expect(none).toMatch(/aria-disabled="true"[^>]*>Expand</);
        const some = renderToStaticMarkup(React.createElement(ComposeSelectionSettings, { api: { ...base, selection: rectSel(400, 300, { x0: 1, y0: 1, x1: 9, y1: 9 }) }, tool: 'marquee', DragNumber }));
        expect(some).not.toMatch(/aria-disabled="true"[^>]*>Contract</);
    });
});
