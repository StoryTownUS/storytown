/* ═══════════════════════════════════════════════════════════════
   Canvas "Arrange" — the layout engine.

   ★ CURRENT RULES (owner agreed 2026-11-13): ARRANGE = THE STORYBOARD WALL — `planWall` (at the
   end of this file) is what the ⧉ button and the AD's `arrangeCanvas` tool run:
     1. TOP SHELF — every Story Bible card, one row, Story Bible order, wrapped.
     2. ONE COLUMN PER SHOT (picture and sound shots) in cut order: the shot's INPUTS (everything
        wired into it) on the inputs side (▲ above by default), the SHOT, then its FINISHING cards
        (everything that takes its video, in cable order) on the other side. A card wired into
        several shots goes with the first shot in cut order.
     3. PARKING — every card wired to no shot, in one wrapped block under the last column line.
     4. Every node type gets a place; only group frames (`ARRANGE_STAYS`) and their cards stay.
     5. Nothing overlaps, ONE `ARRANGE_GAP`, lines wrap to the pane's shape. Only positions move.
     6. A shot's inputs block AND its finishing tail wrap the same way: ≤ `WALL_MAX_DEEP` (3) deep,
        then the next sub-column beside it, cable order kept.
   ONE layout, NO presets (owner 2026-11-13: Timeline / Grid / Stack / Fan are gone — "it's one kind of
   organization, just different directions"). ▲/▼ swaps the inputs and finishing sides; nothing else.

   HISTORY below: `planRowLayout` / `planArrangedCards` (and their Timeline/Grid/Stack/Fan
   `ArrangeOrientation`) were the engine before the wall. Nothing in the app calls them (2026-11-13);
   they are kept, with their tests, until the owner says. Do NOT wire them back to a menu.
   (2026-10-21, retuned t_77f9784f 2026-10-25):

   Owner (2026-10-25, t_77f9784f — SUPERSEDES the old "three layouts" note): the presets
   are TIMELINE, GRID, STACK, FAN. There is NO "Storyboard" preset — the storyboard IS the
   timeline. "Row" is retired AS A LABEL: the plain one-line layout is now called TIMELINE
   (it lines the canvas up with the cut). `row` still parses (alias → `timeline`) so saved
   choices and old AD commands keep working. GRID (Row's blocks wrapped into a page of
   lines) is BACK — it was retired once as a mess, but the owner wants media spread in
   rows+columns with generous air.

   FOUR layouts now:

   TIMELINE (default) — a row of columns, in exact timeline order left → right:
       [ picture ]   [ picture ]   ← the stills feeding the shots
       [ video ]     [ video ]     ← the shots, side by side, timeline order
       Never a third row stacking under the first card.

   GRID — the SAME blocks, but wrapped into a PAGE: line 1 left → right, then line 2 down,
   with `gridWidth` (the visible canvas width) deciding where it wraps. Generous space
   above/below and between; nothing overlaps; each shot's inputs sit next to it.

   STACK — a shot's input pictures piled neatly ABOVE it (each shifted down by STACK_STEP so
   only the card's title strip shows), with a COUNT ('3 images' — see `pileCountOf`). The
   newest/last card is fully visible. Draw order is timeline order; see `z` in the result.

   FAN — a shot's inputs spread in an arc above it (each level swung out AND down by
   FAN_STEP_DEG / FAN_LEVEL_RISE), none covered.

   DIRECTION (owner 2026-10-25): `inputsAbove` (default true) puts a shot's inputs ABOVE it
   (inputs flow DOWN into the shot); false puts them BELOW. TIMELINE, GRID, STACK and FAN all
   follow it. Arrange ONLY moves positions — it never changes cables, the timeline or takes.

   Owner (2026-10-24, t_8488631a): a shot's extra PICTURE cards (kind 'import') wired into it
   travel with it — as its `stills`, placed on the same feeder row/arc (never a stray column).

   Cards that take no part in a block (drafts, orphans, 'other') trail at the end and are
   never dropped. Identity is by node id. Nothing ever overlaps.

   Pure — no React, no store — so it is tested on its own
   (src/__tests__/muybridge-row-layout.test.ts).
   ═══════════════════════════════════════════════════════════════ */

/** Arrange's FOUR live orientations. `timeline` is the default; `row` is the retired alias. */
export type ArrangeOrientation = 'timeline' | 'grid' | 'stack' | 'fan';

/** How far each card in a STACK pile is shifted down (≈ the card's title strip, at zoom 1). */
export const STACK_STEP = 36;

/** ⚠️ THE CARD IS 480 WIDE — NOT `NODE_WIDTH` (280). Every position maths in Arrange must use
 *  the REAL measured size of a card, or this family number. The live v1.98 bug: a shot with no
 *  saved position was SEEDED at `i * (NODE_WIDTH + NODE_GAP_X)` = 420 px, so a 480 px card
 *  OVERLAPPED its neighbour by 60 px in every mode (Axon, live project, 2026-10-26). */
export const CARD_WIDTH = 480;

/**
 * THE ONE GAP SET for Arrange (owner 2026-10-26; t_8f911c2c). Every mode, and the canvas's
 * `handleAutoLayout`, the node seeding AND the AD's arrange door all read ONE pair of numbers —
 * never their own copy (they used to be `BASE_GAP_X`/`BASE_GAP_Y` in the canvas, `COL_W`/`GAP_Y`
 * at the picture drop, and `NODE_GAP_X` in the seeder, all drifting).
 *
 * The SAME pair satisfies every mode's floor, because the mode differences come from the
 * footprint maths, not from a per-mode constant:
 *   • Timeline — a row of blocks, neighbours keep `x` (120) ≥ the owner's 80.
 *   • Grid     — a wrapped page of the same blocks; `x` (120) ≥ 120, and a wrapped line clears
 *                the tallest block above it by `y` (140) ≥ 120.
 *   • Stack    — piles stay compact (`STACK_STEP`, 36); two DIFFERENT piles/columns stand
 *                `x` (120) apart ≥ the owner's 60.
 *   • Fan      — the arc's own pitch is grown per block until every pair clears `FAN_MIN_GAP`
 *                (40), and blocks stand `x` apart.
 */
export const ARRANGE_GAP = { x: 120, y: 140 } as const;

/**
 * Where a shot card with NO saved position is seeded — the open-canvas default, so a fresh row
 * of shot cards never touches (t_8f911c2c). `i` is the shot's index in the storyboard; `cardW`
 * is the REAL card width (the 480 family — see `CARD_WIDTH`); `gapX` is `ARRANGE_GAP.x`.
 */
export function seedShotX(i: number, cardW: number = CARD_WIDTH, gapX: number = ARRANGE_GAP.x): number {
    return i * (cardW + gapX);
}

/** The height a card is assumed to have before React Flow has measured it (16:9 at 480 —
 *  the real card family's box). Used ONLY by the loose-card nudge's overlap test, so it must
 *  stay the card family's own number, never a node width. */
export const CARD_H_FALLBACK = 270;

/** Two cards belong to the SAME row when their y are within this many px (±4, owner t_98960e5f). */
export const ROW_TOL = 4;

/**
 * ═══ PARKED CARDS WRAP — THEY NEVER FORM ONE ENDLESS TAIL (t_f8ddfbc4) ═══
 *
 * Owner (2026-10-29): "The canvas spreads out all the way. Fit View doesn't show all the
 * cards; a section on one side, another on the other."
 *
 * The live v1.98 dump proved why: TIMELINE arrange placed the arranged blocks left → right and
 * then PARKED every card the blocks did not claim (the loose storyboard pictures, the 'other'
 * leftovers) at `x = arrangedRightEdge + gap`, one after another — a single line that grew
 * without bound. With 16 loose pictures after ~10 k px of arranged band the plan reached
 * **32 520 px wide**. React Flow's `fitView` clamps at `minZoom` (0.1), so at that span the
 * whole board could never be shown at once: the segments sat at x 0–10 k and the shot cards at
 * x 10 k–32 k — literally "a section on one side, another on the other".
 *
 * So a PARKED card is placed into a bounded, WRAPPED block: lines of at most
 * `PARK_LINE_WIDTH` canvas px, each line dropping `cardH + gapY` below the previous one. The
 * parked block still sits BELOW the arranged band (never back in the storyboard row), and no
 * card is ever dropped — but its footprint is a box, not a tail, so `fitView` can always reach
 * every corner. Callers that have a real visible width (GRID) pass it as `width`.
 */
export const PARK_LINE_WIDTH = 4 * CARD_WIDTH + 3 * ARRANGE_GAP.x;   // 4 cards + 3 gaps = 2280 px

/**
 * The wrap width a layout actually uses: the caller's visible width when it is WIDER than the
 * floor, else the floor. A viewport zoomed IN reports a small `gridWidth` (width ÷ zoom), and a
 * narrow budget wraps the board into a sliver column — measured on the live v1.98 dump, a
 * 1920 px budget turned GRID/STACK/FAN into a **13 000 px tall** strip (aspect 0.09), which
 * `fitView` then draws as unreadable confetti. The floor keeps the page inside a sane box while
 * still honouring a big screen (t_f8ddfbc4).
 */
export function wrapBudgetFor(visibleWidth: number | undefined): number {
    return visibleWidth && visibleWidth > PARK_LINE_WIDTH ? visibleWidth : PARK_LINE_WIDTH;
}

/**
 * ═══ THE COLUMN COUNT THAT MAKES A TIDY BOARD MATCH THE PANE'S SHAPE (t_11106a22) ═══
 *
 * Owner (2026-10-29, Axon live — Klotho First, 71 cards): the tidy fixed the 30 000 px WIDTH but
 * the board came out 15 930 px TALL — every band wrapped at 3 cards, 28 rows. The canvas pane is
 * WIDE and SHORT (~1025×333 measured; the owner's ~1880×420, aspect ≈ 3–4.5 : 1), so a 15 930 px
 * tall board makes `fitView` zoom to 0.02 — unreadable confetti.
 *
 * The wrap budget alone cannot fix this: a fixed `PARK_LINE_WIDTH` (4 cards) ignores the pane's
 * SHAPE. So the column count is derived from the pane's OWN aspect instead — choose `cols` so the
 * whole board's width:height ≈ the pane's width:height:
 *
 *     cols ≈ ceil( sqrt( n · paneAspect · cellH / cellW ) )
 *
 * For 71 cards in a 4.5 : 1 pane with 480×270 cells that is ~16 per row → ~5 rows: a board whose
 * aspect is close to the pane's, so a Fit View lands at a readable zoom (≥ 0.15 in 1880×420).
 *
 * Pure. `paneAspect` ≤ 0 (or not finite) means the caller has no viewport — return 0 so the
 * caller keeps its existing behaviour (one line / no column clamp). `cols` is never less than 1.
 */
export function columnsForAspect(
    count: number,
    paneAspect: number,
    cellW: number,
    cellH: number,
): number {
    if (!Number.isFinite(paneAspect) || paneAspect <= 0) return 0;
    if (!(count > 0) || !(cellW > 0) || !(cellH > 0)) return 0;
    const cols = Math.ceil(Math.sqrt((count * paneAspect * cellH) / cellW));
    return Math.max(1, cols);
}

/**
 * The aspect ratio a pane of `w`×`h` CSS px presents. 0 when there is no measurable pane (the
 * caller then falls back to the width-only wrap) — never NaN, never negative.
 */
