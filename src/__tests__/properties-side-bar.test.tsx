/* 2026-11-09 — the Properties panel is a FULL-HEIGHT side bar (owner: "make it a full side bar — same button
   opens it, but it also opens in the canvas section"). Renders the real PropertiesBar in jsdom + a source pass
   on VideoEditor / the timeline (the whole editor is too heavy to mount here). */
// @vitest-environment jsdom

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import { PropertiesBar, clampPropsWidth } from '@/vendor/ltx-editor/frontend/views/editor/PropertiesBar';
import { DEFAULT_LAYOUT, LAYOUT_LIMITS, loadLayout, saveLayout, LAYOUT_STORAGE_KEY } from '@/vendor/ltx-editor/frontend/views/editor/video-editor-utils';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); });

const draw = (open: boolean, width: number, onWidth = (_: number) => {}) =>
    act(() => root.render(<PropertiesBar open={open} width={width} onWidth={onWidth}><p>inside</p></PropertiesBar>));
const bar = () => host.querySelector('.st-props-bar') as HTMLElement;

function pointer(el: Element, type: string, clientX: number) {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX });
    Object.defineProperty(e, 'pointerId', { value: 1 });
    act(() => { el.dispatchEvent(e); });
}

describe('Properties side bar', () => {
    it('toggle opens / collapses it fully', () => {
        draw(true, 360);
        expect(bar().style.width).toBe('360px');
        expect(bar().getAttribute('aria-hidden')).toBe('false');
        expect(host.querySelector('.st-props-bar__edge')).not.toBeNull();
        draw(false, 360);
        expect(bar().style.width).toBe('0px');
        expect(bar().getAttribute('aria-hidden')).toBe('true');
        expect(host.querySelector('.st-props-bar__edge')).toBeNull();
    });

    it('width is clamped 300–560, default 360', () => {
        expect(LAYOUT_LIMITS.rightPanelWidth).toEqual({ min: 300, max: 560 });
        expect(DEFAULT_LAYOUT.rightPanelWidth).toBe(360);
        expect(clampPropsWidth(100)).toBe(300);
        expect(clampPropsWidth(9999)).toBe(560);
        draw(true, 50);
        expect(bar().style.width).toBe('300px');
    });

    it('dragging the edge resizes it and commits the width once, clamped', () => {
        const got: number[] = [];
        draw(true, 360, w => got.push(w));
        const edge = host.querySelector('.st-props-bar__edge')!;
        pointer(edge, 'pointerdown', 400);
        pointer(edge, 'pointermove', 480);
        expect(bar().style.width).toBe('440px');
        expect(got).toEqual([]);
        pointer(edge, 'pointerup', 2000);
        expect(got).toEqual([560]);
    });

    it('the width is remembered in the editor layout prefs', () => {
        saveLayout({ ...DEFAULT_LAYOUT, rightPanelWidth: 420 });
        expect(JSON.parse(localStorage.getItem(LAYOUT_STORAGE_KEY)!).rightPanelWidth).toBe(420);
        expect(loadLayout().rightPanelWidth).toBe(420);
        localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify({ rightPanelWidth: 256 })); // the old column's width
        expect(loadLayout().rightPanelWidth).toBe(300);
    });

    it('plain keys stay in the bar; Ctrl+Z and Esc still reach the window', () => {
        draw(true, 360);
        const seen: string[] = [];
        const onKey = (e: KeyboardEvent) => seen.push(`${e.ctrlKey ? 'ctrl+' : ''}${e.key}`);
        window.addEventListener('keydown', onKey);
        const p = host.querySelector('p')!;
        for (const init of [{ key: 'Delete' }, { key: ' ' }, { key: 'z', ctrlKey: true }, { key: 'Escape' }])
            act(() => { p.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init })); });
        window.removeEventListener('keydown', onKey);
        expect(seen).toEqual(['ctrl+z', 'Escape']);
    });

    it('renders OUTSIDE the timeline, beside the whole work area; the timeline drawer is gone', () => {
        const ve = src('src/vendor/ltx-editor/frontend/views/VideoEditor.tsx');
        const bar = ve.indexOf('<PropertiesBar open={showPropertiesPanel}');
        expect(bar).toBeGreaterThan(-1);
        expect(bar).toBeLessThan(ve.indexOf('<Group orientation="horizontal"'));     // left of canvas + timeline
        expect(ve).not.toMatch(/propertiesContent=\{/);
        // an "open" ask (double-click, the shot's own doors) opens it — a canvas select only follows (owner GO 2026-11-14)
        expect(ve).toMatch(/if \(centerContent && panelOpenSeq\) actions\.setShowPropertiesPanel\(true\)/);
        const tl = src('src/vendor/ltx-editor/frontend/views/editor/VideoEditorTimelineEditingPanel.tsx');
        expect(tl).not.toMatch(/propertiesContent/);
        expect(tl).not.toMatch(/w-\[300px\]/);
        // same button, still there with the timeline hidden
        expect(tl).toMatch(/onClick=\{\(\) => setShowPropertiesPanel\(v => !v\)\}/);
        expect(tl).not.toMatch(/st-props-btn st-iconbtn\$\{showPropertiesPanel \? ' is-on' : ''\}\$\{timelineHidden/);
    });
    it('content never scrolls sideways (clipped-left fix); dark line uses the border token; old column refs gone', () => {
        const css = src('src/styles/st-design.css');
        expect(css).toMatch(/\.st-props-bar \{[^}]*overflow: clip;/);
        expect(css).toMatch(/\.st-props-bar__inner > \* \{ min-width: 0; max-width: 100%; overflow-x: clip; \}/);
        expect(css).toMatch(/\.st-props-bar \.dv-row \{ grid-template-columns: 96px minmax\(0, 1fr\) !important; \}/);
        expect(css).toMatch(/\.st-props-bar\[data-open\] \{ border-right: 1px solid var\(--border-default\); \}/);
        const ve = src('src/vendor/ltx-editor/frontend/views/VideoEditor.tsx');
        expect(ve).not.toMatch(/rightPanelResizeRef|prevShowPropertiesPanelRef/);
    });
});
