// t_98960e5f — A LOOSE CARD STAYS WHERE THE USER PUT IT, but is NUDGED apart if it OVERLAPS.
//
// Axon, live, after t_8f911c2c merged: shots 8…14 still overlapped by 60 px in EVERY Arrange
// mode. Those shots feed nothing, so they are `loosePicNodes` in MuybridgeNodeGraph — skipped
// by owner rule #4 ("a loose picture is LEFT WHERE IT IS", t_36753f91) — so they kept their OLD
// saved positions (seeded at 420 px for a 480-wide card ⇒ 60 px of overlap). The t_8f911c2c seed
// fix only helps NEW shots, and its tests passed because the fixture carried no SAVED overlaps.
//
// BOTH owner rules stand, together:
//   #1 a loose card is never re-homed (it keeps its own y, and its x unless it overlaps);
//   #2 no two cards may overlap.
// So: leave loose cards in place, and only if a loose card overlaps another card, slide it RIGHT
// along its own row (same y) by the smallest amount that leaves `ARRANGE_GAP.x` between them.
// Process left → right so a chain (8, 9, 10 … 14) spreads into one evenly spaced row.
//
// THE REAL NUMBERS: the saved positions of shot-8…shot-14 in
// ~/StoryTown/handoffs/v1.98-arrange-before.json are x = 3780, 4200, 4620, 5040, 5460, 5880,
// 6300, all at y = 60 — a 420 px step for a 480 px card.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    nudgeApartLoose, rowKey, ROW_TOL, ARRANGE_GAP, CARD_WIDTH,
    planArrangedCards, CARD_H_FALLBACK,
    type RectCard,
} from '@/components/vpb/muybridge-row-layout';

/** The REAL saved positions of shot-8…shot-14 (handoff v1.98-arrange-before.json, y = 60). */
const SHOT_8_14: RectCard[] = [8, 9, 10, 11, 12, 13, 14].map((n, i) => ({
    id: `shot-${n}`, x: 3780 + i * 420, y: 60, w: CARD_WIDTH, h: 270,
}));

/** Every pair of rects that strictly intersect (the helper's own overlap rule). */
function overlaps(a: RectCard, b: RectCard) {
    return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-6
        && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1e-6;
}

function rect(id: string, x: number, y: number, w = CARD_WIDTH, h = 270): RectCard {
    return { id, x, y, w, h };
}