export function paneAspectOf(w: number | undefined, h: number | undefined): number {
    if (!w || !h || w <= 0 || h <= 0) return 0;
    return w / h;
}

/**
 * ═══ WHEN IS A BOARD "SPREAD" AND NEEDS ONE TIDY PASS (t_59585f52) ═══
 *
 * Owner (2026-10-29): "a good layout, organized and clean. Make it happen." Axon, live (Klotho
 * First, 71 cards): Fit View frames all 71 but the board is still two far clusters (segments
 * left, a long loose row far right), so everything is tiny. Positions saved BEFORE the layout
 * fixes are simply never re-laid out.
 *
 * So the canvas fixes a spread board ONCE, on load: it runs the SAME Arrange the ⧉ button runs
 * and saves the positions as one undo step. The judgement of "spread" lives HERE (pure) so it is
 * testable without a browser:
 *
 *   • WIDER than `TIDY_MIN_WIDTH_PX` (8 000 flow px) — an 8 k px board at minZoom already reads
 *     as confetti; or
 *   • WIDER than `TIDY_SPREAD_FACTOR` × the layout's OWN natural width (the width a fresh
 *     arrange of the same cards produces) — a board three times looser than its own tidy shape
 *     is a spread, however small in absolute terms.
 *
 * A board the user arranged BY HAND inside those bounds is NEVER re-arranged (owner rule): the
 * predicate answers only "is this shape a spread", never "has the user touched it".
 */
export const TIDY_MIN_WIDTH_PX = 8000;
/** A board more than this many times wider than its own tidy width is a spread. */
export const TIDY_SPREAD_FACTOR = 3;

/** Is a board's current box a SPREAD — i.e. does it deserve ONE automatic tidy pass? Pure. */
export function isSpreadBoard(
    bounds: Bounds | null,
    naturalWidth: number,
    minPx: number = TIDY_MIN_WIDTH_PX,
    factor: number = TIDY_SPREAD_FACTOR,
    paneAspect: number = 0,
): boolean {
    if (!bounds) return false;
    const w = bounds.maxX - bounds.minX;
    const h = bounds.maxY - bounds.minY;
    if (!Number.isFinite(w) || w <= 0) return false;
    const widerThanNatural = w > Math.max(minPx, factor * Math.max(0, naturalWidth));
    // ═══ THE SHAPE TEST (t_11106a22) ═══
    // Owner (2026-10-29, after the first tidy): a board laid out by the OLD tidy wraps at ~3–4
    // cards and is therefore far TALLER than the pane it is shown in — the live board was 2 640 px
    // wide × 15 930 px tall (aspect 0.17) in a ~3.5 : 1 pane, so Fit View drew it at scale 0.02.
    // Width alone can't see that (2 640 px is a perfectly tidy width); SHAPE can. So when the pane
    // is WIDER than tall (`paneAspect > 1`) and the board is more than `TIDY_MIN_TALL_FACTOR` as
    // tall as its own width, the board is a spread and gets ONE re-tidy — exactly what the owner
    // asked for on 2026-10-29 ("re-tidy boards laid out by the previous tidy"). A hand-arranged
    // board in a pane that is NOT wide (a real vertical project) is still NEVER touched.
    const paneIsWide = Number.isFinite(paneAspect) && paneAspect > 1;
    if (paneIsWide && h > w * TIDY_MIN_TALL_FACTOR) return true;
    return widerThanNatural;
}

/** A board more than this many times TALLER than it is wide is a spread when the pane is wider
 *  than it is tall — the shape test for the old tidy's sliver-column boards (t_11106a22). */
export const TIDY_MIN_TALL_FACTOR = 0.5;


/**
 * Wrap an ordered list of card ids into bounded lines, left → right, given a `width` budget and
 * each card's real width. Pure — the caller places the cards it returns. A single card wider
 * than `width` still gets its own line (never dropped, never a zero-width line).
 */
export function wrapParkedIds(
    ids: ReadonlyArray<string>,
    widthOf: (id: string) => number,
    width: number,
    gapX: number = ARRANGE_GAP.x,
): string[][] {
    const lines: string[][] = [];
    let line: string[] = [];
    let used = 0;
    for (const id of ids) {
        const w = widthOf(id);
        const next = used === 0 ? w : used + gapX + w;
        if (line.length && next > width) {
            lines.push(line);
            line = [id];
            used = w;
        } else {
            line.push(id);
            used = next;
        }
    }
    if (line.length) lines.push(line);
    return lines;
}

/** ⚠️ The canvas's OUTERMOST zoom (t_f8ddfbc4). A big board needs to zoom further out than the
 *  old 0.1 floor: at 0.1 a ~1900 px viewport spans only 19 000 flow px, so a spread project
 *  could never be framed whole ("Fit View doesn't show all the cards", owner 2026-10-29). The
 *  canvas passes this to React Flow's `minZoom` and to its own fit. Pure + exported so the
 *  "Fit View always includes every card" promise is checkable without a browser. */
export const MIN_CANVAS_ZOOM = 0.02;
/** React Flow `fitView`'s own default padding fraction (kept in ONE place here). */
export const FIT_PADDING = 0.15;

/**
 * The zoom a fit-to-all would use for a board of `bounds`, in a `vw`×`vh` viewport — the SAME
 * arithmetic the canvas's `fitAllCards` runs. Clamped to [MIN_CANVAS_ZOOM, maxZoom], never past
 * 1 (a small board must not balloon). Returns null when there is nothing to fit. Pure.
 */
export function fitZoomFor(
    bounds: Bounds | null,
    vw: number,
    vh: number,
    maxZoom: number = 2.5,
): number | null {
    if (!bounds) return null;
    const bw = Math.max(1, bounds.maxX - bounds.minX);
    const bh = Math.max(1, bounds.maxY - bounds.minY);
    const usableW = Math.max(1, vw) * (1 - 2 * FIT_PADDING);
    const usableH = Math.max(1, vh) * (1 - 2 * FIT_PADDING);
    return Math.max(MIN_CANVAS_ZOOM, Math.min(maxZoom, Math.min(usableW / bw, usableH / bh), 1));
}

/** A card's box on the canvas, in flow px — what a fit-to-all must cover. */
export interface Bounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

/**
 * ═══ THE ONE BOUNDS READER — FIT VIEW MUST ALWAYS INCLUDE EVERY CARD (t_f8ddfbc4) ═══
 *
 * React Flow's own `fitView()` measures the nodes IT renders. With `onlyRenderVisibleElements`
 * on, plus nodes that a layout deliberately never moved (a loose picture kept where the user put
 * it, owner rule #4), the visible set can be a subset of the board — so the fit lands on part of
 * the canvas and the rest stays off-screen ("Fit View doesn't show all the cards").
 *
 * This computes the TRUE box of a list of cards — each card's own position plus its MEASURED
 * size (a 3:4 still and a 16:9 video are not the same box; `cardW`/`cardH` are only the fallback
 * for a card React Flow has not measured yet). Pure, so `fitView`'s promise is provable without
 * a browser. Returns null for an empty list (nothing to fit).
 */
export function boundsOfCards(
    cards: ReadonlyArray<{ id: string; x: number; y: number; w?: number; h?: number }>,
    cardW: number = CARD_WIDTH,
    cardH: number = CARD_H_FALLBACK,
): Bounds | null {
    if (!cards.length) return null;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const c of cards) {
        const w = c.w !== undefined && c.w > 0 ? c.w : cardW;
        const h = c.h !== undefined && c.h > 0 ? c.h : cardH;
        minX = Math.min(minX, c.x);
        minY = Math.min(minY, c.y);
        maxX = Math.max(maxX, c.x + w);
        maxY = Math.max(maxY, c.y + h);
    }
    return { minX, minY, maxX, maxY };
}

/** A canvas viewport as React Flow reports it: the flow-px point at the pane's top-left corner
 *  (`x`, `y`) and the scale factor at which flow px are drawn (`zoom`). */
export interface Viewport {
    x: number;
    y: number;
    zoom: number;
}

/** What opening the canvas should do with the viewport it found. */
export type OpenView =
    /** Keep the viewport as it is — the user's own zoom, showing cards. Never fight it. */
    | 'keep'
    /** Run the SAME fit the Fit View button runs (one door) — nothing saved, or nothing to see. */
    | 'fit';

/** How much of a card must be inside the pane for that card to count as ON SCREEN. Owner want is
 *  "the board is visible"; a card peeking 10 px past the edge is still a card the user can see. */
export const OPEN_SHOW_FRACTION = 0.05;

/**
 * Is `card` visible in a pane of `vw`×`vh` CSS px at `vp`? A card is visible when at least
 * `OPEN_SHOW_FRACTION` of each of its axes lies inside the pane. Pure.
 *
 * Flow→screen: `screen = (flow - vp.x) * vp.zoom` — the same transform React Flow applies to
 * `.react-flow__viewport`.
 */
export function cardShownInPane(
    card: { x: number; y: number; w?: number; h?: number },
    vp: Viewport,
    vw: number,
    vh: number,
    cardW: number = CARD_WIDTH,
    cardH: number = CARD_H_FALLBACK,
): boolean {
    if (!Number.isFinite(vp.zoom) || vp.zoom <= 0) return false;
    if (!(vw > 0) || !(vh > 0)) return false;
    const w = (card.w !== undefined && card.w > 0 ? card.w : cardW) * vp.zoom;
    const h = (card.h !== undefined && card.h > 0 ? card.h : cardH) * vp.zoom;
    if (!(w > 0) || !(h > 0)) return false;
    const left = (card.x - vp.x) * vp.zoom;
    const top = (card.y - vp.y) * vp.zoom;
    // Overlap of the card's box with the pane box, per axis, as a fraction of the card.
    const overlapX = Math.min(left + w, vw) - Math.max(left, 0);
    const overlapY = Math.min(top + h, vh) - Math.max(top, 0);
    return overlapX >= w * OPEN_SHOW_FRACTION && overlapY >= h * OPEN_SHOW_FRACTION;
}

/**
 * ═══ WHAT OPENING THE CANVAS DOES: KEEP THE SAVED VIEW, OR FIT THE BOARD (t_a86c69b4) ═══
 *
 * Owner (2026-10-29, Axon live — Klotho First, 71 cards): "On opening Muybridge the viewport is
 * translate(0,0) scale(1) and 0 of 71 cards are on screen — the canvas looks empty until the user
 * presses Fit View."
 *
 * The board's positions are real (they come back from the project store); the VIEWPORT is what
 * was never restored, so the pane opens on flow (0,0) scale 1 — the empty corner above-left of
 * the arrangement. Walking the camera back to the board is a fit; the owner's own zoom is not.
 * This says which:
 *
 *   • NO SAVED VIEWPORT            → 'fit' — nobody has ever framed this board.
 *   • SAVED, but shows no card     → 'fit' — the saved view is a stale/foreign corner of the
 *                                    board (what the live project reports), so it reads as empty.
 *   • SAVED, and shows ≥1 card     → 'keep' — the user's own camera. Never fight it, and never
 *                                    re-fit on every open (their pan/zoom is theirs).
 *
 * A viewport saved on a board that later got re-arranged by the one-time tidy points at empty
 * space by definition, so it falls into the middle case and fits. Pure — the caller supplies the
 * already-measured card boxes, so no browser is needed to prove the door.
 */
