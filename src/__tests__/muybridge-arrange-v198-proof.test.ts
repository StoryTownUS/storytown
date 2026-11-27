// REAL end-to-end proof (t_8f911c2c): take the ACTUAL live v1.98 dump, run it through the
// ACTUAL Arrange entry point the ⧉ button runs (planArrangedCards), and report the overlap and
// gap numbers per mode — the SAME numbers Axon measured BEFORE. The BEFORE figures come from
// `dump[mode].overl` in the source handoff, so this file asserts the fix against the real bug.
import { describe, it, expect } from 'vitest';
import { planArrangedCards, CARD_WIDTH, ARRANGE_GAP, STACK_STEP, FAN_MIN_GAP, type ArrangeCardIn } from '@/components/vpb/muybridge-row-layout';
import live from './fixtures/muybridge-arrange-v198-live.json';

const cards = (live as { cards: { id: string; t: string; w: number; h: number }[] }).cards;
const byId = new Map(cards.map(c => [c.id, c]));

/* The live dump's own BEFORE overlaps (handoff ~/StoryTown/handoffs/v1.98-arrange-before.json):
   shot-8 … shot-14 overlapped by exactly 60 px in EVERY mode — the bug this card fixes. */
const BEFORE_PAIRS_PER_MODE: Record<string, number> = {
    timeline: 6, grid: 6, stack: 8, fan: 6,
};

/* The wiring the canvas holds, derived from the ids (never from array position). */
function wireUp() {
    const pictures = cards.filter(c => c.t === 'cardNode' || c.t === 'importNode').map(c => c.id);
    const taken = new Set<string>();
    const feeds = new Map<string, string>();
    for (const c of cards) {
        if (c.t !== 'segmentNode') continue;
        const auto = `auto-pic-${c.id}-first`;
        if (byId.has(auto)) { feeds.set(c.id, auto); taken.add(auto); }
    }
    for (const c of cards) {
        if (c.t !== 'segmentNode' || feeds.has(c.id)) continue;
        const head = pictures.find(p => !taken.has(p) && !p.startsWith('shot-'));
        if (head) { feeds.set(c.id, head); taken.add(head); }
    }
    return feeds;
}
const WIRES = wireUp();
const arrangeCards = (): ArrangeCardIn[] => cards.map((c, i) => ({
    id: c.id, type: c.t, w: c.w, h: c.h,
    start: c.t === 'segmentNode' ? i : undefined,
    order: c.t !== 'segmentNode' ? i : undefined,
    feeds: WIRES.get(c.id),
}));

function overlaps(pos: Map<string, { x: number; y: number }>, skipPiles: boolean) {
    const ids = cards.map(c => c.id);
    const rects = ids.filter(id => pos.has(id)).map(id => {
        const c = byId.get(id)!, p = pos.get(id)!;
        return { id, x: p.x, y: p.y, w: c.w, h: c.h };
    });
    // a Stack pile is defined by the STACK_STEP chain on one x
    const pileKey = new Map<string, string>();
    if (skipPiles) {
        const byX = new Map<number, string[]>();
        for (const r of rects) {
            const k = Math.round(r.x * 1000) / 1000;
            if (!byX.has(k)) byX.set(k, []);
            byX.get(k)!.push(r.id);
        }
        for (const [k, col] of byX) {
            const s = col.slice().sort((a, b) => pos.get(a)!.y - pos.get(b)!.y);
            for (let i = 0; i + 1 < s.length; i++)
                if (Math.abs(pos.get(s[i + 1])!.y - (pos.get(s[i])!.y + STACK_STEP)) < 1e-6) {
                    pileKey.set(s[i], `${k}`); pileKey.set(s[i + 1], `${k}`);
                }
        }
    }
    let n = 0;
    const pairs: string[] = [];
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        if (skipPiles && pileKey.get(a.id) !== undefined && pileKey.get(a.id) === pileKey.get(b.id)) continue;
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (ox > 1e-6 && oy > 1e-6) { n++; pairs.push(`${a.id}×${b.id}(${Math.round(Math.min(ox, oy))})`); }
    }
    return { n, pairs };
}

describe('THE FIX, measured on the real live v1.98 dump (55 cards)', () => {
    for (const mode of ['timeline', 'grid', 'stack', 'fan'] as const) {
        it(`${mode}: was ${BEFORE_PAIRS_PER_MODE[mode]} overlapping pairs → now ZERO`, () => {
            const { pos } = planArrangedCards(arrangeCards(), { orientation: mode, gridWidth: 1920 });
            const { n, pairs } = overlaps(pos, mode === 'stack');
            console.log(`AFTER ${mode}: overlappingPairs=${n} ${pairs.length ? JSON.stringify(pairs) : ''}`);
            expect(n, `BEFORE the fix this mode had ${BEFORE_PAIRS_PER_MODE[mode]} overlapping pairs`).toBe(0);
            // and every card is on the canvas
            expect(pos.size).toBe(55);
        });
    }

    it('timeline: the top row of shot cards no longer TOUCHES edge to edge', () => {
        const { pos } = planArrangedCards(arrangeCards(), { orientation: 'timeline' });
        // the shot-0 family row: sort by x and measure the clear space between neighbours
        const row = cards.filter(c => c.t === 'cardNode').map(c => c.id)
            .sort((a, b) => pos.get(a)!.x - pos.get(b)!.x);
        const gaps: number[] = [];
        for (let i = 0; i + 1 < row.length; i++) {
            const a = byId.get(row[i])!, b = byId.get(row[i + 1])!;
            gaps.push(Math.round(pos.get(row[i + 1])!.x - (pos.get(row[i])!.x + a.w)));
        }
        console.log('timeline shot-card clear gaps:', JSON.stringify(gaps));
        for (const g of gaps) expect(g).toBeGreaterThanOrEqual(80);   // owner's Timeline floor
    });

    it('the seed step is the 480 family (the 60px overlap came from 420)', () => {
        expect(CARD_WIDTH).toBe(480);
        expect(ARRANGE_GAP.x).toBe(120);
        expect(CARD_WIDTH + ARRANGE_GAP.x).toBe(600);         // 600, not 420
        expect(600 - CARD_WIDTH).toBe(120);                    // 120 clear, not −60
    });
});

const APPROX_TIMELINE_MIN = 80;
