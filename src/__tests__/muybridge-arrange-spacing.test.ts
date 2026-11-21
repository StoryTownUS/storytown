// v1.98 Job 1, item 1 (t_8f911c2c) — SPACE BETWEEN CARDS IN EVERY ARRANGE MODE.
//
// The owner (2026-10-26): "Space between cards in every Arrange mode (Timeline, Grid, Stack,
// Fan). Today the Timeline row of shot cards touches edge to edge, other modes are tight."
// Axon measured the live project (55 cards): shot-8 … shot-12 OVERLAPPED by 60 px in EVERY
// mode, because a shot with no saved position was SEEDED at `i * (NODE_WIDTH + NODE_GAP_X)`
// = 420 px — with a 280 px `NODE_WIDTH` — while the real cards are 480 wide.
//
// This file runs the SAME entry point the Arrange button runs — `planArrangedCards()` — over a
// fixture built from the REAL live dump (~/StoryTown/handoffs/v1.98-arrange-before.json, key
// timeline.ns): all 55 cards with their ids, node types and MEASURED sizes, including the shots
// that are NOT on the active timeline (shot-8 … shot-17). The dump carries no wire list, so the
// test models the wiring the canvas holds: every segment is fed by the picture its auto-made
// card names (`auto-pic-<segmentId>-first`), plus the 1:1 pair the dump makes obvious. Either
// way the wiring is identity-by-id, exactly like the real graph.
import { describe, it, expect } from 'vitest';
import {
    planArrangedCards, seedShotX,
    ARRANGE_GAP, CARD_WIDTH, STACK_STEP, FAN_MIN_GAP,
    type ArrangeOrientation, type ArrangeCardIn,
} from '@/components/vpb/muybridge-row-layout';
import live from './fixtures/muybridge-arrange-v198-live.json';

/* ── The live fixture ──────────────────────────────────────────────────────────────
   ~/StoryTown/handoffs/v1.98-arrange-before.json (key timeline.ns): 55 real cards.
   `t` is the REAL node type; `w`/`h` are the MEASURED box. Identities by id, never position. */
interface LiveCard { id: string; t: string; w: number; h: number }
const liveCards = (live as { cards: LiveCard[] }).cards;
const byId = new Map(liveCards.map(c => [c.id, c]));
const allIds = liveCards.map(c => c.id);

/** The picture that feeds each segment, by id. An auto-made `<segmentId>-first` card wins;
 *  otherwise the one unclaimed picture card, in dump order (the live canvas has one segment
 *  per wired shot). Derived from the ids THEMSELVES — never from array position. */
function wireUp(): Map<string, string> {
    const pictures = liveCards.filter(c => c.t === 'cardNode' || c.t === 'importNode').map(c => c.id);
    const taken = new Set<string>();
    const feeds = new Map<string, string>();
    for (const c of liveCards) {
        if (c.t !== 'segmentNode') continue;
        const auto = `auto-pic-${c.id}-first`;
        if (byId.has(auto)) { feeds.set(c.id, auto); taken.add(auto); }
    }
    for (const c of liveCards) {
        if (c.t !== 'segmentNode' || feeds.has(c.id)) continue;
        const head = pictures.find(p => !taken.has(p) && !p.startsWith('shot-'));
        if (head) { feeds.set(c.id, head); taken.add(head); }
    }
    return feeds;
}
const WIRES = wireUp();

/** The live canvas as the canvas hands it to Arrange: id, node type, measured box, and the
 *  feeder relation. `start` is the segment's timeline start (dump order) — with no clips in the
 *  dump, storyboard index is the only honest ordering (never by luck: the ORDER changes nothing
 *  about the gaps this file asserts). */
function liveArrangeCards(): ArrangeCardIn[] {
    return liveCards.map((c, i) => ({
        id: c.id,
        type: c.t,
        w: c.w,
        h: c.h,
        start: c.t === 'segmentNode' ? i : undefined,
        order: c.t !== 'segmentNode' ? i : undefined,
        feeds: WIRES.get(c.id),
    }));
}