export function openViewDecision(
    viewport: Viewport | null | undefined,
    cards: ReadonlyArray<{ x: number; y: number; w?: number; h?: number }>,
    paneW: number | undefined,
    paneH: number | undefined,
    cardW: number = CARD_WIDTH,
    cardH: number = CARD_H_FALLBACK,
): OpenView {
    if (cards.length === 0) return 'keep';                      // nothing to frame
    if (!viewport) return 'fit';                                // never framed
    if (!Number.isFinite(viewport.zoom) || viewport.zoom <= 0) return 'fit';   // a broken camera
    if (!paneW || !paneH || paneW <= 0 || paneH <= 0) return 'fit';            // pane not measured yet
    const vw = paneW;
    const vh = paneH;
    for (const c of cards) {
        if (cardShownInPane(c, viewport, vw, vh, cardW, cardH)) return 'keep';
    }
    return 'fit';
}

/** The row a y belongs to — cards within `ROW_TOL` of each other share one key. */
export function rowKey(y: number): number {
    return Math.round(y / (ROW_TOL + 1));
}

/** A card as the loose-card nudge sees it: its id and its box on the canvas. */
export interface RectCard {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
}

/** Do two boxes overlap? Rectangles must INTERSECT (strictly) — an edge-to-edge touch is clear. */
function rectsOverlap(a: RectCard, b: RectCard): boolean {
    return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-6
        && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1e-6;
}

/**
 * ═══ A LOOSE CARD STAYS PUT — BUT IS NUDGED OFF ANY CARD IT OVERLAPS (t_98960e5f) ═══
 *
 * TWO owner rules, together and in this order:
 *   1. a loose picture is LEFT WHERE IT IS (owner rule #4, t_36753f91) — never re-homed,
 *      never dragged into a fan, never lined up with the arranged blocks;
 *   2. no two cards may overlap — so a loose card that DOES overlap another is slid RIGHT
 *      along its own row (same y) by the SMALLEST amount that leaves `gapX` between them.
 *
 * The live bug this closes (Axon, after t_8f911c2c merged): shot-8 … shot-14 feed nothing, so
 * they are loose pictures and `handleAutoLayout` skipped them — they kept their OLD saved
 * positions (`x = 3780 + i*420` at y 60, a 420 step for a 480-wide card ⇒ 60 px of overlap) in
 * EVERY mode. Seeding cannot help a card that already has a saved position.
 *
 * HOW: every card is an obstacle, but ONLY `loose` cards may move. Candidates are processed
 * LEFT → RIGHT per ROW (y within `ROW_TOL`), and each one is pushed to the right of every
 * obstacle it still overlaps — so a chain (8, 9, 10 … 14) cascades into one evenly spaced row
 * and the left-most card of a row (which overlaps nothing) never moves at all.
 *
 * `fixed` (the arranged cards) are never moved and their POSITIONS beat a loose card's: a loose
 * card landing on the arranged band slides off it. `fixed` does NOT constrain other `fixed` —
 * arranged cards already clear each other, and a Stack pile is SUPPOSED to overlap.
 *
 * Returns a map of ONLY the cards that moved, id → its new position. Pure — no React, no store
 * — so the rule is provable on its own (`src/__tests__/muybridge-loose-nudge.test.ts`).
 */
export function nudgeApartLoose(
    loose: ReadonlyArray<RectCard>,
    fixed: ReadonlyArray<RectCard>,
    gapX: number = ARRANGE_GAP.x,
): Map<string, { x: number; y: number }> {
    const obstacles: RectCard[] = [...fixed];
    const moved = new Map<string, { x: number; y: number }>();
    if (!loose.length) return moved;

    // Row-major, then left → right: the left-most card of a row is the anchor the rest clear.
    const ordered = loose.slice().sort((a, b) =>
        a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));

    for (const c of ordered) {
        const cur: RectCard = { ...c };
        let slides = 0;
        // Slide right of one overlapped obstacle at a time. Bounded: an obstacle is consumed by
        // being cleared, and a row holds finitely many cards.
        for (;;) {
            let furthest = -Infinity;
            for (const o of obstacles) {
                if (!rectsOverlap(cur, o)) continue;
                furthest = Math.max(furthest, o.x + o.w + gapX);
            }
            if (furthest === -Infinity) break;
            cur.x = furthest;
            if (++slides > obstacles.length + 2) break;   // defensive: never an infinite loop
        }
        if (cur.x !== c.x || cur.y !== c.y) moved.set(c.id, { x: cur.x, y: cur.y });
        obstacles.push(cur);                              // it is an obstacle for the cards after it
    }
    return moved;
}

/**
 * ARRANGE vs GROUP FRAMES: a group frame is occupied space. Returns how far DOWN (px, ≥0) the
 * arranged cards must move, all together, so none lands on a frame (frames stay where they are).
 * ponytail: the whole band moves as one block (keeps its rows); per-card routing round frames if that ever reads too far.
 */
export function dropBelowFrames(cards: ReadonlyArray<RectCard>, frames: ReadonlyArray<RectCard>, gapY: number = ARRANGE_GAP.y): number {
    let dy = 0;
    for (let i = 0; i <= frames.length; i++) {
        let need = 0;
        for (const c of cards) {
            const at = { ...c, y: c.y + dy };
            for (const f of frames) if (rectsOverlap(at, f)) need = Math.max(need, f.y + f.h + gapY - at.y);
        }
        if (need <= 0) break;
        dy += need;
    }
    return dy;
}

/** Degrees between two neighbouring cards of a FAN (the arc's gentle tilt per level). */
export const FAN_STEP_DEG = 12;
/** FAN: the minimum CLEAR space two neighbour cards keep. The arc's horizontal step is
 *  grown from each block's REAL measured card sizes until every pair clears this. */
export const FAN_MIN_GAP = 40;
/** FAN: how far down the canvas one LEVEL of the arc drops a feeder, in px. The middle feeder
 *  (level 0) is the highest; each level out hangs this much lower, mirrored on both sides — a
 *  VISIBLE soft arc, not the near-flat 1.5px a raw `(1−cos step)` gave (owner, live: "still a
 *  flat row"). Capped at half a gapY so the arc never climbs into the row above. */
export const FAN_LEVEL_RISE = 28;

export interface RowCard {
    id: string;
    /** 'segment' = a video/sound card on the timeline, 'picture' = a still that feeds shots,
     *  'other' = anything else that has to be parked somewhere (never dropped). */
    kind: 'segment' | 'picture' | 'other';
    /** timeline start; drafts (not on the timeline) use Infinity so they sort last. */
    start: number;
    /** for a segment card: the picture card feeding it (image-out → first), by node id. */
    feedsFromPicture?: string;
    /** Extra STILL cards (picture / import nodes) hanging in THIS card's own column, in order.
     *  Row puts them one under another straight below their host card; Stack piles them and Fan
     *  swings them on the same arc. They are ids only — the host's slot decides where they go
     *  (owner 2026-10-24: the real project's picture column under a shot never moved before). */
    stills?: string[];
    /** STORYBOARD position (index in the storyboard list). Cards off the timeline all share
     *  start = Infinity, so they tie-break on this — never on the text order of ids, which put
     *  "shot-0, shot-10 … shot-18, shot-2" on screen (owner 2026-10-21). */
    order?: number;
    /** t_870cf5ae: this card's REAL measured size on the canvas. A 3:4 still and a 16:9 video
     *  are not the same box, and FAN placed them all as if they were — so a tall still and a
     *  wide video drew over each other (owner 2026-10-24: "overlaps cards of different sizes
     *  into a mess"). When present these override `cardW`/`cardH` for THIS card. */
    w?: number;
    h?: number;
}

export interface RowLayoutResult {
    pos: Map<string, { x: number; y: number }>;
    /** every card, in layout order: one entry per block, left → right.
     *  Each block lists its cards — picture first, then its videos. */
    columns: string[][];
    maxX: number;
    maxY: number;
    /** The canvas's true TOP edge. With `inputsAbove=false` a block rises ABOVE the band top, so
     *  a zoom-to-fit must use this, never assume the band top is the highest y. */
    minY: number;
    /** STACK piles only: the draw order of the piled cards (higher = on top).
     *  Empty for the other layouts, which have nothing overlapping to order. */
    z: Map<string, number>;
    /** STACK only: how many INPUT pictures each shot's pile holds, by shot id.
     *  The card draws its '3 images' count from here (t_77f9784f). */
    pileCount: Map<string, number>;
}

export interface RowLayoutOpts {
    cardW: number;
    cardH: number;
    gapX: number;
    gapY: number;
    /** 'timeline' (default) = row of columns; 'grid' = wrapped page of lines;
     *  'stack' = a solitaire pile per shot; 'fan' = an arc per shot.
     *  'row' is the retired alias for 'timeline' — mapped, never a layout of its own. */
    orientation?: ArrangeOrientation;
    /** DIRECTION (owner 2026-10-25): true (default) = a shot's inputs sit ABOVE it (they flow
     *  DOWN into the shot); false = the inputs sit BELOW it. Every layout follows this. */
    inputsAbove?: boolean;
    /** GRID only: the visible canvas width a line may span before it wraps to the next line.
     *  Omit (or 0) to lay GRID out as a single line. */
    gridWidth?: number;
    /** STACK only: how far each card in a pile is shifted down. Defaults to STACK_STEP. */
    stackStep?: number;
    /** FAN only: degrees between two neighbouring cards of an arc. Defaults to FAN_STEP_DEG. */
    fanStepDeg?: number;
    /** t_870cf5ae: the minimum CLEAR space two neighbour cards of a block must keep, in px.
     *  Defaults to 40 (the owner's rule). FAN widens its arc until every pair clears it; if a
     *  card is so big that no angle clears it, the arc straightens out (still ≥ this gap, never
     *  overlapping). */
    minGap?: number;
    /** t_36753f91: the storyboard row's OWN band, in canvas px — the y top of the picture cards
     *  that feed nothing and are LEFT WHERE THEY ARE (not laid out here). The arranged band is
     *  placed BELOW it, so a feeder is never in the storyboard row's y band. Omit (or 0) when
     *  the canvas has no storyboard row above the arranged cards. */
    storyboardY?: number;
    /** t_36753f91: the height of that storyboard band. Cleared by the arranged band. */
    storyboardH?: number;
    /** ═══ WRAP TO THE PANE'S SHAPE, NOT A FIXED WIDTH (t_11106a22) ═══
     *
     *  """cols""" — the block row of TIMELINE/GRID wraps after this many BLOCKS per line (the same
     *  rule the loose page uses). 0/omitted = no column clamp (one line, the reviewed behaviour for
     *  a caller with no viewport). The canvas computes it from the pane's aspect
     *  (`columnsForAspect`), so a wide-short board stays wide and SHORT — Fit View readable.
     *
     *  `paneAspect` — the pane's own width:height. When set with `parkLoose:'below'`, the loose page
     *  wraps in TALL bands (each card cell `cellW`×`cellH`, `cols` columns per line) so it shares
     *  the arranged band's shape instead of forming the old 4-card-tall slab.
     */
    cols?: number;
    paneAspect?: number;
    cellW?: number;
    cellH?: number;
    /** ═══ WHERE THE CARDS NO BLOCK CLAIMED GO (t_59585f52) ═══
     *
     *  `'right'` (default) — today's behaviour: a loose picture keeps the storyboard band's own
     *  y and the 'other' leftovers trail right of the arranged band in ONE wrapped row. That is
     *  what the canvas's loose-card rule (#4) and every existing test expect.
     *
     *  `'below'` — the ONE TIDY LAYOUT (owner 2026-10-29: "loose pictures/drafts in wrapped rows
     *  directly BELOW the shots, not off to the right"). Every card no block claimed — the loose
     *  storyboard pictures AND the 'other' leftovers — is laid out in WRAPPED rows directly under
     *  the arranged band, in storyboard order, at `wrapBudgetFor(gridWidth)`. */
    parkLoose?: 'right' | 'below';
}

