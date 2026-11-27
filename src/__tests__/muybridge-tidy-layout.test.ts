/**
 * ═══ t_59585f52 — TIDY A SPREAD BOARD INTO ONE CLEAN TOP-DOWN LAYOUT ═══
 *
 * Owner (2026-10-29): "a good layout, organized and clean. Make it happen."
 * Axon, live (Klotho First, 71 cards, after t_f8ddfbc4): Fit View frames all 71 but the board is
 * still two far clusters — the segments on the left and a long loose row far right — so everything
 * is tiny. The positions SAVED before the layout fixes are never re-laid out: Arrange only ever ran
 * when the user clicked ⧉.
 *
 * What this card builds (READ operations.md §0 — REUSE Arrange, never a second layout engine):
 *   1. ONE layout, top to bottom and BOUNDED: the blocks in shot order, wrapped at the wrap budget
 *      (`wrapBudgetFor` / `PARK_LINE_WIDTH`), each shot's inputs above it; every card no block
 *      claimed — the loose pictures AND the drafts/outtakes — in WRAPPED rows directly BELOW the
 *      shots, never off to the right.
 *   2. A SPREAD board is tidied ONCE, on load, when its width is over the threshold
 *      (`isSpreadBoard` — > `TIDY_MIN_WIDTH_PX`, or > `TIDY_SPREAD_FACTOR` × the layout's natural
 *      width). An in-bounds hand-arranged board is NEVER re-arranged.
 *   3. The ⧉ Arrange button keeps working and produces that same layout on demand; the canvas's
 *      `handleAutoLayout` is the ONE door all of this runs through.
 *
 * Never moved / renamed: `sequence-in` / `sequence-out` handles, cable colours, and positions are
 * always BY NODE ID — never by array index.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    planArrangedCards,
    planRowLayout,
    boundsOfCards,
    fitZoomFor,
    isSpreadBoard,
    wrapBudgetFor,
    columnsForAspect,
    paneAspectOf,
    TIDY_MIN_WIDTH_PX,
    TIDY_SPREAD_FACTOR,
    TIDY_MIN_TALL_FACTOR,
    PARK_LINE_WIDTH,
    CARD_WIDTH,
    ARRANGE_GAP,
} from '../components/vpb/muybridge-row-layout';

const CARD_H = 270;
/** The OWNER's canvas pane: 1880 × 420 (aspect ≈ 4.48 : 1) — t_11106a22. */
const PANE_W = 1880;
const PANE_H = 420;
const PANE_ASPECT = paneAspectOf(PANE_W, PANE_H);

/** A spread board: two clusters 30 000 px apart — the exact shape the owner's live board had. */
function spreadBoard() {
    const cards: Array<{ id: string; type: string; w: number; h: number; start?: number; order?: number }> = [];
    // LEFT cluster — the shots that ARE on the timeline, each fed by its own picture.
    for (let i = 0; i < 8; i++) {
        cards.push({ id: `shot-${i}`, type: 'cardNode', w: CARD_WIDTH, h: CARD_H, order: i });
        cards.push({ id: `segment-${i}`, type: 'segmentNode', w: CARD_WIDTH, h: CARD_H, start: i * 4000 });
    }
    // RIGHT cluster — the loose pictures + drafts, parked 30 000 px away (the "far right" row).
    for (let i = 8; i < 16; i++) cards.push({ id: `shot-${i}`, type: 'cardNode', w: CARD_WIDTH, h: CARD_H, order: i });
    for (let i = 0; i < 6; i++) cards.push({ id: `draft-${i}`, type: 'output', w: CARD_WIDTH, h: CARD_H, order: 100 + i });
    return cards;
}

/** Wire each segment to its picture (id-based, the same relation the canvas's wiring pass reads). */
function wired(rows: ReturnType<typeof spreadBoard>) {
    return rows.map(c => (c.type === 'segmentNode' ? { ...c, feeds: `shot-${c.id.split('-')[1]}` } : c));
}

/** The plan's own bounds — what the tidy layout actually spans.
 *  t_11106a22: `gridWidth`/`cols`/the cell size come from the PANE's shape (1880×420), exactly as
 *  `handleAutoLayout` computes them, so the board's aspect is measured against the real pane. */
