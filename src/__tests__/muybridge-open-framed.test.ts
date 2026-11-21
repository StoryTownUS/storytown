import { describe, it, expect } from 'vitest';
import {
    openViewDecision,
    cardShownInPane,
    OPEN_SHOW_FRACTION,
    CARD_WIDTH,
    CARD_H_FALLBACK,
    type Viewport,
} from '@/components/vpb/muybridge-row-layout';

/**
 * ═══ t_a86c69b4 — OPENING THE CANVAS LANDS ON THE BOARD ═══
 *
 * Owner (2026-10-29, Axon live — Klotho First, 71 cards): "On opening Muybridge the viewport is
 * translate(0,0) scale(1) and 0 of 71 cards are on screen — the canvas looks empty until the user
 * presses Fit View."
 *
 * The decision these tests pin: no saved viewport → FIT (the same door the Fit View button runs);
 * a saved viewport that shows no card → FIT; a saved viewport that shows cards → KEEP (the user's
 * own zoom — never fight it).
 */

/** The live Klotho First shape, scaled down: cards spread across a wide board. */
function klothoShapedBoard(n = 71) {
    const cards: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (let i = 0; i < n; i++) {
        cards.push({
            x: (i % 10) * (CARD_WIDTH + 120),
            y: Math.floor(i / 10) * (CARD_H_FALLBACK + 140),
            w: CARD_WIDTH,
            h: CARD_H_FALLBACK,
        });
    }
    return cards;
}

const PANE_W = 1600;
const PANE_H = 900;

describe('cardShownInPane', () => {
    it('is false for the degenerate viewport the live project reported: translate(0,0) scale(1)', () => {
        const vp: Viewport = { x: 0, y: 0, zoom: 1 };
        // A card parked at flow (5000, 300) is far off an identity camera — that is the bug.
        expect(cardShownInPane({ x: 5000, y: 300, w: CARD_WIDTH, h: CARD_H_FALLBACK }, vp, PANE_W, PANE_H)).toBe(false);
    });

    it('is true when the card sits inside the pane', () => {
        const vp: Viewport = { x: 100, y: 100, zoom: 0.5 };
        // flow (300, 300) → screen ((300-100)*0.5, (300-100)*0.5) = (100, 100), inside 1600×900.
        expect(cardShownInPane({ x: 300, y: 300, w: CARD_WIDTH, h: CARD_H_FALLBACK }, vp, PANE_W, PANE_H)).toBe(true);
    });

    it('counts a card whose OPEN_SHOW_FRACTION sliver peeks into the pane as shown', () => {
        const vp: Viewport = { x: 0, y: 0, zoom: 1 };
        const w = CARD_WIDTH;
        // Card's left edge at flow -w + w*OPEN_SHOW_FRACTION → overlaps by exactly that sliver.
        const justEnough = -w + w * OPEN_SHOW_FRACTION;
        expect(cardShownInPane({ x: justEnough, y: 0, w, h: CARD_H_FALLBACK }, vp, PANE_W, PANE_H)).toBe(true);
        // One px less overlap than the threshold → not shown.
        expect(cardShownInPane({ x: justEnough - 2, y: 0, w, h: CARD_H_FALLBACK }, vp, PANE_W, PANE_H)).toBe(false);
    });

    it('rejects a broken camera (non-positive or non-finite zoom) and an unmeasured pane', () => {
        const card = { x: 0, y: 0, w: CARD_WIDTH, h: CARD_H_FALLBACK };
        expect(cardShownInPane(card, { x: 0, y: 0, zoom: 0 }, PANE_W, PANE_H)).toBe(false);
        expect(cardShownInPane(card, { x: 0, y: 0, zoom: -1 }, PANE_W, PANE_H)).toBe(false);
        expect(cardShownInPane(card, { x: 0, y: 0, zoom: Number.NaN }, PANE_W, PANE_H)).toBe(false);
        expect(cardShownInPane(card, { x: 0, y: 0, zoom: 1 }, 0, PANE_H)).toBe(false);
        expect(cardShownInPane(card, { x: 0, y: 0, zoom: 1 }, PANE_W, 0)).toBe(false);
    });
});