/** A picture→segment wire (image-out → first), as the canvas collects them. */
export interface PicWire { source: string; target: string }

/**
 * Which picture feeds which segment, by node id.
 * Only wires whose source is a known picture card count.
 */
export function pictureForSegment(
    segments: ReadonlyArray<{ id: string }>,
    picEdges: ReadonlyArray<PicWire>,
    pictureIds: ReadonlySet<string>,
): Map<string, string> {
    const segIds = new Set(segments.map(s => s.id));
    const out = new Map<string, string>();
    for (const e of picEdges) {
        if (segIds.has(e.target) && pictureIds.has(e.source)) out.set(e.target, e.source);
    }
    return out;
}

/**
 * Arrange the canvas cards.
 *
 * Every orientation builds the SAME blocks: a picture card plus the video cards it
 * feeds, videos in timeline order. Blocks are ordered by the timeline start of their
 * first video (a block with no video sorts last). Only what happens INSIDE a block
 * differs:
 *
 * ROW   → blocks left → right, videos UNDER their picture, side by side (UNCHANGED —
 *         this was planRowLayout's original behaviour).
 * STACK → the same blocks, but the videos under a picture are piled: each shifted down
 *         by STACK_STEP, so the last (newest) video is fully visible at the bottom.
 * FAN   → the same blocks, but the videos under a picture spread side by side in a gentle
 *         arc centred under the picture: a uniform horizontal step (grown from the block's
 *         REAL measured card sizes so no pair comes within FAN_MIN_GAP) plus a small lift
 *         per level (±FAN_STEP_DEG). Each card draws from its OWN centre, so a 3:4 still
 *         and a 16:9 video never overlap the way they used to.
 *
 * Cards that take no part in a block (drafts, orphans, 'other') trail at the right end
 * and are never dropped. Identity is by node id. Nothing ever overlaps.
 */
