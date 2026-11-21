// Grid drift (2026-11-09, head dev live, 26 cards): three Grid clicks grew the canvas
// 15 927 → 17 490 → 19 053 px — the band was anchored on the loose pictures' LIVE y, and the
// arrange itself moves those pictures under the band. Proof: every preset, run 3× with the
// positions fed back exactly as the canvas applies them, gives the same positions as run 1, and
// the band sits one gap under the tool cards (which the canvas never moves).
import { describe, it, expect } from 'vitest';
import { planArrangedCards, type ArrangeCardIn } from '@/components/vpb/muybridge-row-layout';

const GAP_Y = 60;
const MOVED = new Set(['segmentNode', 'cardNode', 'shotCard', 'importNode']);

function fixture(): ArrangeCardIn[] {
    const tools = ['upscale', 'merge', 'emotion', 'prompt', 'bible'].map((k, i) => ({
        id: `tool-${k}`, type: `${k}Node`, w: 320, h: 300, x: 100 + i * 400, y: 590 + (i % 2) * 1400,
    }));
    const pics = Array.from({ length: 12 }, (_, i) => ({
        id: `shot-${i}`, type: 'cardNode', w: 480, h: 300, x: i * 500, y: 60, order: i,
    }));
    const segs = Array.from({ length: 6 }, (_, i) => ({
        id: `seg-${i}`, type: 'segmentNode', w: 480, h: 380, x: i * 500, y: 900, start: i, feeds: `shot-${i}`,
    }));
    return [...tools, ...pics, ...segs];
}

// The OLD engine's own modes (the Arrange presets left the app 2026-11-13; this engine is kept).
const OLD_MODES = ['timeline', 'grid', 'stack', 'fan'] as const;
const run = (cards: ArrangeCardIn[], orientation: (typeof OLD_MODES)[number]) => {
    const r = planArrangedCards(cards, {
        orientation, gapY: GAP_Y, gridWidth: 3000, cols: 6, paneAspect: 3.5, cellW: 540, cellH: 440, parkLoose: 'below',
    });
    // Apply like the canvas: only the cards it moves; tool cards keep their spot.
    return cards.map(c => (MOVED.has(c.type!) && r.pos.has(c.id) ? { ...c, ...r.pos.get(c.id)! } : c));
};

describe('Arrange is idempotent (grid drift)', () => {
    for (const value of OLD_MODES) {
        it(`${value}: 3 runs give the run-1 positions, band one gap under the tool cards`, () => {
            const once = run(fixture(), value);
            const thrice = run(run(once, value), value);
            expect(thrice).toEqual(once);
            const toolBottom = Math.max(...once.filter(c => !MOVED.has(c.type!)).map(c => c.y! + c.h!));
            const bandTop = Math.min(...once.filter(c => MOVED.has(c.type!)).map(c => c.y!));
            expect(bandTop - toolBottom).toBe(GAP_Y);
        });
    }
});