describe('openViewDecision — keep | fit on open', () => {
    it('no saved viewport → fit (nobody ever framed this board)', () => {
        expect(openViewDecision(null, klothoShapedBoard(), PANE_W, PANE_H)).toBe('fit');
        expect(openViewDecision(undefined, klothoShapedBoard(), PANE_W, PANE_H)).toBe('fit');
    });

    it('the live project case: identity camera + cards far to the right → fit', () => {
        // The live board's cards all sit past x 5 000; an identity camera at flow (0,0) sees the
        // empty corner above-left of them (sliver column x 0–600 held only the top-left card,
        // which this board excludes by starting at x 1700 — the shipped 71-card board's case).
        const cards = klothoShapedBoard().map((c) => ({ ...c, x: c.x + 1700 }));
        expect(cards.every((c) => c.x >= 1700)).toBe(true);
        expect(openViewDecision({ x: 0, y: 0, zoom: 1 }, cards, PANE_W, PANE_H)).toBe('fit');
    });

    it('a saved viewport that DOES show cards → keep (the user own zoom is theirs)', () => {
        const cards = klothoShapedBoard();
        // A camera zoomed far out centred on the board shows many cards.
        const vp: Viewport = { x: 0, y: 0, zoom: 0.1 };
        expect(openViewDecision(vp, cards, PANE_W, PANE_H)).toBe('keep');
    });

    it('a saved viewport pointing at empty space (e.g. after the one-time tidy) → fit', () => {
        const cards = klothoShapedBoard();
        // Same scale that DID show cards, but panned 100 000 flow px away — a stale corner.
        const vp: Viewport = { x: 100000, y: 100000, zoom: 0.1 };
        expect(openViewDecision(vp, cards, PANE_W, PANE_H)).toBe('fit');
    });

    it('an empty board is never framed → keep', () => {
        expect(openViewDecision({ x: 0, y: 0, zoom: 1 }, [], PANE_W, PANE_H)).toBe('keep');
        expect(openViewDecision(null, [], PANE_W, PANE_H)).toBe('keep');
    });

    it('a broken saved camera → fit', () => {
        expect(openViewDecision({ x: 0, y: 0, zoom: 0 }, klothoShapedBoard(), PANE_W, PANE_H)).toBe('fit');
        expect(openViewDecision({ x: 0, y: 0, zoom: Number.NaN }, klothoShapedBoard(), PANE_W, PANE_H)).toBe('fit');
    });

    it('an unmeasured pane → fit (decide again once React Flow measures)', () => {
        expect(openViewDecision({ x: 0, y: 0, zoom: 0.1 }, klothoShapedBoard(), undefined, undefined)).toBe('fit');
        expect(openViewDecision({ x: 0, y: 0, zoom: 0.1 }, klothoShapedBoard(), 0, 0)).toBe('fit');
    });

    it('uses each card own measured size, not just the fallback box', () => {
        // Camera at flow y 200, zoom 1: a card at flow y 500 with its MEASURED height 380 starts at
        // screen y 300 — inside the 900 px pane. The 270 px fallback box would put it at y 300 too…
        // so the discriminating case is height: the measured 380 reaches into the pane where a
        // card ending at y 200 + 900/1 does not. Pin both directions.
        const vp: Viewport = { x: 0, y: 200, zoom: 1 };
        const tall = [{ x: 0, y: 500, w: CARD_WIDTH, h: 380 }];
        expect(openViewDecision(vp, tall, PANE_W, PANE_H)).toBe('keep');
        // A card wholly below the pane stays out of view even at this camera.
        const below = [{ x: 0, y: 1400, w: CARD_WIDTH, h: 380 }];
        expect(openViewDecision(vp, below, PANE_W, PANE_H)).toBe('fit');
    });
});