export function planRowLayout(cards: ReadonlyArray<RowCard>, o: RowLayoutOpts): RowLayoutResult {
    // `row` is the retired LABEL for the plain one-line layout — it maps to `timeline`, the
    // new name. A saved choice / an old AD command can still say 'row'; it is never a layout
    // of its own. (Owner 2026-10-25, t_77f9784f.)
    const raw = o.orientation ?? 'timeline';
    const orientation: ArrangeOrientation = (raw as string) === 'row' ? 'timeline' : raw;
    /** DIRECTION: inputs ABOVE their shot (default) or BELOW it. Every layout follows it. */
    const inputsAbove = o.inputsAbove ?? true;
    const ord = (c: RowCard) => c.order ?? Number.MAX_SAFE_INTEGER;
    const byStart = (a: RowCard, b: RowCard) => (a.start - b.start) || (ord(a) - ord(b)) || a.id.localeCompare(b.id);
    const segments = cards.filter(c => c.kind === 'segment').sort(byStart);
    const rest = cards.filter(c => c.kind !== 'segment').sort(byStart);
    const cardById = new Map(cards.map(c => [c.id, c]));

    /* ── The VERTICAL BANDS (t_36753f91) ──
       A real canvas is not "one shot + its feeders". It is a STORYBOARD ROW of shot-N cards
       (each a picture that feeds nothing yet) and the Muybridge segment cards BELOW it. Both
       used to be emitted with their own y origin starting at 0, so the feeders landed in the
       storyboard row's band — same y, interleaved, partly covering it (Axon's live fail #1).
       The layout therefore stacks a block's own band BELOW the storyboard row's band:
         • every picture with nothing wired to it sits in the STORYBOARD band (y = 0, or the
           caller's own `storyboardY` when it is keeping those cards where they already are);
         • every segment block (its feeders + its shot) sits BELOW that whole band, so a
           feeder can never be in the storyboard row's y band.
       Identity is node id. A card is never dropped (an unwired picture — and even an unwired
       segment — still gets a place); the CALLER decides whether to honour it, so an unwired
       picture the owner wants left alone is simply not applied. */
    const heightOfCard = (id: string): number => {
        const h = cardById.get(id)?.h;
        return h !== undefined && h > 0 ? h : o.cardH;
    };
    /** Picture cards that belong to no segment block (they feed nothing) — the storyboard band. */
    const blockPictureIds = new Set<string>();
    for (const seg of segments) {
        const head = seg.feedsFromPicture;
        if (head && cardById.has(head)) blockPictureIds.add(head);
        for (const s of seg.stills ?? []) if (cardById.has(s)) blockPictureIds.add(s);
    }
    const loosePics = rest.filter(c => c.kind === 'picture' && !blockPictureIds.has(c.id));
    /** The storyboard band's own top: the caller's live y if it is keeping those cards, else 0. */
    const storyboardTop = o.storyboardY ?? 0;
    /** The storyboard band's height — the tallest card in it (0 when there is none). */
    const storyboardBandH = o.parkLoose === 'below' ? 0 : loosePics.length
        ? Math.max(...loosePics.map(c => heightOfCard(c.id)), o.storyboardH ?? 0)
        : Math.max(0, o.storyboardH ?? 0);
    /** Where a segment block's feeders start — BELOW the whole storyboard band. */
    const arrangedBandTop = storyboardBandH
        ? storyboardTop + storyboardBandH + o.gapY
        : storyboardTop;

    const pos = new Map<string, { x: number; y: number }>();
    /** Draw order for the cards of a pile/sub-row: a HIGHER value must render on TOP. */
    const z = new Map<string, number>();
    /** STACK: how many input pictures each shot's pile holds ('3 images' on the card). */
    const pileCount = new Map<string, number>();
    const columns: string[][] = [];
    let maxX = 0;
    let maxY = 0;
    // The canvas's true top edge: a block placed BELOW its inputs (inputsAbove=false) rises
    // ABOVE the band top, so the caller can't assume `arrangedBandTop` is the highest y.
    let minY = Number.POSITIVE_INFINITY;

    /* ═══ THE ONE TIDY LAYOUT (t_59585f52) ═══
       `parkLoose: 'below'` — every card NO block claimed (a loose storyboard picture, a draft,
       an outtake, a stray) is laid out in WRAPPED rows DIRECTLY BELOW the arranged band, left →
       right, in storyboard order, at `wrapBudgetFor(o.gridWidth)`. Owner (2026-10-29): "loose
       pictures/drafts in wrapped rows directly BELOW the shots (not off to the right)".
       Still the caller who decides whether to honour a loose card's plan position — but the plan
       no longer parks loose cards in a tail off to the right. Identity by id, never dropped. */
    const parkBelow = (o.parkLoose ?? 'right') === 'below';
    /** Real width/height of a card, from its own RowCard measures, falling back to cardW/cardH. */
    const sizeW = (id: string): number => {
        const w = cardById.get(id)?.w;
        return w !== undefined && w > 0 ? w : o.cardW;
    };
    const sizeH = (id: string): number => {
        const h = cardById.get(id)?.h;
        return h !== undefined && h > 0 ? h : o.cardH;
    };
    /** Lay ids into WRAPPED lines below `topY` (left → right, `gapX` apart; each line clears the
     *  tallest card of the line above by `gapY`). Returns the block's bottom y. One rule for the
     *  loose pictures and the 'other' leftovers so they share ONE bounded page. */
    const parkWrappedBelow = (ids: string[], topY: number, budget: number): number => {
        /* ═══ THE LOOSE PAGE TILES IN TALL BANDS, NOT A PACKED LINE (t_11106a22) ═══
           Width-only wrapping put a VARIABLE number of a card's neighbours on each line, and with
           small cards that is far more than `cols` — so the loose page came out a squat slab in
           the wrong shape. When the caller knows the pane's SHAPE, the page instead tiles in
           FIXED cells (`cellW`×`cellH`, `cols` columns per line), so it shares the arranged band's
           aspect and the whole board hugs the pane. `cols` comes from `columnsForAspect`, and a
           line always ends once its `cols` columns are used. No viewport ⇒ the old, packed line. */
        const cellMode = (o.cols ?? 0) > 0 && (o.paneAspect ?? 0) > 0;
        const cellW = o.cellW ?? o.cardW;
        const cellH = o.cellH ?? o.cardH;
        const cols = o.cols ?? 0;
        // In cell mode the pane's SHAPE is the budget: `cols` cells per line, so the px budget
        // (the old 2 280 px floor) must not clamp the page to 3 columns — the very bug that left
        // the loose page a 5-row slab while the arranged band ran 10 wide (t_11106a22).
        const cellBudget = cellMode ? cols * cellW : budget;
        let x = 0;
        let y = topY;
        let rowH = 0;
        let inLine = 0;
        for (const id of ids) {
            const w = sizeW(id), h = sizeH(id);
            if (cellMode) {
                const full = inLine >= cols;
                const overBudget = x + cellW > cellBudget + 1e-6;
                if (inLine > 0 && (full || overBudget)) {
                    x = 0;
                    y += Math.max(rowH, cellH) + o.gapY;
                    rowH = 0;
                    inLine = 0;
                }
                pos.set(id, { x, y });
                columns.push([id]);
                maxX = Math.max(maxX, x + w);
                maxY = Math.max(maxY, y + h);
                x += cellW;                       // the CELL already carries its own gap — never + gapX
                rowH = Math.max(rowH, h);
                inLine++;
                continue;
            }
            if (x > 0 && x + w > budget) { x = 0; y += rowH + o.gapY; rowH = 0; }
            pos.set(id, { x, y });
            columns.push([id]);
            maxX = Math.max(maxX, x + w);
            maxY = Math.max(maxY, y + h);
            x += w + o.gapX;
            rowH = Math.max(rowH, h);
        }
        if (cellMode && rowH > 0) y += Math.max(rowH, cellH);
        return cellMode ? y : y + rowH;
    };

    if (orientation === 'stack' || orientation === 'fan') {
        /* ── STACK / FAN ──
           Row's blocks — the SAME grouping (which video belongs to which picture) and the
           same left → right order — so ONLY the positions INSIDE a block change. The
           picture stays the anchor directly above its videos; its videos are piled
           (Stack) or spread in an arc (Fan) instead of sitting side by side.

           Each block reserves its OWN MEASURED footprint (the widest overhang of its arc
           past the picture's centre line — never a fixed 2·cardW), so two blocks can never
           overlap; the next block starts past that footprint, leaving exactly `gapX` clear
           between neighbours (t_b84138da — a fan of 3+ cards is WIDER than 2·cardW). */
        const step = o.stackStep ?? STACK_STEP;
        const fanDeg = o.fanStepDeg ?? FAN_STEP_DEG;
        // A block is as WIDE AS IT REALLY IS — not a fixed 2·cardW (t_b84138da).
        // `2·cardW` sized the block for TWO cards side by side; a FAN of 3+ cards (or the
        // stills riding the same arc) spreads FURTHER than its picture, so two fans used to
        // draw over each other (owner, live: two shot cards 267px apart, 357px wide). The
        // block's footprint is measured per block in `footprintOf` and the next block starts
        // after it — so blocks can never overlap, whatever the arc does inside.
        const DEFAULT_BLOCK_W = 2 * o.cardW;      // the floor: at least one card each side

        /** The real width of a card, from its own `w` (t_870cf5ae), falling back to cardW. */
        const widthOf = (id: string): number => {
            const w = cardById.get(id)?.w;
            return w !== undefined && w > 0 ? w : o.cardW;
        };
        /** The real height of a card, from its own `h`, falling back to cardH. */
        const heightOf = (id: string): number => {
            const h = cardById.get(id)?.h;
            return h !== undefined && h > 0 ? h : o.cardH;
        };
        /** The UNIFORM centre-to-centre pitch an arc of these card ids needs so no two
         *  neighbour boxes come closer than minGap — the pace the whole row agrees on. */
        const pitchFor = (ids: string[]): number => {
            const ws = ids.map(widthOf);
            let step = 0;
            for (let i = 0; i + 1 < ws.length; i++) step = Math.max(step, (ws[i] + ws[i + 1]) / 2 + (o.minGap ?? FAN_MIN_GAP));
            return step;
        };
        /** The half-width a block occupies either side of its centre line, from a row of ids
         *  spread on a uniform pitch — measured, never a fixed 2·cardW. */
        const halfWidthOf = (ids: string[], pitch: number): number => {
            if (!ids.length) return DEFAULT_BLOCK_W / 2;
            const mid = (ids.length - 1) / 2;
            return Math.max(
                ...ids.map((id, i) => Math.abs(i - mid) * pitch + widthOf(id) / 2),
                DEFAULT_BLOCK_W / 2,
            );
        };

        /** The FEEDER row of a block: the head picture + every extra picture wired into the
         *  shot (its `stills`). ALL of them feed the shot, so they all sit ABOVE it (owner
         *  rule t_b84138da: "pictures that FEED a shot sit ABOVE it in a soft arc"). */
        const feederRowOf = (picture: RowCard | undefined, vids: RowCard[]): { ids: string[]; pitch: number; half: number } => {
            const ids: string[] = [];
            if (picture) ids.push(picture.id);
            for (const v of vids) for (const s of v.stills ?? []) ids.push(s);
            const pitch = pitchFor(ids);
            return { ids, pitch, half: halfWidthOf(ids, pitch) };
        };
        /** The SHOT row of a block: the segment(s) it owns (never the feeders). */
        const shotRowOf = (vids: RowCard[]): { ids: string[]; pitch: number; half: number } => {
            const ids = vids.map(v => v.id);
            const pitch = pitchFor(ids);
            return { ids, pitch, half: halfWidthOf(ids, pitch) };
        };

        const vidsByPicture = new Map<string, RowCard[]>();
        const loneSegs: RowCard[] = [];
        for (const seg of segments) {
            const pic = seg.feedsFromPicture;
            if (!pic || !cardById.has(pic)) { loneSegs.push(seg); continue; }
            if (!vidsByPicture.has(pic)) vidsByPicture.set(pic, []);
            vidsByPicture.get(pic)!.push(seg);
        }

        // ═══ STACK / FAN STAY ONE LINE (t_f8ddfbc4) ═══
        // The block row is placed left → right on ONE line, exactly as reviewed. STACK/FAN are
        // NOT wrapped: `muybridge-row-layout.test.ts` pins that a lone/unwired card trails to the
        // RIGHT of the blocks (`vUnwired.x > v3.x`), and wrapping the block row moved it below —
        // a reviewed behaviour this card must not change. The owner's spread is fixed at the two
        // places it actually came from instead: the unbounded TAIL (now wrapped, below) and the
        // seed that marched new cards right forever (fixed in the canvas), plus a Fit View that
        // reads every node's true bounds. The line here is short in practice — one block per
        // shot, and the live board's 17 blocks fit minZoom with the tail no longer doubling it.
        let x = 0;                                // the block's LEFT edge
        const placedPics = new Set<string>();

        // Emit one block: the FEEDERS on top (arc), the shot(s) below. The block's own measured
        // footprint (the wider of the two rows) sets its width AND the next block's left edge —
        // so a wide arc can never reach into its neighbour (t_b84138da).
        const emitBlock = (picture: RowCard | undefined, vids: RowCard[]) => {
            const blockLeft = x;
            const feeders = feederRowOf(picture, vids);
            const shots = shotRowOf(vids);
            // Every feeder is now PLACED here — mark them so the "lone picture" pass below
            // can't emit the stills a second time (double-placement hazard, t_b84138da).
            for (const id of feeders.ids) placedPics.add(id);
            const half = Math.max(feeders.half, shots.half);
            const centre = blockLeft + half;          // both rows are centred on the block
            // The block's own y origin is the ARRANGED band top — never 0 — so its feeders can
            // never share the storyboard row's y band (t_36753f91). DIRECTION (owner 2026-10-25):
            // `inputsAbove` (default) puts the FEEDERS on top and the shot(s) below; false flips
            // it — the shot(s) on top, the feeders swinging out BELOW.
            const feederRowH = feeders.ids.length ? feeders.ids.reduce((t, id) => Math.max(t, heightOf(id)), 0) : 0;
            const shotRowH = shots.ids.length ? shots.ids.reduce((t, id) => Math.max(t, heightOf(id)), 0) : 0;
            const both = feeders.ids.length > 0 && shots.ids.length > 0;
            // Two-row block: when there ARE two rows, the top row sits at the band top and the
            // bottom row clears the top row + gapY; a single row just sits at the band top.
            const feederY = both
                ? arrangedBandTop + (inputsAbove ? 0 : shotRowH + o.gapY)
                : arrangedBandTop;
            const shotY = both
                ? arrangedBandTop + (inputsAbove ? feederRowH + o.gapY : 0)
                : arrangedBandTop;

            /** Place a row of ids on the SAME gentle-arc shape, centred on the block.
             *  `dir` = +1 the arc hangs DOWN (feeders above), −1 it lifts UP (feeders below). */
            const placeRow = (ids: string[], pitch: number, top: number, dir: 1 | -1) => {
                const mid = (ids.length - 1) / 2;
                const fanStep = fanDeg * (Math.PI / 180);
                const halfLift = o.gapY / 2;
                ids.forEach((id, i) => {
                    const k = i - mid;                               // signed level
                    const w = widthOf(id), h = heightOf(id);
                    const dx = k * pitch;                            // uniform side-by-side spread
                    // The gentle arc: the drop is a function of the LEVEL only (never the card's
                    // own size), capped at half a gapY. The middle card (k=0) sits highest; each
                    // level out hangs FAN_LEVEL_RISE further down, mirrored on both sides. A
                    // raw `(1−cos step)` gave ~1.5px on a 40px gap — invisible, the "still a
                    // flat row" fail. `fanDeg` scopes the tilt: FAN_STEP_DEG is one level, and
                    // a bigger angle widens the drop proportionally.
                    let dy = 0;
                    if (k !== 0) {
                        const a = Math.min(Math.abs(k) * fanStep, Math.PI / 2);
                        dy = Math.min((a / (FAN_STEP_DEG * (Math.PI / 180))) * FAN_LEVEL_RISE, h, halfLift);
                    }
                    // `dir` = +1: the arc's outer levels hang BELOW the top (feeders above the
                    // shot, tips dipping toward it). `dir` = -1: the levels rise ABOVE the top
                    // (feeders below the shot, tips rising toward it). Either way the middle card
                    // sits at `top`.
                    pos.set(id, { x: centre + dx - w / 2, y: top + dir * dy });
                });
            };

            // The feeder row rides the arc (hanging down toward the shot when inputs are above,
            // lifting up toward it when below); the shot row is where the direction puts it.
            if (feeders.ids.length) placeRow(feeders.ids, feeders.pitch, feederY, inputsAbove ? 1 : -1);
            if (orientation === 'stack' && shots.ids.length) {
                // STACK: the shots pile in ONE column at the block's centre, each shifted by a
                // strip — later cards drawn on top (zIndex). The pile records its input COUNT so
                // the card can draw '3 images' (owner 2026-10-25, t_77f9784f). The pile grows
                // AWAY from its inputs (down when inputs are above, up when below).
                pileCount.set(shots.ids[0], feeders.ids.length);
                shots.ids.forEach((id, i) => {
                    const w = widthOf(id);
                    pos.set(id, { x: centre - w / 2, y: shotY + (inputsAbove ? 1 : -1) * i * step });
                    z.set(id, i);
                });
            } else if (shots.ids.length) {
                placeRow(shots.ids, shots.pitch, shotY, inputsAbove ? 1 : -1);
            }

            // Track the real top / bottom / right edges of everything this block placed, in
            // canvas coords (the block may sit ABOVE or BELOW the band top now, so measure both
            // edges and keep the running bounds honest — never assume `arrangedBandTop` is the top).
            for (const id of [...feeders.ids, ...shots.ids]) {
                const p = pos.get(id);
                if (p) {
                    maxY = Math.max(maxY, p.y + heightOf(id));
                    minY = Math.min(minY, p.y);
                }
            }
            maxX = Math.max(maxX, centre + half);

            columns.push([...feeders.ids, ...shots.ids]);
            x = blockLeft + 2 * half + o.gapX;        // the next block's left edge — past THIS block's real width
        };

        // Blocks in the order their first video starts; a picture with no video sorts last.
        const blocks = [...vidsByPicture.entries()].map(([pictureId, vids]) => ({
            pictureId, vids: vids.slice().sort(byStart), start: vids[0].start,
        }));
        const blockOrd = (b: { pictureId: string }) => cardById.get(b.pictureId)?.order ?? Number.MAX_SAFE_INTEGER;
        blocks.sort((a, b) => (a.start - b.start) || (blockOrd(a) - blockOrd(b)) || a.pictureId.localeCompare(b.pictureId));
        for (const b of blocks) emitBlock(cardById.get(b.pictureId), b.vids);

        // A segment wired to a picture that isn't on the canvas: its own block.
        for (const seg of loneSegs) emitBlock(undefined, [seg]);

        // ── WHERE THE UNCLAIMED CARDS GO (t_59585f52) ──
        // 'right' (default): a picture that feeds NOTHING keeps the storyboard band's own y — the
        // plan's own default, which the CALLER honours or ignores (owner rule #4, t_36753f91;
        // pinned by `muybridge-loose-nudge.test.ts`). Reviewed behaviour, unchanged.
        // 'below': the ONE TIDY LAYOUT — loose pictures AND the 'other' leftovers go into the SAME
        // wrapped block directly BELOW the arranged band, in storyboard order (owner 2026-10-29).
        if (parkBelow) {
            const unclaimed: string[] = [];
            for (const c of loosePics) if (!pos.has(c.id)) unclaimed.push(c.id);
            for (const c of rest) if (c.kind === 'other' && !pos.has(c.id)) unclaimed.push(c.id);
            parkWrappedBelow(unclaimed, maxY + o.gapY, wrapBudgetFor(o.gridWidth));
            return { pos, columns, maxX, maxY, z, pileCount, minY: Number.isFinite(minY) ? minY : arrangedBandTop };
        }
        let looseX = Math.max(0, maxX + o.gapX);
        for (const c of loosePics) {
            pos.set(c.id, { x: looseX, y: storyboardTop });
            columns.push([c.id]);
            maxX = Math.max(maxX, looseX + widthOf(c.id));
            maxY = Math.max(maxY, storyboardTop + heightOf(c.id));
            looseX += widthOf(c.id) + o.gapX;
        }

        // ── THE TAIL IS BOUNDED (t_f8ddfbc4) ─────────────────────────────────────────
        // Leftovers ('other' — drafts, outtakes, strays) trail at the RIGHT end, left → right, in
        // one row — reviewed behaviour, kept. The row can no longer run without bound: past
        // `wrapBudgetFor(gridWidth)` it CONTINUES on a new row below, still left → right. The
        // unbounded tail is what drove the live v1.98 board to **32 520 px wide**, so `fitView`
        // (clamped at minZoom 0.1) could never show both ends: "a section on one side, another on
        // the other" (owner 2026-10-29). Order and identity untouched; below the budget this is
        // the old row exactly, so a small board (the tests' own case) is byte-for-byte unchanged.
        const tailBudget = wrapBudgetFor(o.gridWidth);
        const tailStartX = Math.max(0, maxX + o.gapX);
        x = tailStartX;
        let trailerY = maxY + o.gapY;
        let tailRowH = 0;
        for (const c of rest) {
            if (c.kind !== 'other' || pos.has(c.id)) continue;
            const w = widthOf(c.id), h = heightOf(c.id);
            if (x > tailStartX && x + w > tailBudget) {
                x = tailStartX;
                trailerY += tailRowH + o.gapY;
                tailRowH = 0;
            }
            pos.set(c.id, { x, y: trailerY });
            columns.push([c.id]);
            maxX = Math.max(maxX, x + w);
            maxY = Math.max(maxY, trailerY + h);
            x += w + o.gapX;
            tailRowH = Math.max(tailRowH, h);
        }

        return { pos, columns, maxX, maxY, z, pileCount, minY: Number.isFinite(minY) ? minY : arrangedBandTop };
    }

    /* ── TIMELINE (default) and GRID: a row of columns, timeline order left → right ──
       A block reads top → bottom: the FEEDERS (the picture + every picture wired into the
       shot) sit in a FLAT row on top; the shot(s) sit in a flat row below. The block is
       centred on its own measured footprint, so two blocks can never overlap (t_b84138da). */
    const placedPics = new Set<string>();
    // The visible canvas width a line may span before wrapping. TIMELINE and GRID both honour it
    // now (t_59585f52): the owner's ONE TIDY LAYOUT is bounded — with 71 cards a single line is
    // ~42 000 px and reads as two far clusters. Pass NO `gridWidth` (the pure tests, a caller with
    // no viewport) and TIMELINE is still ONE line, exactly as reviewed. STACK/FAN are untouched.
    const gridWidth = o.gridWidth ?? 0;

    /** Real width/height of a card, from its RowCard measures, falling back to cardW/cardH. */
    const wOf = (id: string): number => {
        const w = cardById.get(id)?.w;
        return w !== undefined && w > 0 ? w : o.cardW;
    };
    const hOf = (id: string): number => {
        const h = cardById.get(id)?.h;
        return h !== undefined && h > 0 ? h : o.cardH;
    };
    /** Total width a FLAT row of these ids needs (sum of widths + gapX between them). */
    const flatRowW = (ids: string[]): number =>
        ids.reduce((t, id, i) => t + wOf(id) + (i > 0 ? o.gapX : 0), 0);
    /** Place a flat row of ids left → right starting at `left`, all tops at `top`. */
    const placeFlatRow = (ids: string[], left: number, top: number) => {
        let cx = left;
        for (const id of ids) { pos.set(id, { x: cx, y: top }); cx += wOf(id) + o.gapX; }
    };
    /** Record a placed card's true top/bottom/right so the bounds stay honest in every layout. */
    const track = (id: string) => {
        const p = pos.get(id);
        if (!p) return;
        maxY = Math.max(maxY, p.y + hOf(id));
        minY = Math.min(minY, p.y);
    };

    // Blocks in the order their first video starts; a picture with no video sorts last.
    const rowBlocks = [...(() => {
        const m = new Map<string, RowCard[]>();
        for (const seg of segments) {
            const pic = seg.feedsFromPicture;
            if (!pic || !cardById.has(pic)) continue;
            if (!m.has(pic)) m.set(pic, []);
            m.get(pic)!.push(seg);
        }
        return m;
    })()]
        .map(([pictureId, vids]) => ({ pictureId, vids: vids.slice().sort(byStart), start: vids[0].start }))
        .sort((a, b) => (a.start - b.start) || ((cardById.get(a.pictureId)?.order ?? Number.MAX_SAFE_INTEGER) - (cardById.get(b.pictureId)?.order ?? Number.MAX_SAFE_INTEGER)) || a.pictureId.localeCompare(b.pictureId));

    // GRID wrapping state: the current line's left edge / top, and the tallest row so far (the
    // next line clears it). TIMELINE never wraps (gridWidth = 0 → one line). The budget honours a
    // WIDE viewport but never wraps tighter than `PARK_LINE_WIDTH` (t_f8ddfbc4).
    const gridBudget = gridWidth > 0 ? wrapBudgetFor(gridWidth) : 0;
    let lineLeft = 0;
    let lineTop = arrangedBandTop;
    let lineMaxH = 0;
    /** How many blocks this line holds so far — the `cols` clamp (t_11106a22). */
    let lineCols = 0;

    // Emit a ROW block: feeders flat on one line, shots flat on the other, the block centred on
    // its footprint. Which line is on top follows the DIRECTION (inputsAbove puts feeders on top).
    const emitRowBlock = (picture: RowCard | undefined, vids: RowCard[]) => {
        const feederIds: string[] = [];
        if (picture) feederIds.push(picture.id);
        for (const v of vids) for (const s of v.stills ?? []) feederIds.push(s);
        const shotIds = vids.map(v => v.id);
        const blockW = Math.max(flatRowW(feederIds), flatRowW(shotIds), o.cardW);
        // t_11106a22: when the caller knows the PANE's shape, `cols` is the WRAP RULE — it encodes
        // the pane's aspect (≈16 blocks per line for 71 cards in a 4.5:1 pane), so it wins over the
        // px budget. Without it (no viewport) the old width budget governs, exactly as reviewed.
        const cols = o.cols ?? 0;
        const overCols = cols > 0 && lineCols >= cols;
        const overBudget = cols === 0 && gridBudget > 0 && lineLeft > 0 && lineLeft + blockW > gridBudget;
        if (overBudget || overCols) {
            lineLeft = 0;
            lineTop += lineMaxH + o.gapY;
            lineMaxH = 0;
            lineCols = 0;
        }
        lineCols++;
        const blockLeft = lineLeft;
        for (const id of feederIds) placedPics.add(id);   // never emit a feeder twice
        // Two rows in a block: the top row sits at the line's top, the bottom row clears the
        // TALLEST card of the top row + gapY (a tall 3:4 still exceeds cardH). DIRECTION flips
        // which row is on top. A single-row block sits at the line top.
        const feederRowH = feederIds.reduce((t, id) => Math.max(t, hOf(id)), 0);
        const shotRowH = shotIds.reduce((t, id) => Math.max(t, hOf(id)), 0);
        const both = feederIds.length > 0 && shotIds.length > 0;
        const feederY = lineTop + (both && inputsAbove ? 0 : both ? shotRowH + o.gapY : 0);
        const shotY = lineTop + (both && inputsAbove ? feederRowH + o.gapY : 0);
        if (feederIds.length) placeFlatRow(feederIds, blockLeft + (blockW - flatRowW(feederIds)) / 2, feederY);
        if (shotIds.length) placeFlatRow(shotIds, blockLeft + (blockW - flatRowW(shotIds)) / 2, shotY);
        for (const id of [...feederIds, ...shotIds]) track(id);
        lineMaxH = Math.max(lineMaxH, (both ? feederRowH + shotRowH + o.gapY : Math.max(feederRowH, shotRowH)));
        columns.push([...feederIds, ...shotIds]);
        maxX = Math.max(maxX, blockLeft + blockW);
        lineLeft = blockLeft + blockW + o.gapX;
    };

    for (const b of rowBlocks) emitRowBlock(cardById.get(b.pictureId), b.vids);

    // A segment wired to a picture that isn't on the canvas: its own block (no feeder).
    for (const seg of segments) {
        const pic = seg.feedsFromPicture;
        if (pic && cardById.has(pic)) continue;
        emitRowBlock(undefined, [seg]);
    }

    // ── EVERY CARD NO BLOCK CLAIMED (t_59585f52) ───────────────────────────────
    // 'below' — THE ONE TIDY LAYOUT: the loose storyboard pictures AND the 'other' leftovers are
    // laid out in the SAME wrapped block DIRECTLY BELOW the arranged band, in storyboard order
    // (owner 2026-10-29: "loose pictures/drafts in wrapped rows directly BELOW the shots, not off
    // to the right"). `loosePics` first (storyboard order), then the 'other' strays.
    if (parkBelow) {
        const unclaimed: string[] = [];
        for (const c of loosePics) if (!pos.has(c.id)) unclaimed.push(c.id);
        for (const c of rest) if (c.kind === 'other' && !pos.has(c.id)) unclaimed.push(c.id);
        parkWrappedBelow(unclaimed, maxY + o.gapY, wrapBudgetFor(gridWidth));
        return { pos, columns, maxX, maxY, z, pileCount, minY: Number.isFinite(minY) ? minY : arrangedBandTop };
    }

    // A picture that feeds NOTHING still gets a plan position in the STORYBOARD band — the plan's
    // OWN default, which the caller keeps or ignores (owner rule #4, t_36753f91: a loose picture
    // is LEFT WHERE IT IS; pinned by `muybridge-loose-nudge.test.ts`). In TIMELINE/GRID this is a
    // right-end tail in the storyboard band's own y — reviewed behaviour, unchanged here.
    let looseX = Math.max(0, maxX + o.gapX);
    for (const c of loosePics) {
        pos.set(c.id, { x: looseX, y: storyboardTop });
        columns.push([c.id]);
        maxX = Math.max(maxX, looseX + wOf(c.id));
        maxY = Math.max(maxY, storyboardTop + hOf(c.id));
        looseX += wOf(c.id) + o.gapX;
    }

    // ── THE TAIL IS BOUNDED (t_f8ddfbc4) ────────────────────────────────────────
    // The 'other' leftovers (drafts, outtakes, strays) trail at the RIGHT end, left → right, in
    // one row — reviewed behaviour, kept. What changes is that the row can no longer run without
    // bound: past `wrapBudgetFor(gridWidth)` it CONTINUES on a new row below, still left → right.
    // On the live v1.98 board the unbounded tail — plus the loose pictures parked past it — is
    // what pushed the canvas to **32 520 px wide**, so `fitView` (clamped at minZoom 0.1) could
    // never show both ends: "a section on one side, another on the other" (owner 2026-10-29).
    // Order and identity are untouched; below the budget this is byte-for-byte the old row, so a
    // small board (the tests' own case) behaves exactly as before.
    const tailBudget = wrapBudgetFor(gridWidth);
    const tailStartX = Math.max(0, maxX + o.gapX);
    let tailX = tailStartX;
    let trailerY = maxY + o.gapY;
    let tailRowH = 0;
    for (const c of rest) {
        if (c.kind !== 'other' || pos.has(c.id)) continue;
        const w = wOf(c.id), h = hOf(c.id);
        // Wrap to a new row only once this row has already passed the budget.
        if (tailX > tailStartX && tailX + w > tailBudget) {
            tailX = tailStartX;
            trailerY += tailRowH + o.gapY;
            tailRowH = 0;
        }
        pos.set(c.id, { x: tailX, y: trailerY });
        columns.push([c.id]);
        maxX = Math.max(maxX, tailX + w);
        maxY = Math.max(maxY, trailerY + h);
        tailX += w + o.gapX;
        tailRowH = Math.max(tailRowH, h);
    }

    return { pos, columns, maxX, maxY, z, pileCount, minY: Number.isFinite(minY) ? minY : arrangedBandTop };
}