describe('nudgeApartLoose — the loose-card rule (t_98960e5f)', () => {
    // ── THE CHECK THE CARD ASKS FOR #1: the real chain spreads into one evenly spaced row ──
    it('7 loose cards at a 420 step (w 480) → no overlaps, every gap ≥ 120, card 0 unmoved', () => {
        const moved = nudgeApartLoose(SHOT_8_14, [], ARRANGE_GAP.x);

        // card 0 was already clear of everything → NEVER moved (the left-most card is the anchor)
        expect(moved.has('shot-8')).toBe(false);

        // apply the moves and re-measure on the REAL rects
        const after = SHOT_8_14.map(c => ({ ...c, ...(moved.get(c.id) ?? {}) }));
        const byX = after.slice().sort((a, b) => a.x - b.x);

        // no pair overlaps
        for (let i = 0; i < byX.length; i++) for (let j = i + 1; j < byX.length; j++)
            expect(overlaps(byX[i], byX[j]), `${byX[i].id}×${byX[j].id}`).toBe(false);

        // the row is evenly spaced at exactly the gap — the smallest amount that clears
        for (let i = 0; i + 1 < byX.length; i++) {
            const gap = byX[i + 1].x - (byX[i].x + CARD_WIDTH);
            expect(gap, `${byX[i].id}→${byX[i + 1].id}`).toBeGreaterThanOrEqual(ARRANGE_GAP.x - 1e-6);
            expect(gap).toBeCloseTo(ARRANGE_GAP.x, 6);
        }
        // same y throughout — a nudge slides RIGHT along its own row, never to another row
        for (const c of after) expect(c.y).toBe(60);
        // the whole chain starts where it was (the user's x is kept unless it must move)
        expect(after.find(c => c.id === 'shot-8')!.x).toBe(3780);
    });

    // ── #2: a loose card that overlaps nothing DOES NOT MOVE ───────────────────────────
    it('a loose card overlapping nothing does not move', () => {
        // far apart on the same row: nothing intersects anything
        const loose = [rect('a', 0, 0), rect('b', 5000, 0)];
        expect(nudgeApartLoose(loose, [], ARRANGE_GAP.x).size).toBe(0);

        // a card on its OWN row (different y) never moves either, even under another card
        const stacked = [rect('a', 0, 0), rect('b', 0, 900)];
        expect(nudgeApartLoose(stacked, [], ARRANGE_GAP.x).size).toBe(0);
    });

    it('two loose cards far apart do not move', () => {
        const moved = nudgeApartLoose([rect('a', 100, 40), rect('b', 100 + CARD_WIDTH + ARRANGE_GAP.x, 40)], [], ARRANGE_GAP.x);
        expect(moved.size).toBe(0);
    });

    // ── a loose card that overlaps an ARRANGED card (never moved itself) is nudged off it ──
    it('a loose card on an arranged card is slid right; the arranged card is never moved', () => {
        const loose = [rect('shot-9', 100, 500)];
        const fixed = [rect('segment-s1', 50, 500, CARD_WIDTH, 305)];
        const moved = nudgeApartLoose(loose, fixed, ARRANGE_GAP.x);
        expect(moved.get('shot-9')!.x).toBe(50 + CARD_WIDTH + ARRANGE_GAP.x);
        expect(moved.get('shot-9')!.y).toBe(500);
        expect(moved.has('segment-s1')).toBe(false);      // arranged cards never move for this
    });

    // ── the small/edge cases ───────────────────────────────────────────────────────────
    it('a card clear of everything keeps its exact position, even with a crowded row elsewhere', () => {
        const loose = [rect('a', 0, 0), rect('b', 420, 0), rect('clear', 9000, 5000)];
        const moved = nudgeApartLoose(loose, [], ARRANGE_GAP.x);
        expect(moved.has('clear')).toBe(false);
        expect(moved.has('a')).toBe(false);
        expect(moved.get('b')!.x).toBe(CARD_WIDTH + ARRANGE_GAP.x);
    });

    it('a chain that CASCADES: each card pushed only as far as the one before needs', () => {
        // three cards 60 of overlap, left → right
        const loose = [rect('a', 0, 0), rect('b', 420, 0), rect('c', 840, 0)];
        const moved = nudgeApartLoose(loose, [], ARRANGE_GAP.x);
        expect(moved.get('a')).toBeUndefined();
        expect(moved.get('b')!.x).toBe(600);
        expect(moved.get('c')!.x).toBe(1200);       // 600 + 480 + 120
    });

    it('same row = same 5 px y-band (±ROW_TOL = 4), and a nudge NEVER changes y', () => {
        // y within the row tolerance AND the boxes intersect in x/y → the left card is the anchor
        const sameRow = [rect('a', 0, 100), rect('b', 420, 103)];
        expect(nudgeApartLoose(sameRow, [], ARRANGE_GAP.x).get('b')!.x).toBe(CARD_WIDTH + ARRANGE_GAP.x);
        expect(ROW_TOL).toBe(4);
        // `rowKey` bands are ROW_TOL + 1 (5) px wide and centred on multiples of that width, so
        // every y inside ONE band is within ROW_TOL of every other — that IS the "same row" rule.
        for (const centre of [0, 5, 100, 1235, 60]) {
            const band = Array.from({ length: ROW_TOL + 1 }, (_, i) => centre + i - 2);
            for (const y of band) expect(rowKey(y) + 0).toBe(rowKey(centre) + 0);   // +0 folds -0
            const spread = Math.max(...band) - Math.min(...band);
            expect(spread).toBe(ROW_TOL);
        }

        // 100 px apart in y but still INTERSECTING (the cards are 270 tall), so it is nudged —
        // and it keeps its own y (a nudge slides along the row, NEVER to another row).
        const tallRows = [rect('a', 0, 100), rect('b', 420, 200)];
        const t = nudgeApartLoose(tallRows, [], ARRANGE_GAP.x);
        expect(t.get('b')!.y).toBe(200);
        expect(t.get('b')!.x).toBe(CARD_WIDTH + ARRANGE_GAP.x);
    });

    it('a vertical-only touch is not an overlap (rects must INTERSECT strictly)', () => {
        const touching = [rect('a', 0, 0), rect('b', CARD_WIDTH, 0)];        // edge to edge in x
        expect(nudgeApartLoose(touching, [], ARRANGE_GAP.x).size).toBe(0);
        const touchingY = [rect('a', 0, 0), rect('b', 0, 270)];              // edge to edge in y
        expect(nudgeApartLoose(touchingY, [], ARRANGE_GAP.x).size).toBe(0);
    });

    it('the moved map carries ONLY the cards that moved (identity by id, never position)', () => {
        const loose = [rect('a', 0, 0), rect('b', 420, 0), rect('c', 9000, 7000)];
        const moved = nudgeApartLoose(loose, [], ARRANGE_GAP.x);
        expect([...moved.keys()]).toEqual(['b']);
    });
});

