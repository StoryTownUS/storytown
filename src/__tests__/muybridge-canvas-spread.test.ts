import { describe, it, expect } from 'vitest';
import {
    planArrangedCards,
    planRowLayout,
    boundsOfCards,
    fitZoomFor,
    wrapParkedIds,
    wrapBudgetFor,
    seedShotX,
    CARD_WIDTH,
    CARD_H_FALLBACK,
    ARRANGE_GAP,
    PARK_LINE_WIDTH,
    MIN_CANVAS_ZOOM,
} from '../components/vpb/muybridge-row-layout';

/**
 * ═══ t_f8ddfbc4 — "THE CANVAS SPREADS OUT ALL THE WAY" ═══
 *
 * Owner (2026-10-29): "Fit View doesn't show all the cards; a section on one side, another on
 * the other." Axon measured the live board: 8 nodes at x 10 440–13 860, Fit View stuck at
 * scale(0.1) — the minZoom floor. Root cause: the layout PARKED every card the blocks did not
 * claim at `arrangedRightEdge + gap`, one after another, an unbounded tail; and new shot cards
 * were seeded at `lastShotX + n * step`, an ever-growing offset off the right-most card.
 *
 * These tests pin the fix: the plan's footprint is BOUNDED, the parked cards WRAP, and the
 * fit-to-all bounds cover EVERY card however the board is arranged.
 */

/** The live v1.98 shape that reproduced the bug: 16 shot cards + 17 segments + 22 imports. */
function liveShapedBoard() {
    const cards: Array<{ id: string; type: string; w: number; h: number; start?: number; order?: number }> = [];
    // 16 shots (pictures), each feeding one segment of the same index; 6 of them feed nothing.
    for (let i = 0; i < 16; i++) {
        cards.push({ id: `shot-${i}`, type: 'cardNode', w: CARD_WIDTH, h: 270, order: i });
    }
    for (let i = 0; i < 17; i++) {
        cards.push({ id: `segment-${i}`, type: 'segmentNode', w: CARD_WIDTH, h: 270, start: i * 4000 });
    }
    for (let i = 0; i < 22; i++) {
        cards.push({ id: `import-${i}`, type: 'importNode', w: CARD_WIDTH, h: 360, order: 100 + i });
    }
    return cards;
}

describe('t_f8ddfbc4 — parked cards never form an endless tail', () => {
    it('wrapParkedIds wraps into bounded lines instead of one unbounded row', () => {
        const ids = Array.from({ length: 40 }, (_, i) => `c-${i}`);
        const lines = wrapParkedIds(ids, () => CARD_WIDTH, PARK_LINE_WIDTH, ARRANGE_GAP.x);
        // 4 cards + 3 gaps = 2280 → 4 cards per line.
        expect(lines.length).toBeGreaterThan(1);
        for (const line of lines) {
            const w = line.length * CARD_WIDTH + (line.length - 1) * ARRANGE_GAP.x;
            expect(w).toBeLessThanOrEqual(PARK_LINE_WIDTH);
        }
        // Every id survives exactly once — never dropped, never duplicated.
        expect(lines.flat().sort()).toEqual([...ids].sort());
    });

    it('a card WIDER than the budget still gets its own line (never dropped)', () => {
        const lines = wrapParkedIds(['fat', 'c-1'], () => 99999, PARK_LINE_WIDTH, ARRANGE_GAP.x);
        expect(lines.flat()).toEqual(['fat', 'c-1']);
    });

    it('the “other” tail of a big board stays inside the tail budget (wraps, never trails)', () => {
        // STACK/FAN/TIMELINE deliberately keep their block row on ONE line (reviewed), so the
        // thing this card bounds is the TAIL: drafts/outtakes must WRAP, never march right forever.
        const cards: Array<{ id: string; kind: 'other'; start: number }> = [];
        for (let i = 0; i < 40; i++) cards.push({ id: `stray-${i}`, kind: 'other', start: Infinity });
        const o = { cardW: CARD_WIDTH, cardH: 380, gapX: ARRANGE_GAP.x, gapY: ARRANGE_GAP.y, orientation: 'timeline' as const };
        const { pos } = planRowLayout(cards, o);
        expect(pos.size).toBe(40);   // never dropped
        for (const p of pos.values()) expect(p.x).toBeLessThanOrEqual(PARK_LINE_WIDTH + CARD_WIDTH);
        // …and they really are ROWS, not one card per line: the top row holds more than one card.
        const ys = [...pos.values()].map(p => p.y);
        expect(ys.filter(y => y === Math.min(...ys)).length).toBeGreaterThan(1);
    });

    it('placing a new card never runs away from the origin (t_f8ddfbc4 seed rule)', () => {
        // 30 new shots landing one after another: each sits at ITS shot-order slot, so the row
        // stays inside a bounded box instead of marching to x = 10000+.
        const xs: number[] = [];
        for (let i = 0; i < 30; i++) xs.push(seedShotX(i));
        expect(Math.max(...xs)).toBe(29 * (CARD_WIDTH + ARRANGE_GAP.x));   // 29 * 600 = 17400 … bounded
        // The bogus rule the bug used (lastShotX + n*step) would have DOUBLED that and kept
        // growing on every edit; the ordered rule is a pure function of the shot index.
        expect(new Set(xs).size).toBe(xs.length);   // no two shots share a slot
    });
});