function planBounds(cards: ReturnType<typeof spreadBoard>, orientation: 'timeline' | 'grid' = 'timeline') {
    const cols = columnsForAspect(cards.length, PANE_ASPECT, CARD_WIDTH + ARRANGE_GAP.x, CARD_H + ARRANGE_GAP.y);
    const r = planArrangedCards(cards, {
        orientation,
        gridWidth: 1920,
        parkLoose: 'below',
        cols, paneAspect: PANE_ASPECT,
        cellW: CARD_WIDTH + ARRANGE_GAP.x, cellH: CARD_H + ARRANGE_GAP.y,
    });
    const placed = [...r.pos.entries()].map(([id, p]) => ({
        id, x: p.x, y: p.y,
        w: cards.find(c => c.id === id)?.w,
        h: cards.find(c => c.id === id)?.h,
    }));
    return { bounds: boundsOfCards(placed)!, placed, row: r };
}

/** Two boxes overlap strictly (an edge-to-edge touch is clear). */
function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
    return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-6
        && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1e-6;
}

describe('t_59585f52 — the one tidy layout is BOUNDED and top-down', () => {
    it('a 30 000 px spread board is tidied into a bounded box', () => {
        const cards = wired(spreadBoard());
        // BEFORE: two clusters 30 000 px apart — the live board Axon measured.
        const before = boundsOfCards([
            ...cards.filter(c => c.type !== 'segmentNode' && c.id !== 'shot-8')
                .map((c, i) => ({ id: c.id, x: i * 600, y: 0, w: c.w, h: c.h })),
            { id: 'shot-8', x: 30_000, y: 0, w: CARD_WIDTH, h: CARD_H },
            { id: 'shot-9', x: 30_600, y: 0, w: CARD_WIDTH, h: CARD_H },
        ])!;
        expect(before.maxX - before.minX).toBeGreaterThan(30_000);

        const { bounds } = planBounds(cards);
        const cols = columnsForAspect(cards.length, PANE_ASPECT, CARD_WIDTH + ARRANGE_GAP.x, CARD_H + ARRANGE_GAP.y);
        const width = bounds.maxX - bounds.minX;
        const height = bounds.maxY - bounds.minY;
        // AFTER (t_11106a22): the board wraps to the PANE's SHAPE — `cols` cells wide — not the old
        // 4-card PARK_LINE_WIDTH slab. Bounded by the column count the pane's aspect asks for.
        expect(width).toBeLessThanOrEqual(cols * (CARD_WIDTH + ARRANGE_GAP.x) + CARD_WIDTH);
        expect(width).toBeLessThan(before.maxX - before.minX);          // never the old 30 000 px span
        expect(height).toBeLessThan(200_000);                          // a page, not a sliver column
        // The tidied box is readable rather than confetti: a Fit View at a 1900x1000 viewport
        // lands at a zoom that fits it AND stays well above the canvas's 0.02 floor.
        const zoom = fitZoomFor(bounds, 1900, 1000)!;
        expect(zoom).toBeGreaterThan(0.02);
        expect(1900 / zoom).toBeGreaterThanOrEqual(width);
    });

    it('the blocks keep SHOT ORDER down the page (timeline order, id by id)', () => {
        const cards = wired(spreadBoard());
        const { placed } = planBounds(cards);
        const byId = new Map(placed.map(p => [p.id, p]));
        // Reading order: line by line, left → right — the shots the timeline holds come out in
        // shot order, each block below the one before it once the line wraps.
        for (let i = 0; i + 1 < 8; i++) {
            const a = byId.get(`segment-${i}`)!, b = byId.get(`segment-${i + 1}`)!;
            const aBefore = a.y < b.y - 1 || (Math.abs(a.y - b.y) <= 1 && a.x <= b.x);
            expect(aBefore, `segment-${i} must come before segment-${i + 1}`).toBe(true);
        }
    });

    it("each shot's inputs sit on the row ABOVE it (the existing direction setting)", () => {
        const cards = wired(spreadBoard());
        const { placed } = planBounds(cards);
        const byId = new Map(placed.map(p => [p.id, p]));
        for (let i = 0; i < 8; i++) {
            const pic = byId.get(`shot-${i}`)!;
            const seg = byId.get(`segment-${i}`)!;
            expect(seg.y, `segment-${i} must sit BELOW its picture (inputs above)`).toBeGreaterThan(pic.y);
            // …and they share a column (the block is one column, centred on its own footprint).
            expect(Math.abs((seg.x + seg.w / 2) - (pic.x + pic.w / 2))).toBeLessThan(CARD_WIDTH);
        }
    });

    it('loose pictures and drafts land in WRAPPED rows BELOW the shots — never off to the right', () => {
        const cards = wired(spreadBoard());
        const { placed, bounds } = planBounds(cards);
        const byId = new Map(placed.map(p => [p.id, p]));

        // Every shot block bottom — the loose page must start below ALL of it.
        const shotsBottom = Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map(i => {
            const s = byId.get(`segment-${i}`)!;
            return s.y + s.h;
        }));
        const loose = [...placed.filter(p => p.id.startsWith('shot-') && Number(p.id.split('-')[1]) >= 8),
            ...placed.filter(p => p.id.startsWith('draft-'))];
        expect(loose.length).toBe(8 + 6);                 // none dropped
        const cols = columnsForAspect(cards.length, PANE_ASPECT, CARD_WIDTH + ARRANGE_GAP.x, CARD_H + ARRANGE_GAP.y);
        for (const c of loose) {
            expect(c.y, `${c.id} must be BELOW the arranged band`).toBeGreaterThanOrEqual(shotsBottom);
            // …and inside the bounded page (the pane-shaped column budget), never trailing right.
            expect(c.x + c.w).toBeLessThanOrEqual(bounds.maxX + 1e-6);
            expect(c.x).toBeLessThanOrEqual(cols * (CARD_WIDTH + ARRANGE_GAP.x));
        }
        // WRAPPED, not one endless row: the loose page really holds more than one line.
        const looseYs = new Set(loose.map(c => c.y));
        expect(looseYs.size).toBeGreaterThan(1);
    });

    it('no two cards overlap anywhere on the tidied board', () => {
        const cards = wired(spreadBoard());
        const { placed } = planBounds(cards);
        const hits: string[] = [];
        for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
            if (overlaps(placed[i], placed[j])) hits.push(`${placed[i].id}×${placed[j].id}`);
        }
        expect(hits).toEqual([]);
    });

    it('every card survives the tidy — same ids out as in, sequence ids untouched', () => {
        const cards = wired(spreadBoard());
        const { row } = planBounds(cards);
        expect([...row.pos.keys()].sort()).toEqual(cards.map(c => c.id).sort());
        // The sequence handles are NOT touched by a layout — they are never renamed or moved.
        // (Grep-level proof: the layout engine never mentions them at all.)
        const src = readFileSync(resolve(__dirname, '../components/vpb/muybridge-row-layout.ts'), 'utf8');
        expect(src).not.toMatch(/sequence-in|sequence-out/);
    });
});