/**
 * Assemble the canvas's node list after an arrange — the ONE place that decides which nodes
 * survive. This is deliberately a pure function so the "Arrange never drops a card" rule
 * (t_224477c2) is testable without React Flow.
 *
 * The caller places each family into ONE bucket (`arrangedRow` — placed by the row plan,
 * `arrangedDerived` / `arrangedUnconnected` / `arrangedStickies` — the non-card derived nodes,
 * `groupNodes`). Every node in `prev` that NO bucket claimed is carried through unchanged.
 *
 * The bug this guards against: a LOOSE PICTURE (`shot-N` wired to nothing, deliberately left
 * where the user put it) belongs to none of the buckets — the row plan skips it and the derived
 * pass filters out every cardNode/shotCard — so it used to fall out of the return and vanish
 * from the canvas on the first Arrange. Here it is kept, by id, with its current position.
 *
 * Identity is by node id; nothing is ever dropped. The same ids go out as came in (plus the
 * caller's own re-ordered copies).
 */
export function assembleArrangedNodes<T extends { id: string }>(
    prev: ReadonlyArray<T>,
    buckets: ReadonlyArray<ReadonlyArray<T>>,
): T[] {
    // NEVER ADDS A NODE (2026-11-09, live 26 cards: 44 → 68 → 116 nodes on three Grid clicks).
    // The old body appended every bucket, so a card claimed by TWO buckets (a loose picture both
    // placed by the row plan AND nudged) came out twice, and the copies multiplied each run.
    // Now: map over `prev` by id — the FIRST bucket that claims an id wins — and an id already
    // emitted is skipped (heals an in-memory list that already holds copies). Bucket ids that
    // are not in `prev` are ignored: Arrange only moves cards, it never creates one.
    const placed = new Map<string, T>();
    for (const bucket of buckets) for (const n of bucket) if (!placed.has(n.id)) placed.set(n.id, n);
    const seen = new Set<string>();
    const out: T[] = [];
    for (const n of prev) {
        if (seen.has(n.id)) continue;
        seen.add(n.id);
        out.push(placed.get(n.id) ?? n);
    }
    return out;
}

