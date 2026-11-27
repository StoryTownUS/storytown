// Job 24 — image editor Local side, Photoshop-style (owner mockup compose-photoshop.html).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { presetSettings } from '@/lib/compose-brush';
import { addLayer, createComposeDoc } from '@/lib/compose-doc';
import {
    ComposeLayerList, ComposeToolSettings, LOCAL_TOOLS, LOCAL_TOOL_KEYS, isTypingTarget, localToolEditMode,
    type ComposeLayersApi,
} from '@/components/image-editor/ComposeLayers';
import { AiLocalSwitch, LocalToolColumn } from '@/components/image-editor/LocalToolColumn';

describe('Local column', () => {
    const html = renderToStaticMarkup(React.createElement(LocalToolColumn, { picked: 'eraser', onPick: () => {} }));
    it('Job 38/40/41/44/46 — a thin strip: 14 icon buttons in order, hairlines between groups, no words, no Layers button', () => {
        expect(LOCAL_TOOLS.map(t => t.label)).toEqual(['Move', 'Marquee', 'Lasso', 'Magic wand', 'Crop', 'Adjust', 'Eraser', 'Restore', 'Blur', 'Clone', 'Remove', 'Cut out', 'Match color', 'Depth']);
        const shown = [...html.matchAll(/data-local-tool="([a-z]+)"/g)].map(m => m[1]);
        expect(shown).toEqual(['move', 'marquee', 'lasso', 'wand', 'crop', 'adjust', 'eraser', 'restore', 'blur', 'clone', 'remove', 'cutout', 'match', 'depth']);
        expect(html.match(/iel-ltools-sep/g)).toHaveLength(2);
        expect(html).not.toMatch(/COMPOSE|PAINT|PICTURE|iel-ltool-nm|<kbd/);
        expect(html).not.toMatch(/>Layers</);
    });
    it('shows the Photoshop key letter in each tooltip and marks the ONE picked tool', () => {
        expect(LOCAL_TOOL_KEYS).toEqual({ v: 'move', m: 'marquee', l: 'lasso', w: 'wand', c: 'crop', e: 'eraser', y: 'restore', s: 'clone', j: 'remove' });
        for (const [label, k] of [['Move', 'V'], ['Marquee', 'M'], ['Lasso', 'L'], ['Magic wand', 'W'], ['Crop', 'C'], ['Eraser', 'E'], ['Restore', 'Y'], ['Clone', 'S'], ['Remove', 'J']]) {
            expect(html).toContain(`title="${label} (${k}) — `);
        }
        expect(html).toMatch(/data-local-tool="eraser"[^>]*aria-pressed="true"/);
        expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    });
    it('Crop / Adjust keep their own modes; the rest work on the layer doc', () => {
        expect(localToolEditMode('crop')).toBe('crop');
        expect(localToolEditMode('adjust')).toBe('adjust');
        expect(localToolEditMode('eraser')).toBe('layers');
        expect(localToolEditMode('move')).toBe('layers');
        expect(localToolEditMode('marquee')).toBe('layers');
        expect(localToolEditMode('lasso')).toBe('layers');
        expect(localToolEditMode('wand')).toBe('layers');
    });
    it('keys are ignored while typing', () => {
        expect(isTypingTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
        expect(isTypingTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
        expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
        expect(isTypingTarget({ tagName: 'DIV', isContentEditable: false } as unknown as EventTarget)).toBe(false);
    });
});

describe('AI | Local switch', () => {
    it('shows both words, the picked side on', () => {
        const html = renderToStaticMarkup(React.createElement(AiLocalSwitch, { tab: 'local', onPick: () => {} }));
        expect(html).toMatch(/>AI</);
        expect(html).toMatch(/class="is-on"[^>]*>Local</);
    });
});

describe('picking Eraser: brush settings on top + the Layers list', () => {
    const doc = addLayer(createComposeDoc('pic:base', 100, 50, 'doc1'), { id: 'L1', mediaKey: 'pic:L1', name: 'Sky' });
    const noop = () => {};
    const api = {
        ready: true, doc, selectedId: 'L1', setSelectedId: noop, tool: 'eraser', setTool: noop,
        brush: presetSettings('soft', 60), pickPreset: noop, setBrushNumber: noop, canUndo: false, canRedo: false,
        undo: noop, redo: noop, toggleVisible: noop, rename: noop, remove: noop, addFromPicture: noop,
        takes: [], takePick: false, setTakePick: noop, busy: null, savedOffer: null,
        flatten: async () => ({ url: '', docKey: '', width: 0, height: 0 }), previewRef: { current: null },
        onPointerDown: noop, onPointerMove: noop, onPointerUp: noop,
    } as unknown as ComposeLayersApi;
    const panel = React.createElement(React.Fragment, null,
        React.createElement(ComposeToolSettings, { api, tool: 'eraser' }),
        React.createElement(ComposeLayerList, { api }));
    const html = renderToStaticMarkup(panel);
    it('Job 38 — Properties (Size · Hardness · Opacity · Flow) come before the LAYERS list', () => {
        for (const w of ['<span>Size</span>', '<span>Hardness</span>', '<span>Opacity</span>', '<span>Flow</span>', '[ ] size']) expect(html).toContain(w);
        for (const w of ['>Hard<', '>Airbrush<', 'Softness', 'Strength']) expect(html).not.toContain(w);
        expect(html.indexOf('<span>Flow</span>')).toBeLessThan(html.indexOf('>LAYERS<'));
    });
    it('Move Properties: Auto-select layer, then the transform numbers', () => {
        const m = renderToStaticMarkup(React.createElement(ComposeToolSettings, {
            api: { ...api, tool: null, autoSelect: true, setAutoSelect: noop, transformMode: 'move', setTransformMode: noop } as unknown as ComposeLayersApi,
            tool: 'move',
        }));
        expect(m).toMatch(/Auto-select layer<\/span><button[^>]*aria-pressed="true"[^>]*>On</);
    });
    it('the Layers list: eye, thumbnail, name, picked layer marked, + Add layer Bin · Take · Computer', () => {
        expect(html).toContain('iel-layers-thumb');
        expect(html).toMatch(/data-layer-id="L1" role="option" aria-selected="true" class="iel-layers-item is-on"/);
        expect(html).toContain('iel-layers-eye');
        expect(html).toContain('+ Add layer');
        for (const w of ['>Bin<', '>Take<', '>Computer<']) expect(html).toContain(w);
        expect(html).not.toMatch(/type="checkbox"|role="switch"|type="range"/);
    });
});

describe('Save label', () => {
    it('the layer save button reads "Save as new version" (same flatten action)', () => {
        const src = readFileSync(join(process.cwd(), 'src/components/ImageEditLightbox.tsx'), 'utf8');
        expect(src).toContain("mode === 'layers' ? 'Save as new version'");
        expect(src).not.toContain('Flatten to a new version');
    });
});