describe('t_59585f52 — isSpreadBoard is the ONE threshold rule', () => {
    it('a board wider than TIDY_MIN_WIDTH_PX is a spread', () => {
        expect(TIDY_MIN_WIDTH_PX).toBe(8000);
        expect(isSpreadBoard({ minX: 0, minY: 0, maxX: 8001, maxY: 100 }, 0)).toBe(true);
        expect(isSpreadBoard({ minX: 0, minY: 0, maxX: 8000, maxY: 100 }, 0)).toBe(false);
    });

    it('a board more than TIDY_SPREAD_FACTOR × its own natural width is a spread', () => {
        expect(TIDY_SPREAD_FACTOR).toBe(3);
        // natural width 5000 → the threshold is 15 000 (3×), which BEATS the 8 000 floor.
        expect(isSpreadBoard({ minX: 0, minY: 0, maxX: 15_001, maxY: 100 }, 5000)).toBe(true);
        expect(isSpreadBoard({ minX: 0, minY: 0, maxX: 14_999, maxY: 100 }, 5000)).toBe(false);
    });

    it('an in-bounds hand-arranged board is NEVER a spread (the owner rule)', () => {
        // A tidy, hand-placed board: 4 cards at the wrap budget's own reach.
        const natural = wrapBudgetFor(1920);
        expect(isSpreadBoard({ minX: 0, minY: 0, maxX: natural, maxY: 900 }, natural)).toBe(false);
        expect(isSpreadBoard({ minX: 0, minY: 0, maxX: 2400, maxY: 900 }, natural)).toBe(false);
        // …and an empty board has nothing to tidy.
        expect(isSpreadBoard(null, natural)).toBe(false);
        expect(isSpreadBoard(boundsOfCards([]), natural)).toBe(false);
    });
});