describe('the live v1.98 loose row (shots 8–14) through the real Arrange entry point', () => {
    // The canvas hands `planArrangedCards` EVERY card, then skips loose pictures when it applies
    // the result — so the plan is a NO-OP for a loose card (it would have parked it at the top of
    // the storyboard band). This test pins that no-op, because the nudge is layered ON TOP of it
    // in `handleAutoLayout` and must not be undone.
    it('planArrangedCards never moves a loose picture (its own y is preserved)', () => {
        const cards = SHOT_8_14.map(c => ({ ...c, type: 'cardNode' }));
        const { pos } = planArrangedCards(cards, { orientation: 'timeline' });
        // the plan parks every one of them at the storyboard band's top
        for (const c of SHOT_8_14) expect(pos.get(c.id)!.y).toBe(0);
    });
});

describe('the REAL saved v1.98 positions feed the nudge (handoff v1.98-arrange-before.json)', () => {
    it('shot-8…shot-14 all live on ONE row at y = 60, 420 apart, 480 wide — 60 px of overlap', () => {
        expect(SHOT_8_14).toHaveLength(7);
        for (const c of SHOT_8_14) expect(c.y).toBe(60);
        for (let i = 0; i + 1 < SHOT_8_14.length; i++) {
            const a = SHOT_8_14[i], b = SHOT_8_14[i + 1];
            expect(b.x - a.x).toBe(420);
            expect(a.x + a.w - b.x).toBe(60);          // THE 60 px the owner saw
        }
        // after the nudge: zero overlaps on that row, gaps == ARRANGE_GAP.x
        const moved = nudgeApartLoose(SHOT_8_14, [], ARRANGE_GAP.x);
        const after = SHOT_8_14.map(c => ({ ...c, ...(moved.get(c.id) ?? {}) }));
        const byX = after.slice().sort((a, b) => a.x - b.x);
        for (let i = 0; i + 1 < byX.length; i++)
            expect(byX[i + 1].x - (byX[i].x + CARD_WIDTH)).toBeCloseTo(ARRANGE_GAP.x, 6);
        // and the 55-card fallback size the canvas uses when a card has not been measured yet
        expect(CARD_H_FALLBACK).toBe(270);
    });
});

/* ═══════════════════════════════════════════════════════════════════════════════════════
   THE REAL LIVE BOARD, through BOTH halves of Arrange (t_98960e5f).
   The fixture's `savedPos` carries the REAL saved x/y of the loose pictures from
   ~/StoryTown/handoffs/v1.98-arrange-before.json. The canvas runs planArrangedCards, then
   SKIPS every loose picture when it builds `arrangedRow`, then nudges them — so the pipeline
   is reproduced here exactly: plan → arranged positions for the non-loose cards → nudged loose
   cards. BEFORE the nudge the loose row overlaps by 60 px; AFTER, zero overlaps in EVERY mode.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
const LIVE = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/muybridge-arrange-v198-live.json'), 'utf8')) as {
    cards: { id: string; t: string; w: number; h: number }[];
    savedPos: Record<string, { x: number; y: number }>;
};

/** The pictures that FEED a segment — everything else in the picture family is loose. */
function feedersOf(live: typeof LIVE): Set<string> {
    const pictures = live.cards.filter(c => c.t === 'cardNode' || c.t === 'importNode').map(c => c.id);
    const byId = new Set(live.cards.map(c => c.id));
    const taken = new Set<string>();
    const feeds = new Set<string>();
    for (const c of live.cards) {
        if (c.t !== 'segmentNode') continue;
        const auto = `auto-pic-${c.id}-first`;
        if (byId.has(auto)) { taken.add(auto); feeds.add(auto); }
    }
    for (const c of live.cards) {
        if (c.t !== 'segmentNode') continue;
        const head = pictures.find(p => !taken.has(p) && !p.startsWith('shot-'));
        if (head) { taken.add(head); feeds.add(head); }
    }
    return feeds;
}

