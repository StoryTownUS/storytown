/* 2026-11-10 — Muybridge polish: (1) Preview can't paint the hidden canvas, (2) Bin Quick Look ‹ prev LEFT / › next
   RIGHT, (3) the Crop card's picture fills the card body at its crop ratio. */
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import CanvasHost, { HIDDEN_STYLE } from '@/components/vpb/ltx/CanvasHost';
import BinQuickLook from '@/components/vpb/BinQuickLook';
import { CropPassiveChip, cropFrameRatio } from '@/components/vpb/MuybridgeModifierNode';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

describe('1 · hidden canvas paints nothing', () => {
    it('hidden host = opacity 0 + clip-path + no pointer events + clipped overflow, full size kept', () => {
        act(() => root.render(<CanvasHost hidden><div className="card" style={{ visibility: 'visible' }}>Upscale</div></CanvasHost>));
        const box = host.querySelector('[data-canvas-host]') as HTMLElement;
        expect(box.style.opacity).toBe('0');
        expect(box.style.pointerEvents).toBe('none');
        expect(box.style.overflow).toBe('hidden');
        expect(HIDDEN_STYLE.clipPath).toBe('inset(50%)');
        expect(box.className).toContain('absolute inset-0');   // same size as the centre pane
        act(() => root.render(<CanvasHost hidden={false}><div /></CanvasHost>));
        expect(box.style.opacity).toBe('');
    });
    it('source: no visibility-based hiding a descendant could override', () => {
        const s = src('src/components/vpb/ltx/CanvasHost.tsx');
        expect(s).not.toMatch(/['" ]invisible['" ]/);
        expect(s).not.toMatch(/visibility:\s*'hidden'/);
        // opacity + clip-path are not inherited: no descendant style can switch them back on.
        expect(s).toMatch(/opacity: 0, pointerEvents: 'none', overflow: 'hidden', clipPath: 'inset\(50%\)'/);
    });
});

const assets = ['a', 'b', 'c'].map((id) => ({ id, label: `Pic ${id}`, imageUrl: `data:image/png;base64,${id}` }));
const counter = () => document.querySelector('.bin-ql-overlay__counter')!.textContent;
const btn = (l: string) => document.querySelector(`[aria-label="${l}"]`) as HTMLButtonElement | null;

describe('2 · Bin Quick Look arrows', () => {
    it('left = previous (‹), right = next (›), hidden at the ends, ←/→ keys match', () => {
        act(() => root.render(<BinQuickLook assets={assets} startIndex={1} onClose={() => {}} />));
        expect(counter()).toBe('2 / 3');
        const prev = btn('Previous item')!, next = btn('Next item')!;
        expect(prev.className).toContain('bin-ql-arrow--left');
        expect(next.className).toContain('bin-ql-arrow--right');
        expect(prev.querySelector('polyline')!.getAttribute('points')).toBe('15 18 9 12 15 6');   // ‹
        expect(next.querySelector('polyline')!.getAttribute('points')).toBe('9 6 15 12 9 18');    // ›
        expect(document.querySelectorAll('[aria-label="Next item"]').length).toBe(1);
        expect(prev.closest('.bin-ql-stage')).not.toBeNull();   // beside the picture, not the whole content column
        act(() => prev.click());
        expect(counter()).toBe('1 / 3');
        expect(btn('Previous item')).toBeNull();
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); });
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); });
        expect(counter()).toBe('3 / 3');
        expect(btn('Next item')).toBeNull();
        act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })); });
        expect(counter()).toBe('2 / 3');
    });
    it('CSS: --left sits LEFT of the picture, --right RIGHT', () => {
        const css = src('src/components/vpb/BinDrawer.css');
        expect(css).toMatch(/\.bin-ql-arrow--left\s*\{\s*right:\s*calc\(100% \+ 12px\);/);
        expect(css).toMatch(/\.bin-ql-arrow--right\s*\{\s*left:\s*calc\(100% \+ 12px\);/);
    });
});

describe('3 · Crop card picture fills the body', () => {
    it('frame is full body width at the crop ratio, image shows only the crop window, ✎ still there', () => {
        const data = { sourceImageUrl: 'data:image/png;base64,x', crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.5, aspectRatio: '16:9' } };
        act(() => root.render(<CropPassiveChip nodeId="crop-1" data={data} />));
        const frame = host.querySelector('[data-crop-frame]') as HTMLElement;
        expect(parseFloat(frame.style.aspectRatio)).toBeCloseTo(16 / 9, 4);
        const img = frame.querySelector('img')!;
        expect(img.style.width).toBe('200%');
        expect(img.style.left).toBe('-20%');
        expect(img.style.top).toBe('-40%');
        expect(host.querySelector('[aria-label="Edit crop"]')).not.toBeNull();
        expect(src('src/components/vpb/muybridge-nodes.css')).toMatch(/\.muybridge-crop-chip__frame\s*\{[^}]*width:\s*100%/);
    });
    it('ratio = the cropped region in real pixels once the source size is known (free crops too)', () => {
        expect(cropFrameRatio({ w: 0.5, h: 0.5 }, 'free', { w: 1920, h: 1080 })).toBeCloseTo(16 / 9);
        expect(cropFrameRatio({ w: 0.25, h: 1 }, 'free', { w: 1000, h: 1000 })).toBeCloseTo(0.25);
        expect(cropFrameRatio(undefined, '9:16', null)).toBeCloseTo(9 / 16);
        expect(cropFrameRatio(undefined, 'free', null)).toBeCloseTo(16 / 9);
    });
});