describe('t_59585f52 — the tidy is the SAME Arrange, not a second engine', () => {
    it('`parkLoose` defaults to the reviewed "right" behaviour (pure callers are unchanged)', () => {
        const cards = wired(spreadBoard());
        const withDefault = planArrangedCards(cards, { orientation: 'timeline' });
        const parkedRight = planArrangedCards(cards, { orientation: 'timeline', parkLoose: 'right' });
        expect([...withDefault.pos.entries()].sort()).toEqual([...parkedRight.pos.entries()].sort());
    });

    it('no `gridWidth` means TIMELINE is still ONE line — the reviewed behaviour', () => {
        const cards = wired(spreadBoard());
        const { pos } = planRowLayout(
            cards.map(c => ({
                id: c.id,
                kind: c.type === 'segmentNode' ? 'segment' as const : c.type === 'cardNode' ? 'picture' as const : 'other' as const,
                start: c.start ?? Number.MAX_SAFE_INTEGER,
                ...(c.type === 'segmentNode' ? { feedsFromPicture: `shot-${c.id.split('-')[1]}` } : {}),
                ...(c.order !== undefined ? { order: c.order } : {}),
                w: c.w, h: c.h,
            })),
            { cardW: CARD_WIDTH, cardH: CARD_H, gapX: ARRANGE_GAP.x, gapY: ARRANGE_GAP.y, orientation: 'timeline' },
        );
        // One line ⇒ every block shares one y band (the blocks' feeder rows all sit at the top).
        const segYs = [0, 1, 2, 3, 4, 5, 6, 7].map(i => pos.get(`segment-${i}`)!.y);
        expect(new Set(segYs).size).toBe(1);
    });

    it('the plan never drops a card in ANY mode with the below-park on', () => {
        const cards = wired(spreadBoard());
        for (const orientation of ['timeline', 'grid', 'stack', 'fan'] as const) {
            const r = planArrangedCards(cards, { orientation, gridWidth: 1920, parkLoose: 'below' });
            expect([...r.pos.keys()].sort(), `${orientation} dropped a card`).toEqual(cards.map(c => c.id).sort());
        }
    });
});

describe('t_59585f52 — the REAL live v1.98 board tidies into a bounded page', () => {
    const LIVE = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/muybridge-arrange-v198-live.json'), 'utf8')) as {
        cards: { id: string; t: string; w: number; h: number }[];
        savedPos: Record<string, { x: number; y: number }>;
    };

    /** The live board as the canvas hands it to the plan: real saved positions, real sizes. */
    function board() {
        return LIVE.cards.map((c, i) => ({
            id: c.id, type: c.t, w: c.w, h: c.h,
            start: c.t === 'segmentNode' ? i * 4000 : undefined,
            order: c.t !== 'segmentNode' ? i : undefined,
            feeds: undefined as string | undefined,
        }));
    }

    it('BEFORE: the saved positions really are a spread (the owner\'s two clusters)', () => {
        const withPos = board().map(c => ({
            id: c.id, x: LIVE.savedPos[c.id]?.x ?? 0, y: LIVE.savedPos[c.id]?.y ?? 0, w: c.w, h: c.h,
        }));
        const b = boundsOfCards(withPos)!;
        // The dump's saved row reaches past 8 000 px — the spread the owner saw.
        expect(b.maxX - b.minX).toBeGreaterThan(TIDY_MIN_WIDTH_PX);
        expect(isSpreadBoard(b, wrapBudgetFor(1920))).toBe(true);
    });

    it('AFTER: every one of the 55 cards fits a bounded page and a Fit View can frame it', () => {
        const cards = board();
        const r = planArrangedCards(cards, { orientation: 'timeline', gridWidth: 1920, parkLoose: 'below' });
        const placed = [...r.pos.entries()].map(([id, p]) => {
            const c = cards.find(x => x.id === id)!;
            return { id, x: p.x, y: p.y, w: c.w, h: c.h };
        });
        expect(placed).toHaveLength(55);                     // never dropped
        const b = boundsOfCards(placed)!;
        expect(b.maxX - b.minX).toBeLessThanOrEqual(wrapBudgetFor(1920) + CARD_WIDTH);
        const zoom = fitZoomFor(b, 1900, 1000)!;
        expect(1900 / zoom).toBeGreaterThanOrEqual(b.maxX - b.minX);
        expect(1000 / zoom).toBeGreaterThanOrEqual(b.maxY - b.minY);
        expect(zoom).toBeGreaterThan(0.02);                  // readable, not confetti
        const hits: string[] = [];
        for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
            if (overlaps(placed[i], placed[j])) hits.push(`${placed[i].id}×${placed[j].id}`);
        }
        expect(hits).toEqual([]);
    });
});