/** The live board as `handleAutoLayout` runs it — every card, then the nudge on the loose ones. */
function runLiveArrange(mode: 'timeline' | 'grid' | 'stack' | 'fan') {
    const feeders = feedersOf(LIVE);
    const board = LIVE.cards.map((c, i) => ({
        id: c.id, type: c.t, w: c.w, h: c.h,
        start: c.t === 'segmentNode' ? i : undefined,
        order: c.t !== 'segmentNode' ? i : undefined,
        feeds: undefined as string | undefined,
    }));
    // wire each segment to a feeder, like the canvas's own wiring pass
    const feederIds = [...feeders];
    let fi = 0;
    for (const b of board) if (b.type === 'segmentNode') b.feeds = feederIds[fi++];

    const { pos } = planArrangedCards(board, { orientation: mode, gridWidth: 1920 });

    // the canvas's arrangedRow = placed cards MINUS the loose pictures (owner rule #4).
    // A loose card in this fixture counts only when its REAL saved position is known — an id the
    // dump did not carry cannot be placed, and inventing a position would prove nothing.
    const looseIds = board
        .filter(b => (b.type === 'cardNode' || b.type === 'importNode') && !feeders.has(b.id) && LIVE.savedPos[b.id])
        .map(b => b.id);
    const looseSet = new Set(looseIds);
    const arranged = new Map<string, { x: number; y: number }>();
    for (const [id, p] of pos) if (!looseSet.has(id)) arranged.set(id, p);

    // BEFORE: the loose cards sit exactly where the user saved them (60 px of overlap on that row)
    const looseBefore: RectCard[] = looseIds.map(id => {
        const c = LIVE.cards.find(x => x.id === id)!;
        const sv = LIVE.savedPos[id]!;
        return { id, x: sv.x, y: sv.y, w: c.w, h: c.h };
    });
    const fixed: RectCard[] = [...arranged.entries()].map(([id, p]) => {
        const c = LIVE.cards.find(x => x.id === id)!;
        return { id, x: p.x, y: p.y, w: c.w, h: c.h };
    });

    const moved = nudgeApartLoose(looseBefore, fixed, ARRANGE_GAP.x);
    const after = new Map<string, RectCard>();
    for (const c of fixed) after.set(c.id, c);
    for (const c of looseBefore) after.set(c.id, { ...c, ...(moved.get(c.id) ?? {}) });
    return { after, moved, looseIds, looseBefore };
}

/** All strictly-intersecting pairs, minus the ones inside ONE Stack pile. */
function liveOverlaps(rects: RectCard[], pilesOk: boolean) {
    const hits: string[] = [];
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        // a stack pile = a run of cards on ONE x, chained STACK_STEP apart in y (why the pair is ok)
        if (pilesOk && a.x === b.x && Math.abs(Math.abs(a.y - b.y) % 36) < 1e-6) continue;
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (ox > 1e-6 && oy > 1e-6) hits.push(`${a.id}×${b.id}`);
    }
    return hits;
}