/** A card's real box: its own measured w/h (what the engine must use — never NODE_WIDTH). */
function box(id: string, pos: Map<string, { x: number; y: number }>) {
    const c = byId.get(id)!;
    const p = pos.get(id)!;
    return { id, x: p.x, y: p.y, w: c.w, h: c.h };
}

/**
 * Every pair of cards whose REAL rectangles intersect. A STACK PILE is allowed to overlap —
 * that is what makes it a pile (each covered card shows a title strip) — so pairs living in the
 * same pile are excluded. Everything else must not touch.
 */
function overlappingPairs(pos: Map<string, { x: number; y: number }>, piles: string[][]) {
    const pileOf = new Map<string, number>();
    piles.forEach((p, i) => p.forEach(id => pileOf.set(id, i)));
    const rects = allIds.filter(id => pos.has(id)).map(id => box(id, pos));
    const hits: string[] = [];
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        const samePile = pileOf.get(a.id) !== undefined && pileOf.get(a.id) === pileOf.get(b.id);
        if (samePile) continue;
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (overlapX > 1e-6 && overlapY > 1e-6) hits.push(`${a.id} × ${b.id}`);
    }
    return hits;
}

/** The STACK piles the result itself declares: cards on an identical x that CHAIN by STACK_STEP
 *  in y. Two cards that merely share an x by coincidence (a trailer parked under a block, say)
 *  are NOT a pile — a pile is defined by the step, not by the shared x. */
function pileGroups(pos: Map<string, { x: number; y: number }>, ids: string[]): string[][] {
    const byX = new Map<number, string[]>();
    for (const id of ids) {
        const x = Math.round((pos.get(id)?.x ?? 0) * 1000) / 1000;
        if (!byX.has(x)) byX.set(x, []);
        byX.get(x)!.push(id);
    }
    const piles: string[][] = [];
    for (const column of byX.values()) {
        const sorted = column.slice().sort((a, b) => pos.get(a)!.y - pos.get(b)!.y);
        let run: string[] = [];
        for (const id of sorted) {
            const prev = run[run.length - 1];
            if (prev && Math.abs(pos.get(id)!.y - (pos.get(prev)!.y + STACK_STEP)) < 1e-6) run.push(id);
            else { if (run.length > 1) piles.push(run); run = [id]; }
        }
        if (run.length > 1) piles.push(run);
    }
    return piles;
}

/** Rows of cards that share a y-band, each sorted left → right — the neighbour test's input. */
function rowsOf(pos: Map<string, { x: number; y: number }>, ids: string[]) {
    const rows = new Map<number, string[]>();
    for (const id of ids) {
        const y = pos.get(id)!.y;
        if (!rows.has(y)) rows.set(y, []);
        rows.get(y)!.push(id);
    }
    return [...rows.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([y, r]) => ({ y, ids: r.slice().sort((a, b) => pos.get(a)!.x - pos.get(b)!.x) }));
}

const modes: ArrangeOrientation[] = ['timeline', 'grid', 'stack', 'fan'];