describe('t_11106a22 — the tidy wraps to the PANE\'s SHAPE, so Fit View stays readable', () => {
    it('columnsForAspect picks the pane\'s shape, and 0 when there is no viewport', () => {
        // No pane ⇒ no clamp (the reviewed one-line behaviour is preserved for pure callers).
        expect(columnsForAspect(71, 0, 600, 410)).toBe(0);
        expect(columnsForAspect(0, PANE_ASPECT, 600, 410)).toBe(0);
        // The owner's pane: ~16 columns per line for 71 cards.
        const cols = columnsForAspect(71, PANE_ASPECT, CARD_WIDTH + ARRANGE_GAP.x, CARD_H + ARRANGE_GAP.y);
        expect(cols).toBeGreaterThanOrEqual(12);
        expect(cols).toBeLessThanOrEqual(20);
        // Never below 1, whatever the shape.
        expect(columnsForAspect(1, 0.1, 600, 410)).toBe(1);
    });

    it('the 71-card fixture tidies into a board shaped like the pane (aspect within 0.5×–2×)', () => {
        const cards = wired(spreadBoard());
        const { bounds } = planBounds(cards);
        const width = bounds.maxX - bounds.minX;
        const height = bounds.maxY - bounds.minY;
        const boardAspect = width / height;
        expect(boardAspect).toBeGreaterThanOrEqual(0.5 * PANE_ASPECT);
        expect(boardAspect).toBeLessThanOrEqual(2 * PANE_ASPECT);
        // …and it is NOT the old 28-row slab: the board is short enough to fit the pane.
        expect(height).toBeLessThan(width);                      // wider than tall, like the pane
        expect(height).toBeLessThan(6 * (CARD_H + ARRANGE_GAP.y) * 2);
    });

    it('Fit View on the fixture lands at a READABLE zoom (≥ 0.15 in the owner\'s 1880×420 pane)', () => {
        const cards = wired(spreadBoard());
        const { bounds } = planBounds(cards);
        const zoom = fitZoomFor(bounds, PANE_W, PANE_H)!;
        expect(zoom).toBeGreaterThanOrEqual(0.15);
    });

    it('shot order is still left → right, top → bottom after the shape wrap', () => {
        const cards = wired(spreadBoard());
        const { placed } = planBounds(cards);
        const byId = new Map(placed.map(p => [p.id, p]));
        for (let i = 0; i + 1 < 8; i++) {
            const a = byId.get(`segment-${i}`)!;
            const b = byId.get(`segment-${i + 1}`)!;
            // Reading order: earlier shots never come AFTER later ones (same row ⇒ to their left).
            const aBefore = a.y < b.y - 1 || (Math.abs(a.y - b.y) <= 1 && a.x <= b.x);
            expect(aBefore, `segment-${i} must not come after segment-${i + 1}`).toBe(true);
        }
    });

    it('a board laid out by the OLD tidy (sliver column) is a spread and gets re-tidied once', () => {
        // The live board: 2 640 px wide × 15 930 px tall in a ~3.5:1 pane — taller than it is wide.
        const old = { minX: 0, minY: 0, maxX: 2640, maxY: 15930 };
        expect(TIDY_MIN_TALL_FACTOR).toBe(0.5);
        expect(isSpreadBoard(old, wrapBudgetFor(PANE_W), undefined, undefined, PANE_ASPECT)).toBe(true);
        // …but the SAME board in a pane that is NOT wide (a vertical project) is left alone:
        // the shape rule only fires in a wide pane, where tall-and-thin really means confetti.
        expect(isSpreadBoard(old, wrapBudgetFor(PANE_W), undefined, undefined, 0.5)).toBe(false);
        // …and its own re-tidy is in the pane's shape, not a sliver column again.
        const cards = wired(spreadBoard());
        const { bounds } = planBounds(cards);
        expect((bounds.maxX - bounds.minX) / (bounds.maxY - bounds.minY)).toBeGreaterThan(1);
    });

    it('a hand-arranged board in bounds is NEVER re-tidied (the owner rule survives)', () => {
        // 4 cards in a 2×2 block: wider than tall, inside the 8 000 px width bound.
        const hand = { minX: 0, minY: 0, maxX: 1400, maxY: 900 };
        expect(isSpreadBoard(hand, wrapBudgetFor(PANE_W))).toBe(false);
        // A modest 2-column board (600 wide × 1800 tall) in a WIDE pane: tall-ish but nowhere
        // near a sliver column, and small — left alone.
        expect(isSpreadBoard({ minX: 0, minY: 0, maxX: 600, maxY: 1800 }, wrapBudgetFor(PANE_W))).toBe(false);
    });

    it('the canvas passes the pane shape to the arranger (call site)', () => {
        // 2026-11-13 the storyboard wall: `planWall` turns the pane's aspect into columns per line itself.
        expect(CODE).toMatch(/paneAspect:\s*paneAspectOf\(viewportW, viewportH\)/);
    });
});