/** A canvas card as Arrange sees it — the node's id, its React Flow TYPE and its MEASURED box.
 *  `type` is the node type string ('segmentNode', 'cardNode'/'shotCard', 'importNode', …). */
export interface ArrangeCardIn {
    id: string;
    type?: string;
    /** node data — a shot's own wiring links it to its picture by id (`pictureId`); the canvas
     *  wire pass adds `feeds` for the same relation. Either is honoured (identity by id). */
    data?: { pictureId?: string; feeds?: string; feedsFromPicture?: string; stills?: string[] };
    /** the id of the picture card that feeds this segment (a canvas wire / saved link). */
    feeds?: string;
    stills?: string[];
    /** the card's REAL measured size on the canvas (React Flow's `measured`), else its w/h. */
    w?: number;
    h?: number;
    /** the card's own timeline start, when the caller already knows it. */
    start?: number;
    /** storyboard index — the tie-break for cards off the timeline. */
    order?: number;
    /** the card's CURRENT canvas position. Only read with `parkLoose:'below'`, and only for the
     *  cards the canvas does NOT move (tool cards) — they anchor where the arranged band starts. */
    x?: number;
    y?: number;
}

/** The RowCard family a React Flow node type maps to. Unknown types are `'other'` — parked,
 *  never dropped. */
function kindOf(type: string | undefined): RowCard['kind'] {
    if (type === 'segmentNode') return 'segment';
    if (type === 'cardNode' || type === 'shotCard' || type === 'importNode') return 'picture';
    return 'other';
}

/**
 * ═══ THE ONE ENTRY POINT EVERY ARRANGE MODE RUNS (t_8f911c2c) ═══
 *
 * Give it the canvas's live cards — `{ id, type, measured w/h }`, whatever the mode — and it
 * maps them to `RowCard[]` and lays them out with `planRowLayout`. The canvas's ⧉ button, its
 * ▲/▼ direction button and the AD's `arrangeCanvas` tool all end here, so the "no two cards
 * overlap" rule holds in ONE place and is testable without React Flow.
 *
 * THE BUG THIS CLOSES (Axon, live, 55 cards): a shot card that is NOT on the active timeline
 * was never handed to the layout, so Arrange left it wherever it was seeded — `i * 420` for a
 * 480-wide card, i.e. 60 px of OVERLAP — in EVERY mode. Here EVERY card becomes a RowCard, so
 * `planRowLayout` gives each one a place: the block cards in their rows, and everything it does
 * not otherwise place PARKED after the arranged band, left → right at the SAME `gapX` (the
 * 'other' trailer path), never dropped — which is what finally puts shot-8 … shot-12 in a clean
 * line instead of on top of each other.
 *
 * The React Flow vocabulary is ONLY the `type` → kind mapping (`kindOf`); the layout engine
 * itself stays node-shape-agnostic. Sizes come from each card's own measured `w`/`h` (a 3:4
 * still and a 16:9 video are not the same box) — never from `NODE_WIDTH` (280).
 */
export function planArrangedCards(
    cards: ReadonlyArray<ArrangeCardIn>,
    opts: Partial<RowLayoutOpts> & { orientation?: ArrangeOrientation } = {},
): RowLayoutResult {
    const gapX = opts.gapX ?? ARRANGE_GAP.x;
    const gapY = opts.gapY ?? ARRANGE_GAP.y;
    const rowCards: RowCard[] = cards.map(c => {
        const kind = kindOf(c.type);
        const feeds = c.feeds ?? c.data?.feeds ?? c.data?.feedsFromPicture ?? c.data?.pictureId;
        const stills = c.stills ?? c.data?.stills;
        return {
            id: c.id,
            kind,
            start: c.start ?? (kind === 'segment' ? 0 : Number.MAX_SAFE_INTEGER),
            ...(kind === 'segment' && feeds ? { feedsFromPicture: feeds } : {}),
            ...(stills && stills.length ? { stills } : {}),
            ...(c.order !== undefined ? { order: c.order } : {}),
            ...(c.w && c.w > 0 ? { w: c.w } : {}),
            ...(c.h && c.h > 0 ? { h: c.h } : {}),
        };
    });
    const layoutOpts: RowLayoutOpts = {
        cardW: opts.cardW ?? CARD_WIDTH,
        cardH: opts.cardH ?? 380,
        gapX,
        gapY,
        ...opts,
    };
    if (opts.parkLoose !== 'below') return planRowLayout(rowCards, layoutOpts);

    /* ═══ ARRANGE IS IDEMPOTENT (grid drift, 2026-11-09) ═══
       The old 'below' path took `storyboardY` from the loose pictures' LIVE y — but 'below' parks
       those same pictures UNDER the band, so each run read their new (lower) y and pushed the band
       down again: 15 927 → 17 490 → 19 053 px on three Grid clicks. The band's top must never come
       from a card the arrange itself moves. It comes from the cards it does NOT move — the tool
       cards (kind 'other'; notes and groups excluded) — one `gapY` under their lowest edge, or 0. */
    const stays = cards.filter(c => kindOf(c.type) === 'other' && c.type !== 'stickyNote'
        && c.type !== 'groupNode' && Number.isFinite(c.y));
    const anchor = stays.length
        ? Math.max(...stays.map(c => (c.y as number) + (c.h && c.h > 0 ? c.h : layoutOpts.cardH))) + gapY
        : 0;
    const r = planRowLayout(rowCards, { ...layoutOpts, storyboardY: 0, storyboardH: 0 });
    let top = Number.POSITIVE_INFINITY;
    for (const p of r.pos.values()) top = Math.min(top, p.y);
    const dy = Number.isFinite(top) ? anchor - top : 0;
    for (const [id, p] of r.pos) r.pos.set(id, { x: p.x, y: p.y + dy });
    return { ...r, maxY: r.maxY + dy, minY: r.minY + dy };
}

/* ═══════════════════════════════════════════════════════════════
   THE STORYBOARD WALL (owner agreed 2026-11-13) — what the ⧉ Arrange button and the AD's
   `arrangeCanvas` tool run. Live finding it closes (Axon, "AD Full Run", 77 cards): 21 cards
   (bible / upscale / grade / sound / matte / decompress / refine) were NEVER MOVED, ~20 unwired
   pictures piled at the bottom, and sound shots were mixed into the shot row.

   1. TOP SHELF — every Story Bible card (`bibleNode`), always (even when wired to a shot), one
      row in Story Bible order (`order`), wrapping at the page width.
   2. ONE COLUMN PER SHOT (`segmentNode` — picture AND sound shots) in cut order (`shotOrder`).
      A column reads: the shot's INPUTS (everything wired INTO it, walking the cables back) on the
      inputs side (▲ above by default), the SHOT, then its FINISHING cards (everything that takes
      the shot's video, walking the cables forward — never a hard-coded type list) on the other
      side, one under another in cable order. A card wired into several shots goes with the FIRST
      shot in cut order. Shots line up on one row across a line of columns.
   3. PARKING — every card wired to no shot, in one wrapped block under the last line of columns
      (no label: the canvas has no non-saving label to draw one with).
   4. Every node type gets a place; only `ARRANGE_STAYS` (group frames) stay where they are — the
      caller also leaves cards inside a group frame alone.
   5. Nothing overlaps (real measured sizes, the ONE `ARRANGE_GAP`); lines of columns wrap so the
      board fits the pane at the largest zoom (every line length tried, shelf + parking included), else at
      `wrapBudgetFor(gridWidth)`. A shot's inputs block AND its finishing tail are each at most `WALL_MAX_DEEP`
      cards deep, then the next sub-column beside it (cable order kept); a line of columns is as tall as its own
      tallest column. Only positions move — never cables, takes or the timeline. Identity is node id.
   ONE layout, no presets (owner 2026-11-13: "it's one kind of organization, just different directions").
   The only choice is the DIRECTION: `inputsAbove` (▲ default) or below (▼); finishing goes on the other side.
   ═══════════════════════════════════════════════════════════════ */

/** The node type that is a SHOT (picture or sound) — one wall column each. */
export const WALL_SHOT_TYPE = 'segmentNode';
/** The node type that goes on the TOP SHELF (= `BIBLE_NODE_TYPE`; a test pins the two equal). */
export const WALL_SHELF_TYPE = 'bibleNode';
/** Node types Arrange leaves where they are: a group frame is occupied space (its cards stay too). */
export const ARRANGE_STAYS: ReadonlySet<string> = new Set(['groupNode']);
/** A column's inputs block and its finishing tail are each at most this many cards deep, then wrap beside. */
export const WALL_MAX_DEEP = 3;