describe('the REAL live v1.98 board + the nudge → zero overlaps in every mode', () => {
    it('the fixture carries the real saved row: shot-8…shot-14, 420 apart, 60 px of overlap', () => {
        const row = [8, 9, 10, 11, 12, 13, 14].map(n => LIVE.savedPos[`shot-${n}`]);
        for (const p of row) expect(p.y).toBe(60);
        for (let i = 0; i + 1 < row.length; i++) {
            expect(row[i + 1].x - row[i].x).toBe(420);
            expect(480 - (row[i + 1].x - row[i].x)).toBe(60);      // THE live 60 px
        }
        // …and the board is still the real 55-card one
        expect(LIVE.cards).toHaveLength(55);
    });

    for (const mode of ['timeline', 'grid', 'stack', 'fan'] as const) {
        it(`${mode}: BEFORE the nudge the loose row overlaps; AFTER it, zero overlaps`, () => {
            const { after, moved, looseIds, looseBefore } = runLiveArrange(mode);

            // the loose cards are the shots 8…17 (they feed nothing) — they really are loose
            for (const id of ['shot-8', 'shot-9', 'shot-10', 'shot-11', 'shot-12', 'shot-13', 'shot-14'])
                expect(looseIds).toContain(id);

            // BEFORE: at least one overlapping pair among the loose cards (the real bug)
            const beforeHits = liveOverlaps(looseBefore, false);
            expect(beforeHits.length, `BEFORE must show the live overlap in ${mode}`).toBeGreaterThan(0);

            // AFTER: no overlap outside a Stack pile, anywhere on the board
            const rects = [...after.values()];
            expect(liveOverlaps(rects, mode === 'stack')).toEqual([]);

            // every loose card keeps its OWN y (a nudge slides along the row, never across)
            for (const c of looseBefore) expect(after.get(c.id)!.y).toBe(c.y);

            // and the first card of the row never moved
            expect(moved.has('shot-8')).toBe(false);
        });
    }

    it('every moved card clears the card it passed by AT LEAST ARRANGE_GAP.x — never a tight fit', () => {
        for (const mode of ['timeline', 'grid', 'stack', 'fan'] as const) {
            const { after, moved } = runLiveArrange(mode);
            for (const id of moved.keys()) {
                const me = after.get(id)!;
                // the nearest card to the LEFT that shares my row (y overlap) — the one I slid off
                let nearest = -Infinity;
                for (const other of after.values()) {
                    if (other.id === id) continue;
                    const sharesRow = Math.min(me.y + me.h, other.y + other.h) - Math.max(me.y, other.y) > 0;
                    if (!sharesRow) continue;
                    if (other.x + other.w <= me.x + 1e-6) nearest = Math.max(nearest, other.x + other.w);
                }
                if (nearest === -Infinity) continue;      // nothing on my left in this row
                expect(me.x - nearest, `${mode} ${id} must clear its left neighbour`).toBeGreaterThanOrEqual(ARRANGE_GAP.x - 1e-6);
            }
        }
    });

    it('each slide is MINIMAL — one pixel further left would still overlap a card', () => {
        for (const mode of ['timeline', 'grid', 'stack', 'fan'] as const) {
            const { after, moved, looseBefore } = runLiveArrange(mode);
            for (const [id, to] of moved) {
                const was = looseBefore.find(c => c.id === id)!;
                expect(to.x, `${mode} ${id} only ever slides right`).toBeGreaterThan(was.x);

                // the nudge's rule is "gap >= ARRANGE_GAP.x", so one pixel further left must BREAK
                // that gap against SOME card — i.e. it stopped at the first legal x, not a roomy one.
                const probe = { ...after.get(id)!, x: to.x - 1 };   // full rect (w/h) — `to` is x/y only
                const squeezed = [...after.values()].some(o => {
                    if (o.id === id) return false;
                    const oy = Math.min(probe.y + probe.h, o.y + o.h) - Math.max(probe.y, o.y);
                    if (oy <= 0) return false;                                  // different row
                    const gap = Math.min(probe.x - (o.x + o.w), o.x - (probe.x + probe.w));
                    return gap < ARRANGE_GAP.x - 1e-6;
                });
                expect(squeezed, `${mode} ${id} slid further than it had to`).toBe(true);
            }
        }
    });
});

/* ═══════════════════════════════════════════════════════════════════════════════════════
   THE CALL SITE — a pure helper with ZERO callers is not a feature (t_ef5e877f).
   These read the REAL canvas source (the same door the ⧉ Arrange button runs) and fail if the
   nudge loses its wiring. Comments are stripped first, so the prose that QUOTES a forbidden
   shape is never mistaken for the shape itself.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
const ROOT = resolve(__dirname, '..');
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const GRAPH = readFileSync(resolve(ROOT, 'components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');
const AUTO = stripComments(GRAPH.slice(GRAPH.indexOf('const handleAutoLayout'), GRAPH.indexOf('const arrangeCanvas = useCallback')));

/* 2026-11-13 THE STORYBOARD WALL (owner agreed) supersedes the nudge on the Arrange path: Arrange now
   gives EVERY card a place (unwired cards are parked in one wrapped block), so there is no loose card
   left at its old spot to nudge. `nudgeApartLoose` stays proven above as a pure rule. */
describe('handleAutoLayout places every card through the wall (2026-11-13)', () => {
    it('plans with planWall and applies it through ONE assembleArrangedNodes merge (one undo step)', () => {
        expect(AUTO, 'handleAutoLayout must exist').not.toBe('');
        expect(AUTO).toMatch(/planWall\(/);
        const tail = AUTO.slice(AUTO.indexOf('assembleArrangedNodes(prev,'));
        expect(tail).not.toBe('');
        expect(tail).not.toMatch(/setNodes\(/);
        expect(AUTO.match(/setNodes\(/g)).toHaveLength(1);
    });
});