/* ═══════════════════════════════════════════════════════════════════════════════════════
   THE CALL SITES — a pure helper with ZERO callers is not a feature (t_ef5e877f).
   These read the REAL canvas source (the same door the ⧉ Arrange button runs) and fail if the
   tidy loses its wiring. Comments are stripped first, so prose that QUOTES a forbidden shape is
   never mistaken for the shape itself.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
const ROOT = resolve(__dirname, '..');
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const GRAPH = readFileSync(resolve(ROOT, 'components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');
const CODE = stripComments(GRAPH);

describe('t_59585f52 — the canvas wires the tidy (call sites)', () => {
    it('handleAutoLayout asks the plan for the below-park (loose cards under the shots)', () => {
        const AUTO = CODE.slice(CODE.indexOf('const handleAutoLayout'), CODE.indexOf('const arrangeCanvas = useCallback'));
        expect(AUTO).not.toBe('');
        // 2026-11-13 the storyboard wall: unwired cards are PARKED under the last line by `planWall`.
        expect(AUTO).toMatch(/planWall\(/);
        // the wrap budget is handed to EVERY orientation — not only grid any more
        expect(AUTO).toMatch(/const gridWidth = viewportW > 0/);
        // …and it is floored by the layout engine's own budget rule, never a literal here
        expect(AUTO).not.toMatch(/PARK_LINE_WIDTH\s*=/);
    });

    it('a spread board is tidied ONCE on load, through the SAME arrange door', () => {
        // the trigger: the pure rule + the ONE bounds reader
        expect(CODE).toMatch(/isSpreadBoard\(/);
        expect(CODE).toMatch(/wrapBudgetFor\(/);
        // it runs the arranger the button runs — never its own setNodes pass
        const tidy = CODE.slice(CODE.indexOf('tidyRanRef'));
        expect(tidy).toMatch(/handleAutoLayout\(\s*readArrangeInputsAbove\(\)\s*\)/);
        // ONE undo step for the whole tidy
        expect(tidy.slice(0, tidy.indexOf('}, [restoreDone')).match(/takeSnapshot\(\)/g)).toHaveLength(1);
        // guarded so it can never run twice in a mount
        expect(tidy).toMatch(/tidyRanRef\.current/);
        // it waits for the restore, so it measures the REAL restored board
        expect(tidy).toMatch(/if \(!restoreDone \|\| tidyRanRef\.current\) return;/);
    });

    it('positions are still saved through the PROJECT STORE — never a localStorage write here', () => {
        // The canvas reads the legacy key once (migration) but a WRITE must never reappear.
        expect(CODE).not.toMatch(/localStorage\.setItem\(\s*`?\$\{?LAYOUT_STORAGE_PREFIX/);
    });
});