export interface WallCard {
    id: string;
    type?: string;
    /** measured size; falls back to the opts' cardW/cardH */
    w?: number;
    h?: number;
    /** Story Bible order for shelf cards; parking order for the rest (lower first). */
    order?: number;
}
export interface WallEdge { source: string; target: string }
export interface WallOpts {
    cardW: number;
    cardH: number;
    gapX: number;
    gapY: number;
    inputsAbove?: boolean;
    /** visible canvas width (flow px) — the px wrap when there is no pane shape */
    gridWidth?: number;
    /** the pane's width:height — lines of columns wrap so the wall follows it */
    paneAspect?: number;
}
export interface WallResult {
    pos: Map<string, { x: number; y: number }>;
    shelf: string[];
    columns: { shot: string; inputs: string[]; finishing: string[] }[];
    parked: string[];
    maxX: number;
    maxY: number;
}

/** A band = cards placed relative to its own top-left, with its box. */
interface Band { cards: { id: string; x: number; y: number }[]; w: number; h: number }

export function planWall(cards: ReadonlyArray<WallCard>, edges: ReadonlyArray<WallEdge>, shotOrder: ReadonlyArray<string>, o: WallOpts): WallResult {
    const inputsAbove = o.inputsAbove ?? true;
    const byId = new Map(cards.map(c => [c.id, c]));
    const W = (id: string) => { const w = byId.get(id)?.w; return w && w > 0 ? w : o.cardW; };
    const H = (id: string) => { const h = byId.get(id)?.h; return h && h > 0 ? h : o.cardH; };
    const idx = new Map(cards.map((c, i) => [c.id, i]));
    const byOrder = (a: string, b: string) =>
        ((byId.get(a)?.order ?? Number.MAX_SAFE_INTEGER) - (byId.get(b)?.order ?? Number.MAX_SAFE_INTEGER)) || (idx.get(a)! - idx.get(b)!);

    const shelf = cards.filter(c => c.type === WALL_SHELF_TYPE).map(c => c.id).sort(byOrder);
    const shotSet = new Set(cards.filter(c => c.type === WALL_SHOT_TYPE).map(c => c.id));
    const shots = [...shotOrder.filter(id => shotSet.has(id)), ...[...shotSet].filter(id => !shotOrder.includes(id))];

    // ── who belongs to which shot: walk the cables, first shot in cut order wins ──
    const into = new Map<string, string[]>(), outOf = new Map<string, string[]>();
    for (const e of edges) {
        if (!byId.has(e.source) || !byId.has(e.target) || e.source === e.target) continue;
        (into.get(e.target) ?? into.set(e.target, []).get(e.target)!).push(e.source);
        (outOf.get(e.source) ?? outOf.set(e.source, []).get(e.source)!).push(e.target);
    }
    const claimed = new Set<string>([...shelf, ...shots]);
    for (const c of cards) if (c.type && ARRANGE_STAYS.has(c.type)) claimed.add(c.id);
    const walk = (from: string, next: Map<string, string[]>): string[] => {
        const got: string[] = [];
        const queue = [from];
        while (queue.length) {
            for (const n of next.get(queue.shift()!) ?? []) {
                if (claimed.has(n)) continue;
                claimed.add(n); got.push(n); queue.push(n);
            }
        }
        return got;
    };
    const columns = shots.map(shot => ({ shot, inputs: walk(shot, into), finishing: walk(shot, outOf) }));
    const parked = cards.filter(c => !claimed.has(c.id)).map(c => c.id).sort(byOrder);

    const flat = (ids: string[]): Band => {
        let x = 0;
        const out = ids.map(id => { const c = { id, x, y: 0 }; x += W(id) + o.gapX; return c; });
        return { cards: out, w: Math.max(0, x - o.gapX), h: Math.max(0, ...ids.map(H)) };
    };
    /** Rows stacked at most `WALL_MAX_DEEP` deep, then the next sub-column to the right — reading
     *  order kept top→bottom, left→right (live 2026-11-13: a 15-card finishing tail made one 7 000 px column). */
    const deepWrap = (rows: Band[]): Band => {
        const out: Band['cards'] = [];
        let left = 0, h = 0;
        for (let i = 0; i < rows.length; i += WALL_MAX_DEEP) {
            const sub = rows.slice(i, i + WALL_MAX_DEEP);
            const w = Math.max(...sub.map(r => r.w));
            let y = 0;
            for (const r of sub) { for (const c of r.cards) out.push({ id: c.id, x: left + c.x + (w - r.w) / 2, y: y + c.y }); y += r.h + o.gapY; }
            h = Math.max(h, y - o.gapY);
            left += w + o.gapX;
        }
        return { cards: out, w: Math.max(0, left - o.gapX), h };
    };
    const one = (id: string): Band => ({ cards: [{ id, x: 0, y: 0 }], w: W(id), h: H(id) });

    // A column = its inputs side bands (nearest the shot first), the shot, its finishing bands.
    type Col = { near: Band[]; far: Band[]; shot: Band; w: number };
    const cols: Col[] = columns.map(c => {
        // inputs and finishing wrap the SAME way: ≤ WALL_MAX_DEEP deep, then the next sub-column beside it
        const ins = c.inputs.length ? [deepWrap(c.inputs.map(one))] : [];
        const fin = c.finishing.length ? [deepWrap(c.finishing.map(one))] : [];
        // `near` = the side ABOVE the shot, `far` = below — nearest to the shot first on both
        const up = inputsAbove ? ins : fin, down = inputsAbove ? fin : ins;
        const shot = one(c.shot);
        return { near: up, far: down, shot, w: Math.max(shot.w, ...up.map(b => b.w), ...down.map(b => b.w)) };
    });
    const sideH = (bands: Band[]) => bands.reduce((t, b) => t + b.h + o.gapY, 0);

    const budget = wrapBudgetFor(o.gridWidth);
    /** Lay the board out with `perLine` columns per line (0 = wrap at the px budget). */
    const layout = (perLine: number) => {
        const lines: Col[][] = [];
        let lineW = 0;
        for (const c of cols) {
            const cur = lines[lines.length - 1];
            const full = !cur || (perLine > 0 ? cur.length >= perLine : lineW + o.gapX + c.w > budget);
            if (full) { lines.push([c]); lineW = c.w; } else { cur.push(c); lineW += o.gapX + c.w; }
        }
        const wallW = Math.max(0, ...lines.map(l => l.reduce((t, c) => t + c.w, 0) + o.gapX * (l.length - 1)));
        const pageW = Math.max(perLine > 0 ? 0 : budget, wallW, ...cards.map(c => W(c.id)));
        const pos = new Map<string, { x: number; y: number }>();
        let maxX = 0, maxY = 0;
        const put = (b: Band, left: number, top: number) => {
            for (const c of b.cards) {
                const p = { x: left + c.x, y: top + c.y };
                pos.set(c.id, p);
                maxX = Math.max(maxX, p.x + W(c.id));
                maxY = Math.max(maxY, p.y + H(c.id));
            }
        };
        /** Wrapped rows of single cards from (0, top), at most `pageW` wide. Returns the bottom. */
        const page = (ids: string[], top: number): number => {
            let y = top;
            for (const row of wrapParkedIds(ids, W, pageW, o.gapX)) {
                put(flat(row), 0, y);
                y += Math.max(...row.map(H)) + o.gapY;
            }
            return y;
        };
        // 1. the shelf, 2. the wall, 3. parking — top to bottom. A line is as tall as ITS OWN tallest column.
        let y = page(shelf, 0);
        for (const line of lines) {
            const upH = Math.max(0, ...line.map(c => sideH(c.near)));
            const shotTop = y + upH;
            const shotH = Math.max(...line.map(c => c.shot.h));
            let x = 0;
            let bottom = shotTop + shotH;
            for (const c of line) {
                const centre = (b: Band) => x + (c.w - b.w) / 2;
                put(c.shot, centre(c.shot), shotTop);
                let t = shotTop;
                for (const b of c.near) { t -= o.gapY + b.h; put(b, centre(b), t); }
                t = shotTop + shotH;
                for (const b of c.far) { put(b, centre(b), t + o.gapY); t += o.gapY + b.h; }
                bottom = Math.max(bottom, t);
                x += c.w + o.gapX;
            }
            y = bottom + o.gapY;
        }
        page(parked, y);
        return { pos, maxX, maxY };
    };

    // ── lines of columns: with a pane shape, the columns-per-line whose WHOLE board (shelf + wall +
    // parking) fits the pane at the largest zoom; else wrap at the px budget ──
    const aspect = o.paneAspect ?? 0;
    let best = layout(0);
    if (aspect > 0 && Number.isFinite(aspect) && cols.length) {
        // ponytail: tries every line length — O(shots²) cards placed, fine for a few hundred shots
        const score = (r: { maxX: number; maxY: number }) => Math.min(aspect / Math.max(1, r.maxX), 1 / Math.max(1, r.maxY));
        best = layout(1);
        for (let k = 2; k <= cols.length; k++) { const r = layout(k); if (score(r) > score(best)) best = r; }
    }
    const { pos, maxX, maxY } = best;
    return { pos, shelf, columns, parked, maxX, maxY };
}

/**
 * The viewport that frames `bounds` CENTRED in a `vw`×`vh` pane at `fitZoomFor`'s zoom (round 2,
 * 2026-11-13: the fit added FIT_PADDING × pane on top of a centred board — padding counted twice — so
 * after Arrange the wall sat at the far right with empty space on the left). Pure.
 */
export function fitViewportFor(bounds: Bounds | null, vw: number, vh: number, maxZoom?: number): Viewport | null {
    const zoom = fitZoomFor(bounds, vw, vh, maxZoom);
    if (!bounds || zoom === null) return null;
    const cx = (bounds.minX + bounds.maxX) / 2, cy = (bounds.minY + bounds.maxY) / 2;
    return { x: vw / 2 - cx * zoom, y: vh / 2 - cy * zoom, zoom };
}

/**
 * Every card's size for Arrange (round 2, 2026-11-13): its REAL measured size; a card never rendered
 * (off-screen — the canvas runs `onlyRenderVisibleElements`) takes the biggest real size of its OWN
 * kind on the board; only a kind with nothing measured takes `fallback`. Live finding: every unmeasured
 * card got ONE fallback height → a fixed 480 px pitch, and 668 px pictures overlapped the card below.
 */
export function sizesByKind(
    cards: ReadonlyArray<{ id: string; type?: string; w?: number; h?: number }>,
    fallback: { w: number; h: number },
): Map<string, { w: number; h: number }> {
    const kind = new Map<string, { w: number; h: number }>();
    for (const c of cards) {
        if (!(c.w! > 0 && c.h! > 0)) continue;
        const k = kind.get(c.type ?? '') ?? { w: 0, h: 0 };
        kind.set(c.type ?? '', { w: Math.max(k.w, c.w!), h: Math.max(k.h, c.h!) });
    }
    return new Map(cards.map(c => [c.id, c.w! > 0 && c.h! > 0 ? { w: c.w!, h: c.h! } : kind.get(c.type ?? '') ?? fallback]));
}
