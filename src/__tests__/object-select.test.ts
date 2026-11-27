// Job 43 — Object selection (in-browser SAM 2.1): pure maths, hosting rules, the Properties line.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import {
    loadPercent, maskAreas, OBJECT_MODEL, objectModelBase, objectModelBytes, objectModelDtype, objectModelFiles, ortWasmBase,
    pickObjectMask, pictureKey, readyLine, toModelBox, toModelPoint, upsampleMask,
} from '@/lib/object-select';
import { createComposeDoc } from '@/lib/compose-doc';
import { CREDITS } from '@/lib/credits';
import { DragNumber } from '@/components/image-editor/ComposeLayers';
import { ComposeSelectionOverlay, ComposeSelectionSettings, ObjectSelectStatus } from '@/components/image-editor/ComposeSelection';

describe('object-select — the model we host', () => {
    it('SAM 2.1 Hiera Base+ ONNX, Apache-2.0, pinned revision; exact download per device', () => {
        expect(OBJECT_MODEL.id).toBe('onnx-community/sam2.1-hiera-base-plus-ONNX');
        expect(OBJECT_MODEL.licence).toBe('Apache-2.0');
        expect(OBJECT_MODEL.revision).toMatch(/^[0-9a-f]{40}$/);
        expect(objectModelBytes('webgpu')).toBe(174_602_545);
        expect(objectModelBytes('wasm')).toBe(120_902_436);
        expect(objectModelFiles('webgpu').map(f => f.path)).toContain('onnx/vision_encoder_fp16.onnx_data');
        expect(objectModelFiles('wasm').map(f => f.path)).toContain('onnx/vision_encoder_quantized.onnx_data');
        expect(objectModelDtype('webgpu')).toEqual({ vision_encoder: 'fp16', prompt_encoder_mask_decoder: 'fp32' });
        expect(objectModelDtype('wasm').vision_encoder).toBe('q8');
        for (const f of [...OBJECT_MODEL.common, ...OBJECT_MODEL.webgpu, ...OBJECT_MODEL.wasm]) expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
    });
    it('the fetch script reads every hosted file from this source (same regex)', () => {
        const src = readFileSync(join(process.cwd(), 'src/lib/object-select.ts'), 'utf8');
        const found = [...src.matchAll(/\{ path: '([^']+)', bytes: (\d+), sha256: '([0-9a-f]{64})' \}/g)].map(m => m[1]);
        expect(found).toHaveLength(OBJECT_MODEL.common.length + OBJECT_MODEL.webgpu.length + OBJECT_MODEL.wasm.length);
        const script = readFileSync(join(process.cwd(), 'scripts/local-ai/fetch-browser-models.mjs'), 'utf8');
        expect(script).toContain("path: '([^']+)', bytes: (\\d+), sha256: '([0-9a-f]{64})'");
    });
    it('our host only: default /local-ai/models/ on our origin, env = our storage, huggingface refused loudly', () => {
        expect(objectModelBase(undefined, 'https://app.storytown.us')).toBe('https://app.storytown.us/local-ai/models/');
        expect(objectModelBase('https://media.storytown.us/local-ai/models', 'https://app.storytown.us')).toBe('https://media.storytown.us/local-ai/models/');
        expect(() => objectModelBase('https://huggingface.co/onnx-community', 'https://x.y')).toThrow(/our own storage/);
        expect(() => objectModelBase('https://cdn-lfs.hf.co/x/', 'https://x.y')).toThrow(/our own storage/);
        expect(ortWasmBase('https://app.storytown.us/local-ai/models/')).toBe('https://app.storytown.us/local-ai/ort/');
    });
    it('the model is credited on /credits (Apache-2.0, Meta)', () => {
        const sam = CREDITS.find(c => c.what.startsWith('SAM 2.1'));
        expect(sam?.licence).toBe('Apache-2.0');
        expect(sam?.by).toContain('Meta');
    });
    it('the worker never asks a third party: remote models off, our wasm path, browser cache on', () => {
        const w = readFileSync(join(process.cwd(), 'src/services/object-select/worker.ts'), 'utf8');
        expect(w).toContain('env.allowRemoteModels = false');
        expect(w).toContain('env.useBrowserCache = true');
        expect(w).toContain('wasmPaths = ortBase');
        expect(w).not.toMatch(/fetch\(/);
    });
});

describe('object-select — maths', () => {
    it('progress: whole percent of the expected bytes, capped at 99 until ready; plain line', () => {
        const m = new Map([['a', 40], ['b', 0]]);
        expect(loadPercent(m, 100)).toBe(40);
        m.set('b', 60);
        expect(loadPercent(m, 100)).toBe(99);
        expect(loadPercent(m, 0)).toBe(0);
        expect(readyLine(40)).toBe('Getting object selection ready… 40%');
    });
    it('doc px → the squashed 1024² frame (x and y apart); a box from any two corners', () => {
        expect(toModelPoint({ x: 1376, y: 768 }, 2752, 1536)).toEqual([512, 512]);
        expect(toModelBox({ x: 2752, y: 0 }, { x: 0, y: 1536 }, 2752, 1536)).toEqual([0, 0, 1024, 1024]);
    });
    it('click = mask 0 (whole object) unless empty; box = best score', () => {
        expect(pickObjectMask('click', [0.1, 0.9, 0.5], [0.3, 0.05, 0.1])).toBe(0);
        expect(pickObjectMask('click', [0.1, 0.9, 0.5], [0, 0.05, 0.1])).toBe(1);
        expect(pickObjectMask('box', [0.2, 0.6, 0.5], [0.3, 0.05, 0.1])).toBe(1);
    });
    it('upsample: logits > 0 → 255 at doc size, half-pixel bilinear; wrong length is loud', () => {
        // 2×2 logits: left column in, right column out → left half of a 4×2 picture selected.
        const m = upsampleMask([5, -5, 5, -5], 2, 2, 4, 2);
        expect(Array.from(m)).toEqual([255, 255, 0, 0, 255, 255, 0, 0]);
        expect(() => upsampleMask([1, 2], 2, 2, 4, 4)).toThrow(/expected 2×2/);
        expect(maskAreas([1, -1, -1, -1, 1, 1, 1, 1], 2, 4)).toEqual([0.25, 1]);
    });
    it('picture key changes with the pixels and the size', () => {
        const a = new Uint8ClampedArray(16 * 4).fill(10);
        const b = new Uint8ClampedArray(a); b[0] = 11;
        expect(pictureKey(a, 4, 4)).toBe(pictureKey(new Uint8ClampedArray(a), 4, 4));
        expect(pictureKey(a, 4, 4)).not.toBe(pictureKey(b, 4, 4));
        expect(pictureKey(a, 8, 2)).not.toBe(pictureKey(a, 4, 4));
    });
});

describe('Object selection — Properties + overlay', () => {
    const doc = createComposeDoc('k', 40, 30, 'd1');
    const base = {
        viewDoc: doc, selMode: 'new' as const, feather: 0, setSelMode: () => {}, setFeather: () => {},
        runSelectionKey: () => true, applySelectionShape: () => {}, selection: null, wandKind: 'object' as const,
        tolerance: 32, contiguous: true, sampleAll: false,
    };
    it('only the mode (New · Add · Subtract) — no Tolerance / Size; the loading line; model credit', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeSelectionSettings, {
            api: { ...base, objectState: { phase: 'loading' as const, pct: 40 } }, tool: 'wand', DragNumber,
        }));
        for (const w of ['Object selection', 'Getting object selection ready… 40%', 'New', 'Add', 'Subtract', 'SAM 2.1', 'Apache-2.0', '/credits', 'stays on this computer']) expect(html).toContain(w);
        for (const w of ['Tolerance', 'Contiguous', 'Hardness']) expect(html).not.toContain(w);
        expect(html).not.toMatch(/<input|<select|class="st-select/);
    });
    it('a load failure is loud (role=alert) with Try again; ready = no progress line', () => {
        const err = renderToStaticMarkup(React.createElement(ObjectSelectStatus, { state: { phase: 'error', error: 'Object selection could not load: HTTP 404' }, busy: false, retry: () => {} }));
        expect(err).toContain('role="alert"');
        expect(err).toContain('HTTP 404');
        expect(err).toContain('Try again');
        const ready = renderToStaticMarkup(React.createElement(ObjectSelectStatus, { state: { phase: 'ready', device: 'webgpu', reading: false }, busy: false }));
        expect(ready).not.toContain('Getting object selection ready');
        const reading = renderToStaticMarkup(React.createElement(ObjectSelectStatus, { state: { phase: 'ready', device: 'wasm', reading: true }, busy: true }));
        expect(reading).toContain('Reading the picture');
    });
    it('the overlay takes the pointer; busy shows the progress cursor', () => {
        const html = renderToStaticMarkup(React.createElement(ComposeSelectionOverlay, { api: { ...base, objectSelect: () => {}, objectBusy: true }, tool: 'wand' }));
        expect(html).toContain('is-drawing');
        expect(html).toContain('is-busy');
        expect(html).not.toContain('is-quick');
    });
});
