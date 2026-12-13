/* 2026-11-10 — two leftovers from preview-doors (Canvas|Preview keeps the canvas mounted, only hidden).
   1. A card pop-up portaled to <body> escaped the hidden box and stayed over Preview → useCloseWhenCanvasHidden closes it;
      an editor with unsaved work (inpaint mask) is KEPT open over Preview with its own close.
   2. A tall (portrait) card touched the card below → placement + Arrange use the card's real size, ≥ 24px clear. */
// @vitest-environment jsdom

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React, { act, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import CanvasHost, { useCloseWhenCanvasHidden } from '@/components/vpb/ltx/CanvasHost';
import GraphContextMenu from '@/components/vpb/GraphContextMenu';
import MuybridgeInpaintEditor from '@/components/vpb/MuybridgeInpaintEditor';
import { freeSpot, settleClear, pictureCardHeight, PICTURE_CARD_W, CARD_GAP, type CardBox } from '@/components/vpb/new-picture';
import { planArrangedCards } from '@/components/vpb/muybridge-row-layout';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

let host: HTMLDivElement; let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

function Popup() {
    const [open, setOpen] = useState(true);
    useCloseWhenCanvasHidden(open, () => setOpen(false));
    return open ? createPortal(<div data-test-popup="" />, document.body) : null;
}
function RealMenu() {
    const [open, setOpen] = useState(true);
    const noop = () => {};
    return open ? <GraphContextMenu {...({ menu: { x: 10, y: 10, flowX: 0, flowY: 0 }, onAddOutput: noop, onAddPrompt: noop, onClose: () => setOpen(false) } as never)} /> : null;
}
const popups = () => document.body.querySelectorAll('[data-test-popup]').length;

describe('Preview closes card pop-ups (one mechanism)', () => {
    it('an open pop-up closes when the canvas goes hidden', () => {
        act(() => root.render(<CanvasHost hidden={false}><Popup /></CanvasHost>));
        expect(popups()).toBe(1);
        act(() => root.render(<CanvasHost hidden={true}><Popup /></CanvasHost>));
        expect(popups()).toBe(0);
    });

    it('the REAL canvas right-click menu closes on hidden', () => {
        act(() => root.render(<CanvasHost hidden={false}><RealMenu /></CanvasHost>));
        const before = document.body.childElementCount;
        act(() => root.render(<CanvasHost hidden={true}><RealMenu /></CanvasHost>));
        expect(document.body.childElementCount).toBeLessThan(before);
    });

    it('an editor with unsaved work (inpaint mask) stays open over Preview with its own close', () => {
        const ed = <MuybridgeInpaintEditor imageUrl="" onSave={() => {}} onClose={() => {}} />;
        act(() => root.render(<CanvasHost hidden={false}>{ed}</CanvasHost>));
        act(() => root.render(<CanvasHost hidden={true}>{ed}</CanvasHost>));
        expect(document.body.querySelector('.muybridge-inp-overlay')).not.toBeNull();
    });

    it('every card pop-up portaled to <body> uses the hook; the unsaved editors do not', () => {
        for (const f of ['GraphContextMenu', 'MuybridgeCard', 'MuybridgeCardNode', 'MuybridgePicker', 'MuybridgeImportNode',
            'MuybridgeFocusOverlay', 'MuybridgeNodeGraph', 'CoverageBlockingWindow', 'LocationSteps']) {
            expect(src(`src/components/vpb/${f}.tsx`), f).toContain('useCloseWhenCanvasHidden(');
        }
        expect(src('src/components/vpb/MuybridgeModifierNode.tsx').match(/useCloseWhenCanvasHidden\(active/g)?.length).toBe(1);   // Crop, not Edit
        expect(src('src/components/vpb/MuybridgeModifierNode.tsx')).toMatch(/useCloseWhenCanvasHidden\(expanded/);   // the Change it card's ⤢ Expand (was the Perf window)
        for (const f of ['MuybridgeInpaintEditor', 'MuybridgeMotionTrackEditor', 'StepInside', 'BlockingPassiveChip']) {
            expect(src(`src/components/vpb/${f}.tsx`), f).not.toContain('useCloseWhenCanvasHidden');
        }
    });
});

type Box = { id: string; x: number; y: number; w: number; h: number };
const gapBetween = (a: Box, b: Box) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
const minGap = (bs: Box[]) => { let m = Infinity; for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) m = Math.min(m, gapBetween(bs[i], bs[j])); return m; };

describe('tall cards never touch the card below', () => {
    it('a portrait picture card is sized by its picture, and freeSpot clears it by ≥ 24px', () => {
        const h = pictureCardHeight({ width: 1080, height: 1920 });
        expect(h).toBeGreaterThan(800);
        const below: CardBox = { id: 'b', position: { x: 0, y: 400 }, measured: { width: 480, height: 300 } };
        const p = freeSpot({ x: 0, y: 0 }, [below], PICTURE_CARD_W, h);
        expect(minGap([{ id: 'n', x: p.x, y: p.y, w: PICTURE_CARD_W, h }, { id: 'b', x: 0, y: 400, w: 480, h: 300 }])).toBeGreaterThanOrEqual(CARD_GAP);
        expect(src('src/components/vpb/MuybridgeNodeGraph.tsx')).toContain('spotOf(at, { w: PICTURE_CARD_W, h: pictureCardHeight(knownStillSize(asset)) })');
    });

    it('Arrange (timeline + grid): a portrait picture above its shot and loose portraits keep ≥ 24px gaps', () => {
        const cards = [
            { id: 'pic', type: 'importNode', w: 460, h: 900 },
            { id: 'segment-a', type: 'segmentNode', w: 480, h: 380, start: 0, feeds: 'pic' },
            { id: 'segment-b', type: 'segmentNode', w: 480, h: 380, start: 5 },
            { id: 'shot-1', type: 'cardNode', w: 480, h: 860, order: 0 },
            { id: 'shot-2', type: 'cardNode', w: 480, h: 300, order: 1 },
        ];
        for (const orientation of ['timeline', 'grid'] as const) {
            const r = planArrangedCards(cards, { orientation, cardH: 380, gapX: 180, gapY: 210, parkLoose: 'below' });
            const boxes = cards.map(c => ({ id: c.id, ...r.pos.get(c.id)!, w: c.w, h: c.h }));
            expect(boxes.every(b => Number.isFinite(b.x)), orientation).toBe(true);
            expect(minGap(boxes), orientation).toBeGreaterThanOrEqual(24);
        }
    });

    it('Arrange settle: a tall tool card hung under its source by the 380 guess is walked clear (≥ 24px)', () => {
        const fixed: CardBox[] = [
            { id: 'src', position: { x: 0, y: 0 }, measured: { width: 460, height: 900 } },
            { id: 'next', position: { x: 0, y: 1200 }, measured: { width: 480, height: 380 } },
        ];
        const movers: CardBox[] = [
            { id: 't1', position: { x: 0, y: 420 }, measured: { width: 300, height: 500 } },
            { id: 't2', position: { x: 0, y: 840 }, measured: { width: 300, height: 500 } },
        ];
        const out = settleClear(fixed, movers, 480, 270);
        expect(out.map(n => n.id)).toEqual(['t1', 't2']);
        const box = (n: CardBox) => ({ id: n.id, x: n.position.x, y: n.position.y, w: n.measured!.width!, h: n.measured!.height! });
        expect(minGap([...fixed, ...out].map(box))).toBeGreaterThanOrEqual(24);
        // 2026-11-13 the storyboard wall: Arrange places EVERY card by its measured size in one plan
        // (`planWall`), so the canvas no longer needs this settle pass — the pure rule stays proven above.
        expect(src('src/components/vpb/MuybridgeNodeGraph.tsx')).toMatch(/planWall\(/);
    });
});