describe('t_f8ddfbc4 — fit bounds include every node', () => {
    it('boundsOfCards spans the full box of a spread board (fitView covers all)', () => {
        const cards = [
            { id: 'a', x: 0, y: 0, w: CARD_WIDTH, h: 270 },
            { id: 'b', x: 10320, y: 1893, w: CARD_WIDTH, h: 270 },   // the live far card
            { id: 'c', x: 13860, y: 2700, w: CARD_WIDTH, h: 270 },
        ];
        const b = boundsOfCards(cards)!;
        expect(b.minX).toBe(0);
        expect(b.minY).toBe(0);
        expect(b.maxX).toBe(13860 + CARD_WIDTH);   // the RIGHT edge, not the left corner
        expect(b.maxY).toBe(2700 + 270);
        // Every card's box lies inside the bounds — the promise Fit View makes.
        for (const c of cards) {
            expect(c.x).toBeGreaterThanOrEqual(b.minX);
            expect(c.y).toBeGreaterThanOrEqual(b.minY);
            expect(c.x + c.w).toBeLessThanOrEqual(b.maxX);
            expect(c.y + c.h).toBeLessThanOrEqual(b.maxY);
        }
    });

    it('boundsOfCards falls back to the card family box when React Flow has not measured', () => {
        const b = boundsOfCards([{ id: 'unmeasured', x: 100, y: 50 }])!;
        expect(b.maxX).toBe(100 + CARD_WIDTH);
        expect(b.maxY).toBe(50 + CARD_H_FALLBACK);
    });

    it('boundsOfCards returns null for an empty board (nothing to fit)', () => {
        expect(boundsOfCards([])).toBeNull();
    });

    it('the arranged plan’s own bounds cover every placed card', () => {
        const cards = liveShapedBoard().map(c => ({ id: c.id, type: c.type, w: c.w, h: c.h, start: c.start, order: c.order }));
        for (const orientation of ['timeline', 'grid', 'stack', 'fan'] as const) {
            const r = planArrangedCards(cards, { orientation, gridWidth: 1920 });
            const placed = [...r.pos.entries()].map(([id, p]) => ({
                id,
                x: p.x,
                y: p.y,
                w: cards.find(c => c.id === id)?.w,
                h: cards.find(c => c.id === id)?.h,
            }));
            const b = boundsOfCards(placed)!;
            for (const c of placed) {
                expect(c.x).toBeGreaterThanOrEqual(b.minX);
                expect(c.y).toBeGreaterThanOrEqual(b.minY);
                expect(c.x + (c.w ?? CARD_WIDTH)).toBeLessThanOrEqual(b.maxX + 1e-6);
                expect(c.y + (c.h ?? CARD_H_FALLBACK)).toBeLessThanOrEqual(b.maxY + 1e-6);
            }
        }
    });
});

describe('t_f8ddfbc4 — Fit View can actually frame a spread board', () => {
    it('the floor is deep enough for the live board (the old 0.1 was the bug)', () => {
        // The live board spans ~32 400 px. At the OLD minZoom 0.1 a 1900 px viewport could span
        // only 19 000 px — the "Fit View doesn't show all the cards" fail. The new floor frames it.
        const b = { minX: 0, minY: 0, maxX: 32400, maxY: 2000 };
        const zoom = fitZoomFor(b, 1900, 1000)!;
        expect(zoom).toBeGreaterThanOrEqual(MIN_CANVAS_ZOOM);
        expect(zoom).toBeLessThan(0.1);                      // …it HAD to go below the old floor
        expect(1900 / zoom).toBeGreaterThanOrEqual(32400);   // the whole width now fits
    });

    it('a fit of the live-shaped board covers every card in every mode', () => {
        const cards = liveShapedBoard();
        const VW = 1900, VH = 1000;
        for (const orientation of ['timeline', 'grid', 'stack', 'fan'] as const) {
            const r = planArrangedCards(cards, { orientation, gridWidth: VW });
            const placed = [...r.pos.entries()].map(([id, p]) => {
                const c = cards.find(x => x.id === id)!;
                return { id, x: p.x, y: p.y, w: c.w, h: c.h };
            });
            const b = boundsOfCards(placed)!;
            const zoom = fitZoomFor(b, VW, VH)!;
            // The viewport, in flow px at this zoom, spans the whole board box.
            expect(VW / zoom, `${orientation} must span the board width`).toBeGreaterThanOrEqual(b.maxX - b.minX);
            expect(VH / zoom, `${orientation} must span the board height`).toBeGreaterThanOrEqual(b.maxY - b.minY);
        }
    });

    it('a small board is never ballooned past 1×, and an empty one has no fit', () => {
        expect(fitZoomFor(null, 1900, 1000)).toBeNull();
        expect(fitZoomFor({ minX: 0, minY: 0, maxX: 800, maxY: 400 }, 4000, 3000)).toBe(1);
    });
});

describe('t_f8ddfbc4 — wrapBudgetFor never wraps tighter than the floor', () => {
    it('a zoomed-in viewport (small budget) uses the floor, not a sliver column', () => {
        expect(wrapBudgetFor(1920)).toBe(PARK_LINE_WIDTH);
        expect(wrapBudgetFor(800)).toBe(PARK_LINE_WIDTH);
        expect(wrapBudgetFor(0)).toBe(PARK_LINE_WIDTH);
        expect(wrapBudgetFor(undefined)).toBe(PARK_LINE_WIDTH);
    });
    it('a wide screen is honoured', () => {
        expect(wrapBudgetFor(3500)).toBe(3500);
    });
});