describe('planArrangedCards — the live v1.98 canvas (55 cards, every Arrange mode)', () => {
    // The fixture really is the live board, wired like the canvas wires it.
    it('the fixture is the real 55-card live board, and it really is wired', () => {
        expect(liveCards).toHaveLength(55);
        expect(liveCards.filter(c => c.t === 'cardNode')).toHaveLength(16);
        expect(liveCards.filter(c => c.t === 'importNode')).toHaveLength(22);
        expect(liveCards.filter(c => c.t === 'segmentNode')).toHaveLength(17);
        expect(WIRES.size).toBeGreaterThan(0);
        // every 480-wide card — the family the seeding maths must use, never NODE_WIDTH (280)
        for (const c of liveCards) expect(c.w).toBe(CARD_WIDTH);
        // the shots that were NOT on the active timeline are in the fixture
        for (const id of ['shot-8', 'shot-9', 'shot-10', 'shot-11', 'shot-12']) expect(byId.has(id)).toBe(true);
    });

    // ── 1. NO TWO CARDS OVERLAP, except inside one Stack pile ────────────────────────
    for (const mode of modes) {
        it(`${mode}: no two cards' rects overlap (Stack piles exempt)`, () => {
            const { pos } = planArrangedCards(liveArrangeCards(), { orientation: mode, gridWidth: 1920 });
            const piles = mode === 'stack' ? pileGroups(pos, allIds) : [];
            expect(overlappingPairs(pos, piles)).toEqual([]);
        });
    }

    // ── 2. MIN GAPS PER MODE ─────────────────────────────────────────────────────────
    it('timeline: neighbouring cards on a row keep ≥ 80 px of clear space', () => {
        const { pos } = planArrangedCards(liveArrangeCards(), { orientation: 'timeline' });
        for (const row of rowsOf(pos, allIds)) {
            for (let i = 0; i + 1 < row.ids.length; i++) {
                const a = box(row.ids[i], pos), b = box(row.ids[i + 1], pos);
                expect(b.x - (a.x + a.w)).toBeGreaterThanOrEqual(80 - 1e-6);
            }
        }
    });

    it('grid: neighbours keep ≥ 120 px of clear space BOTH WAYS', () => {
        const { pos } = planArrangedCards(liveArrangeCards(), { orientation: 'grid', gridWidth: 1920 });
        const rows = rowsOf(pos, allIds);
        for (const row of rows) {
            for (let i = 0; i + 1 < row.ids.length; i++) {
                const a = box(row.ids[i], pos), b = box(row.ids[i + 1], pos);
                expect(b.x - (a.x + a.w)).toBeGreaterThanOrEqual(120 - 1e-6);
            }
        }
        // …and vertically: each y-band clears the tallest card of the band above it
        for (let i = 0; i + 1 < rows.length; i++) {
            const bandBottom = Math.max(...rows[i].ids.map(id => pos.get(id)!.y + byId.get(id)!.h));
            expect(rows[i + 1].y - bandBottom).toBeGreaterThanOrEqual(120 - 1e-6);
        }
    });

    it('stack: THE SHOTS pile — exactly STACK_STEP apart in y, sharing one x', () => {
        // STACK piles a shot's SHOT cards (the segments), one title strip apart; the feeders ride
        // the arc above. The live board wires exactly ONE feeder per shot, so no multi-card pile
        // exists there — the rule is asserted on the shape that DOES pile: one picture feeding
        // TWO shots (the owner's "2 videos under one picture").
        const board: ArrangeCardIn[] = [
            { id: 'pic-head', type: 'cardNode', w: 480, h: 270 },
            { id: 'seg-1', type: 'segmentNode', w: 480, h: 305, start: 10, feeds: 'pic-head' },
            { id: 'seg-2', type: 'segmentNode', w: 480, h: 305, start: 20, feeds: 'pic-head' },
        ];
        const { pos, pileCount } = planArrangedCards(board, { orientation: 'stack', gridWidth: 1920 });
        expect(pos.get('seg-2')!.y - pos.get('seg-1')!.y).toBeCloseTo(STACK_STEP, 6);
        expect(pos.get('seg-2')!.x).toBe(pos.get('seg-1')!.x);           // one column
        expect(pos.get('pic-head')!.y).toBeLessThan(pos.get('seg-1')!.y); // the feeder is above
        expect(pileCount.get('seg-1')).toBe(1);                          // 1 input, so no 'N images'
        // and on the LIVE board every shot still clears its feeder by the full block gap
        const live = planArrangedCards(liveArrangeCards(), { orientation: 'stack', gridWidth: 1920 });
        for (const id of live.pos.keys()) {
            const c = byId.get(id)!;
            if (c.t !== 'segmentNode') continue;
            const feederId = WIRES.get(id);
            if (!feederId) continue;
            const f = box(feederId, live.pos), s = box(id, live.pos);
            expect(s.y - (f.y + f.h)).toBeGreaterThanOrEqual(ARRANGE_GAP.y - 1e-6);
        }
    });

    it('stack: DIFFERENT piles/columns keep ≥ 60 px of clear space', () => {
        const { pos } = planArrangedCards(liveArrangeCards(), { orientation: 'stack', gridWidth: 1920 });
        // the piles the layout itself declares, as REAL rect lists, then the generic pair scan
        const piles = pileGroups(pos, allIds);
        const pileIdOf = new Map<string, number>();
        piles.forEach((p, i) => p.forEach(id => pileIdOf.set(id, i)));
        const rects = allIds.map(id => ({ ...box(id, pos), pile: pileIdOf.get(id) }));
        for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i], b = rects[j];
            if (a.pile !== undefined && a.pile === b.pile) continue;   // same pile
            const gapX = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
            const gapY = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
            // they must clear on at least ONE axis by the owner's 60px
            expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(60 - 1e-6);
        }
    });

    it('fan: zero overlapping rects and ≥ FAN_MIN_GAP between neighbours', () => {
        const { pos } = planArrangedCards(liveArrangeCards(), { orientation: 'fan', gridWidth: 1920 });
        expect(overlappingPairs(pos, [])).toEqual([]);
        for (const row of rowsOf(pos, allIds)) {
            for (let i = 0; i + 1 < row.ids.length; i++) {
                const a = box(row.ids[i], pos), b = box(row.ids[i + 1], pos);
                expect(b.x - (a.x + a.w)).toBeGreaterThanOrEqual(FAN_MIN_GAP - 1e-6);
            }
        }
    });

    // ── 3. NOTHING IS DROPPED — including cards NOT on the timeline ──────────────────
    for (const mode of modes) {
        it(`${mode}: every one of the 55 input ids is placed (shot-8 … shot-17 included)`, () => {
            const { pos } = planArrangedCards(liveArrangeCards(), { orientation: mode, gridWidth: 1920 });
            for (const id of allIds) expect(pos.has(id), `${id} missing in ${mode}`).toBe(true);
            for (const id of ['shot-8', 'shot-9', 'shot-10', 'shot-11', 'shot-12'])
                expect(pos.has(id)).toBe(true);
        });
    }

    it('the shots off the active timeline are PARKED clear of the arranged blocks, never on top', () => {
        // The measured bug: shot-8 … shot-12 kept their seeded spots (i × 420 for a 480 card),
        // so they overlapped each other in EVERY mode. They are not in any block (no segment
        // wires them), so the layout parks them like the other leftovers — placed, spaced, and
        // clear of every arranged card.
        for (const mode of modes) {
            const { pos } = planArrangedCards(liveArrangeCards(), { orientation: mode, gridWidth: 1920 });
            const piles = mode === 'stack' ? pileGroups(pos, allIds) : [];
            expect(overlappingPairs(pos, piles)).toEqual([]);
            const offTl = ['shot-8', 'shot-9', 'shot-10', 'shot-11', 'shot-12'];
            const sorted = offTl.slice().sort((a, b) => pos.get(a)!.x - pos.get(b)!.x);
            for (let i = 0; i + 1 < sorted.length; i++) {
                const a = box(sorted[i], pos), b = box(sorted[i + 1], pos);
                const gapX = b.x - (a.x + a.w);
                const gapY = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
                expect(Math.max(gapX, gapY)).toBeGreaterThan(0);
            }
        }
    });

    // ── 4. THE ▲/▼ DIRECTION IS UNCHANGED ───────────────────────────────────────────
    it('▲ (default) puts a shot’s inputs above it; ▼ puts them below — in every mode', () => {
        // A wired pair (a picture feeding a shot) — the relation the live board holds.
        const pair: ArrangeCardIn[] = [
            { id: 'pic-a', type: 'cardNode', w: 480, h: 270 },
            { id: 'seg-a', type: 'segmentNode', w: 480, h: 305, start: 10, feeds: 'pic-a' },
        ];
        for (const mode of modes) {
            const up = planArrangedCards(pair, { orientation: mode }).pos;
            expect(up.get('pic-a')!.y, `${mode} ▲`).toBeLessThan(up.get('seg-a')!.y);
            const down = planArrangedCards(pair, { orientation: mode, inputsAbove: false }).pos;
            expect(down.get('pic-a')!.y, `${mode} ▼`).toBeGreaterThan(down.get('seg-a')!.y);
        }
    });

    // ── 5. SEEDING A FRESH SHOT LIST (no saved positions) ───────────────────────────
    it('seeds 6 fresh shots with the REAL card width — no overlap, ≥ 80 px apart', () => {
        const xs = Array.from({ length: 6 }, (_, i) => seedShotX(i, CARD_WIDTH, ARRANGE_GAP.x));
        expect(xs).toHaveLength(6);
        expect(xs[0]).toBe(0);
        for (let i = 0; i + 1 < xs.length; i++) {
            expect(xs[i + 1] - xs[i]).toBe(CARD_WIDTH + ARRANGE_GAP.x);
            expect(xs[i + 1] - xs[i]).toBeGreaterThanOrEqual(CARD_WIDTH + 80);
        }
        // the seeded row, as real rects, never overlaps
        const rects = xs.map((x, i) => ({ id: `s${i}`, x, y: 0, w: CARD_WIDTH, h: 270 }));
        for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i], b = rects[j];
            expect(a.x < b.x + b.w && b.x < a.x + a.w).toBe(false);
        }
    });

    // ── 5b. SEEDING IS NOT ENOUGH FOR A *SAVED* CARD (t_98960e5f) ────────────────────
    // The seed only helps a card that has NO position yet. The live shots 8…14 already HAD a
    // saved x (a 420 step for a 480 card), so every mode still showed a 60 px overlap until the
    // loose-card nudge. The other half of the rule lives in `nudgeApartLoose` —
    // proof: `src/__tests__/muybridge-loose-nudge.test.ts` (the REAL positions of shot-8…14).
    it('a SAVED row (420 step, the live 60 px overlap) is still not fixed by seeding alone', () => {
        const saved = [8, 9, 10, 11, 12, 13, 14].map((n, i) => ({
            id: `shot-${n}`, x: 3780 + i * 420, y: 60, w: CARD_WIDTH, h: 270,
        }));
        // the seed's own step (600) would clear them — proof that seeding and the saved row differ
        expect(seedShotX(1) - seedShotX(0)).toBe(CARD_WIDTH + ARRANGE_GAP.x);
        expect(420).toBeLessThan(CARD_WIDTH + ARRANGE_GAP.x);
        // and the overlap those REAL saved positions carry is exactly the 60 px Axon measured
        for (let i = 0; i + 1 < saved.length; i++)
            expect(saved[i].x + saved[i].w - saved[i + 1].x).toBe(60);
    });

    it('the seed step is the 480-family card width, never NODE_WIDTH (280)', () => {
        expect(CARD_WIDTH).toBe(480);
        expect(seedShotX(3, CARD_WIDTH, ARRANGE_GAP.x)).toBe(3 * (CARD_WIDTH + ARRANGE_GAP.x));
        // the old bug: 3 × (280 + 140) = 1260 → 60 px of overlap on a 480 card
        expect(seedShotX(3, CARD_WIDTH, ARRANGE_GAP.x)).toBeGreaterThan(3 * (280 + 140));
        // the step's DEFAULT is the 480 family too — a caller that passes nothing still clears
        expect(seedShotX(1) - seedShotX(0)).toBe(CARD_WIDTH + ARRANGE_GAP.x);
    });

    it('the ONE gap constant serves every mode (Timeline ≥80: ARRANGE_GAP.x = 120)', () => {
        expect(ARRANGE_GAP.x).toBeGreaterThanOrEqual(80);
        expect(ARRANGE_GAP.y).toBeGreaterThanOrEqual(80);
    });
});
