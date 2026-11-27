/* 2026-11-10 — Canvas|Preview must never unmount the Muybridge canvas (it owns the AD's doors + autosave).
   Real CanvasHost in jsdom with a stand-in canvas that registers a door exactly like MuybridgeCanvasBridge
   (register on mount, null on unmount), + a source pass on VideoEditor / the graph (the editor is too heavy to mount).
   Also: freeSpot (the ONE placement every canvas-card door routes through) never lands on another card. */
// @vitest-environment jsdom

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React, { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import CanvasHost, { useCanvasHidden } from '@/components/vpb/ltx/CanvasHost';
import { registerMuybridgeReader, getMuybridgeReader } from '@/components/vpb/ltx/muybridge-handle';
import { freeSpot, NEW_CARD_H } from '@/components/vpb/new-picture';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

let host: HTMLDivElement; let root: Root; let mounts = 0;
beforeEach(() => { mounts = 0; host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

function FakeCanvas() {
    const hidden = useCanvasHidden();
    const [picked] = useState(() => `sel-${Math.random()}`);   // stands in for React Flow's node positions / selection
    useEffect(() => {
        mounts++;
        registerMuybridgeReader(() => ({ ok: true }) as never);
        return () => registerMuybridgeReader(null);
    }, []);
    return <div data-picked={picked} data-hidden={String(hidden)}><video /></div>;
}
const draw = (hidden: boolean) => act(() => root.render(<CanvasHost hidden={hidden}><FakeCanvas /></CanvasHost>));

describe('Preview keeps the canvas mounted', () => {
    it('doors stay registered, same canvas (no remount), hidden + inert + media paused, shortcuts told', () => {
        draw(false);
        const picked = host.querySelector('[data-picked]')!.getAttribute('data-picked');
        expect(getMuybridgeReader()).not.toBeNull();
        let paused = 0;
        host.querySelector('video')!.pause = () => { paused++; };

        draw(true);   // → Preview
        expect(getMuybridgeReader()).not.toBeNull();   // readTimeline still works in Preview
        expect(mounts).toBe(1);
        expect(paused).toBe(1);
        const box = host.querySelector('[data-canvas-host]') as HTMLElement;
        expect(box.hasAttribute('inert')).toBe(true);
        expect(box.getAttribute('aria-hidden')).toBe('true');
        expect(box.style.opacity).toBe('0');
        expect(host.querySelector('[data-hidden]')!.getAttribute('data-hidden')).toBe('true');

        draw(false);  // → back to Canvas: the SAME canvas
        expect(mounts).toBe(1);
        expect(host.querySelector('[data-picked]')!.getAttribute('data-picked')).toBe(picked);
        expect(box.hasAttribute('inert')).toBe(false);
        expect(host.querySelector('[data-hidden]')!.getAttribute('data-hidden')).toBe('false');
    });

    it('VideoEditor renders the canvas host OUTSIDE the Canvas/Preview ternary; the graph stands down while hidden', () => {
        const ve = src('src/vendor/ltx-editor/frontend/views/VideoEditor.tsx');
        expect(ve).toContain('{centerContent && <CanvasHost hidden={canvasHidden}>{centerContent}</CanvasHost>}');
        expect(ve).not.toMatch(/centerView === 'canvas' \?\s*\(\s*<div[^>]*>\{centerContent\}/);
        const g = src('src/components/vpb/MuybridgeNodeGraph.tsx');
        expect(g).toContain('deleteKeyCode={canvasHidden ? null : DELETE_KEY_CODE}');
        expect(g).toContain('if (canvasHidden) return;');
        // Autosave rides inside centerContent — so it lives exactly as long as the canvas host.
        expect(src('src/components/vpb/ltx/LtxEditorMount.tsx')).toMatch(/centerContent=\{<>\{centerContent\}<MuybridgeAutosave/);
    });
});

describe('placement — new cards land in free space', () => {
    const coverage = { id: 'cov', position: { x: 0, y: 400 }, measured: { width: 480, height: 520 } };
    const overlaps = (p: { x: number; y: number }, w: number, h: number, n: typeof coverage) =>
        n.position.x < p.x + w && n.position.x + n.measured.width > p.x && n.position.y < p.y + h && n.position.y + n.measured.height > p.y;

    it('a Bin picture asked just above the Coverage card does not land on it (real card height, not 240)', () => {
        const view = { x: 0, y: 0, w: 1400, h: 1000 };
        const p = freeSpot({ x: 0, y: 100 }, [coverage], 480, NEW_CARD_H, view);
        expect(NEW_CARD_H).toBeGreaterThanOrEqual(340);   // an Import card with its picture is ~340 tall
        expect(overlaps(p, 480, NEW_CARD_H, coverage)).toBe(false);
    });

    it('keeps a gap, never touching an occupied spot', () => {
        const p = freeSpot({ x: 0, y: 400 }, [coverage], 480, 240);
        expect(p.y).toBeGreaterThanOrEqual(400 + 520 + 24);
    });

    it('every door without an explicit x,y goes through the free-space picker; duplicate too', () => {
        const g = src('src/components/vpb/MuybridgeNodeGraph.tsx');
        expect(g).toContain('return at.free || !explicit ? visibleSpot(asked, centre, liveNodes() as CardBox[], cw, ch, view) : asked;');
        expect(g).toMatch(/const duplicateNode[\s\S]{0,1400}position: freeSpot\(/);
    });
});
