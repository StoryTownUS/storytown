// t_870cf5ae — the two acceptance tests the owner asked for, kept in ONE small file so the
// rule and its oracle live side by side:
//
//  1. LEGACY PICTURE WIRES → the ONE "Pictures" input. Before the tidy-up a shot card had five
//     labelled top dots (first / last / more …); a project saved back then carries wires on those
//     old ids. The reader must still scoop EVERY picture wire into ONE ordered list, live port
//     `pictures` first, legacy ids after, and identity is the resolved picture KEY (a durable
//     MediaKey or a node-derived id) — never the array position. See `resolvePictureWires` /
//     `orderedPictureEdges` in muybridge-wiring.ts (the pure core `readShotPicturesNow` delegates to).
//
//  2. FAN has ZERO OVERLAPPING RECTS. The layout declares each card's REAL measured size (w/h),
//     so a tall 3:4 still and a wide 16:9 video must never draw over one another. The oracle below
//     checks every PAIR of placed rects (not just neighbours) with each card's own measured box.
import { describe, it, expect } from 'vitest';
import {
    resolvePictureWires, orderedPictureEdges, isPictureHandle, PICTURE_HANDLES,
    migratePictureHandle, migratePictureHandles, LIVE_PICTURE_HANDLE,
} from '@/components/vpb/muybridge-wiring';
import {
    planRowLayout, FAN_MIN_GAP, type RowCard,
} from '@/components/vpb/muybridge-row-layout';

/* ─────────────────────────────────────────────────────────────────────────────
 * 1. Legacy first / last / more edges map to the ONE Pictures input
 * ────────────────────────────────────────────────────────────────────────────*/
describe('legacy picture wires map to the ONE Pictures input (t_870cf5ae)', () => {
    const w = (handle: string | null, key: string | null) => ({ handle, key });

    it('knows every handle that counts as a picture wire', () => {
        for (const h of ['pictures', 'first', 'last', 'more'])
            expect(isPictureHandle(h)).toBe(true);
        for (const h of ['prompt', 'chain-in', 'chain-out', 'sequence-in', null, undefined, ''])
            expect(isPictureHandle(h as string | null | undefined)).toBe(false);
        // the live port leads the order — a fresh wire always sorts ahead of old leftovers
        expect([...PICTURE_HANDLES]).toContain('pictures');
    });

    it('reads a saved first/last/more edge into the one list, keeping their order', () => {
        // A project wired BEFORE the tidy-up: three pictures on the three old dots. No wire ever
        // touches the live `pictures` port. All three must still surface, in the saved order.
        const wires = [w('first', 'pic-a'), w('last', 'pic-c'), w('more', 'pic-b')];
        expect(resolvePictureWires(wires)).toEqual(['pic-a', 'pic-c', 'pic-b']);
    });

    it('puts the live Pictures port FIRST, then the legacy leftovers in their saved order', () => {
        const wires = [w('more', 'legacy-b'), w('pictures', 'live-1'), w('first', 'legacy-a')];
        expect(resolvePictureWires(wires)).toEqual(['live-1', 'legacy-a', 'legacy-b']);
    });

    it('dedupes by picture KEY (identity), never by position — the same picture twice is one', () => {
        // The exact same durable MediaKey wired onto two different handles used to double-count and
        // shove "add a picture" into the wrong slot. It must collapse to a single entry, first wins.
        const wires = [w('pictures', 'pic-a'), w('first', 'pic-a'), w('last', 'pic-a')];
        expect(resolvePictureWires(wires)).toEqual(['pic-a']);
    });

    it('ignores a wire with no resolvable key (a blob: URL is never a picture identity)', () => {
        const wires = [w('first', 'blob:should-not-survive'), w('pictures', 'pic-real')];
        // resolvePictureWires only drops the falsy key; the blob rule lives in pictureKeyOfNode,
        // so here we pin that a null/empty key is skipped and a real key survives.
        expect(resolvePictureWires([w('first', null), w('pictures', 'pic-real')])).toEqual(['pic-real']);
        expect(resolvePictureWires([])).toEqual([]);
    });

    it('orderedPictureEdges (the EDGE reader) agrees with the KEY reader on the order', () => {
        // The shot-info pass orders EDGES (not keys); the back face orders KEYS. Both must agree,
        // or the first/last shown inside the card drifts from the picture the wires actually name.
        const edges = [
            { targetHandle: 'more' as string | null, key: 'pic-b' },
            { targetHandle: 'pictures' as string | null, key: 'live-1' },
            { targetHandle: 'first' as string | null, key: 'pic-a' },
            { targetHandle: 'prompt' as string | null, key: 'not-a-picture' },
        ];
        const byEdges = orderedPictureEdges(edges).map(e => e.key);
        const byKeys = resolvePictureWires(edges.map(e => ({ handle: e.targetHandle, key: e.key })));
        expect(byEdges).toEqual(['live-1', 'pic-a', 'pic-b']);     // prompt wire excluded
        // Same membership + same order (the edge reader keeps one entry per edge; here keys are
        // unique so the two lists match exactly).
        expect(byEdges).toEqual(byKeys);
    });
});

/* ─────────────────────────────────────────────────────────────────────────────
 * 1b. t_b84138da — MIGRATE a saved legacy wire onto the ONE `pictures` input
 * ────────────────────────────────────────────────────────────────────────────*/
describe('legacy first/last/more wires migrate onto the ONE Pictures input (t_b84138da)', () => {
    it('rewrites the targetHandle to `pictures` and keeps the old role as data.frame', () => {
        const edge = { id: 'e1', source: 'shot-0', target: 'segment-1', sourceHandle: 'image-out', targetHandle: 'last' };
        const out = migratePictureHandle(edge);
        expect(out.targetHandle).toBe(LIVE_PICTURE_HANDLE);
        expect(out.data).toEqual({ frame: 'last' });
        // identity is untouched — only the port + role move
        expect(out.id).toBe('e1');
        expect(out.source).toBe('shot-0');
        expect(out.target).toBe('segment-1');
    });

    it('an explicit data.frame WINS over the port the old dot implied', () => {
        const edge = { targetHandle: 'first', data: { frame: 'custom' } };
        expect(migratePictureHandle(edge).data).toEqual({ frame: 'custom' });
    });

    it('is IDEMPOTENT: an edge already on `pictures` (or a non-picture edge) is untouched', () => {
        const live = { targetHandle: 'pictures' };
        expect(migratePictureHandle(live)).toBe(live);            // same object — a no-op
        const prompt = { targetHandle: 'prompt' };
        expect(migratePictureHandle(prompt)).toBe(prompt);
        // a second pass changes nothing
        const once = migratePictureHandle({ targetHandle: 'more' });
        expect(migratePictureHandle(once)).toEqual(once);
    });

    it('migratePictureHandles runs the whole saved list, leaving other wires alone', () => {
        const list = [
            { id: 'a', targetHandle: 'first' },
            { id: 'b', targetHandle: 'prompt' },
            { id: 'c', targetHandle: 'more' },
        ];
        const out = migratePictureHandles(list);
        expect(out.map(e => e.targetHandle)).toEqual(['pictures', 'prompt', 'pictures']);
        expect(out.map(e => e.id)).toEqual(['a', 'b', 'c']);      // order preserved
    });

    it('migrating several legacy wires SURVIVES the single-consumer cardinality rule', () => {
        // `first`/`last` are single-consumer slots: a pre-migration project with several picture
        // wires would be pruned to one. After migration they all share `pictures` (multi-consumer)
        // and all survive — this is WHY the migration runs before the cardinality pass.
        const legacy = [
            { id: 'w1', targetHandle: 'first' },
            { id: 'w2', targetHandle: 'last' },
            { id: 'w3', targetHandle: 'more' },
        ];
        const migrated = migratePictureHandles(legacy);
        expect(migrated.every(e => e.targetHandle === 'pictures')).toBe(true);
        expect(migrated).toHaveLength(3);
    });
});

/* ─────────────────────────────────────────────────────────────────────────────
 * 2. FAN has zero overlapping rects (measured sizes)
 * ────────────────────────────────────────────────────────────────────────────*/
type Rect = { x: number; y: number; w: number; h: number; id: string };

/** Every pair of placed cards, each with its OWN measured box; return the overlapping pairs. */
function overlappingPairs(rects: Rect[]): string[] {
    const bad: string[] = [];
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const A = rects[i], B = rects[j];
        const hit = A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.h && B.y < A.y + A.h;
        if (hit) bad.push(`${A.id}×${B.id}`);
    }
    return bad;
}

const o = { cardW: 480, cardH: 380, gapX: 120, gapY: 140 };
const fan = { ...o, orientation: 'fan' as const };

/** Build the placed rects from a layout result, using each card's REAL w/h (fallback to o). */
function rectsOf(cards: RowCard[], pos: Map<string, { x: number; y: number }>): Rect[] {
    return cards.filter(c => pos.has(c.id)).map(c => ({
        id: c.id, x: pos.get(c.id)!.x, y: pos.get(c.id)!.y,
        w: c.w && c.w > 0 ? c.w : o.cardW,
        h: c.h && c.h > 0 ? c.h : o.cardH,
    }));
}

const pic = (id: string, order = 0): RowCard => ({ id, kind: 'picture', start: Infinity, order });
const vid = (id: string, start: number, feeds: string, w?: number, h?: number): RowCard =>
    ({ id, kind: 'segment', start, feedsFromPicture: feeds, w, h });

describe('FAN has zero overlapping rects — measured sizes (t_870cf5ae)', () => {
    it('a tall 3:4 still + a wide 16:9 video under one picture: no pair overlaps', () => {
        // The owner's bug, verbatim: "tall 3:4 + wide cards piled". Real measured sizes declared.
        const cards: RowCard[] = [
            pic('p1'),
            vid('v-tall', 10, 'p1', 520, 900),   // a tall 3:4-ish still/portrait video
            vid('v-wide', 20, 'p1', 960, 300),   // a wide 16:9 video
        ];
        const { pos } = planRowLayout(cards, fan);
        expect(overlappingPairs(rectsOf(cards, pos))).toEqual([]);
        // …and the two boxes still keep at least the owner's floor between them horizontally
        const A = pos.get('v-tall')!, B = pos.get('v-wide')!;
        const [left, right] = A.x <= B.x ? [A, B] : [B, A];
        const leftW = A.x <= B.x ? 520 : 960;
        expect(right.x - (left.x + leftW)).toBeGreaterThanOrEqual(FAN_MIN_GAP - 1e-6);
    });

    it('a whole fan of MIXED sizes (5 neighbours) declares zero overlapping pairs', () => {
        const cards: RowCard[] = [
            pic('p1'),
            vid('v1', 10, 'p1', 260, 700),
            vid('v2', 20, 'p1', 900, 300),
            vid('v3', 30, 'p1', 480, 480),
            vid('v4', 40, 'p1', 1024, 200),
            vid('v5', 50, 'p1', 200, 860),
        ];
        const { pos } = planRowLayout(cards, fan);
        expect(overlappingPairs(rectsOf(cards, pos))).toEqual([]);
        // nothing dropped
        for (const c of cards) expect(pos.has(c.id)).toBe(true);
    });

    it('a big still and a small still in the same column: no overlap between their rects', () => {
        // A segment with `stills` hanging in its own column — Fan swings them on the same arc.
        const cards: RowCard[] = [
            pic('p1'),
            { ...vid('v1', 10, 'p1', 520, 900), stills: ['s-big', 's-small'] },
            { id: 's-big', kind: 'picture', start: Infinity, order: 0, w: 900, h: 320 },
            { id: 's-small', kind: 'picture', start: Infinity, order: 1, w: 200, h: 700 },
        ];
        const { pos } = planRowLayout(cards, fan);
        expect(overlappingPairs(rectsOf(cards, pos))).toEqual([]);
    });

    /* ── t_b84138da — the owner's Fan rule, stated by Axon ─────────────────────────────
       "Fan clearly shows the top feeding the bottom": a shot with 3 picture wires
       (`picwire-<seg>-first/last/more`, i.e. 3 pictures feeding ONE shot) must show ALL
       THREE feeders ABOVE the shot, spread symmetric about the shot's centre, and NOTHING
       on the canvas may overlap. This is the exact acceptance case for t_b84138da. */
    it('a shot + 3 picwire feeders: all feeders ABOVE the shot, symmetric, zero overlaps', () => {
        // The graph hands a shot its feeders as `feedsFromPicture` (head) + `stills` (the rest).
        const cards: RowCard[] = [
            { id: 'shot-s', kind: 'segment', start: 10, feedsFromPicture: 'feed-0', stills: ['feed-1', 'feed-2'] },
            { id: 'feed-0', kind: 'picture', start: Infinity, order: 0 },
            { id: 'feed-1', kind: 'picture', start: Infinity, order: 1 },
            { id: 'feed-2', kind: 'picture', start: Infinity, order: 2 },
        ];
        const { pos } = planRowLayout(cards, fan);
        const shot = pos.get('shot-s')!;
        const feeders = ['feed-0', 'feed-1', 'feed-2'].map(id => pos.get(id)!);

        // 1. EVERY feeder is strictly ABOVE the shot (y < shot y) — the owner's "top feeds bottom".
        for (const f of feeders) expect(f.y).toBeLessThan(shot.y);

        // 2. Their x is spread SYMMETRIC about the shot's centre line.
        const shotCentre = shot.x + o.cardW / 2;
        const centres = feeders.map(f => f.x + o.cardW / 2).sort((a, b) => a - b);
        expect(centres[0] - shotCentre).toBeCloseTo(shotCentre - centres[2], 6);   // outer pair mirrors
        expect(centres[1]).toBeCloseTo(shotCentre, 6);                              // middle is centred

        // 3. ZERO rect overlaps across the WHOLE canvas (every card's own measured box).
        expect(overlappingPairs(rectsOf(cards, pos))).toEqual([]);
    });

    /* t_b84138da — the owner's live FAIL: two block footprints drawn over each other because a
       block was sized as a fixed `2·cardW`. Here a 3-card fan (wider than 2·cardW) sits beside a
       second block; if the first block did NOT reserve its REAL footprint, the second block's cards
       would land inside the first fan. Guarded across the WHOLE canvas. */
    it('a WIDE fan beside another block reserves its real footprint (no cross-block overlap)', () => {
        const cards: RowCard[] = [
            { id: 's0', kind: 'segment', start: 0, feedsFromPicture: 'p0', stills: ['f1', 'f2'] },
            { id: 's1', kind: 'segment', start: 1, feedsFromPicture: 'p1' },
            { id: 'p0', kind: 'picture', start: Infinity, order: 0 },
            { id: 'p1', kind: 'picture', start: Infinity, order: 1 },
            { id: 'f1', kind: 'picture', start: Infinity, order: 2 },
            { id: 'f2', kind: 'picture', start: Infinity, order: 3 },
        ];
        for (const ori of ['row', 'stack', 'fan'] as const) {
            const { pos } = planRowLayout(cards, { ...o, orientation: ori });
            expect(overlappingPairs(rectsOf(cards, pos))).toEqual([]);
        }
    });

    it('a TALL feeder clears the shot below it (measured heights, not a nominal cardH)', () => {
        // A 3:4 still is TALLER than the nominal card box; the shot row must clear it.
        const tall = 640;
        const cards: RowCard[] = [
            { id: 'shot', kind: 'segment', start: 10, feedsFromPicture: 'pic', stills: ['tall-still'] },
            { id: 'pic', kind: 'picture', start: Infinity, order: 0 },
            { id: 'tall-still', kind: 'picture', start: Infinity, order: 1, w: 380, h: tall },
        ];
        const { pos } = planRowLayout(cards, o);
        const shot = pos.get('shot')!;
        const tallStill = pos.get('tall-still')!;
        // the tall still's FOOT sits above the shot's top (no draw-over)
        expect(tallStill.y + tall).toBeLessThanOrEqual(shot.y);
    });

    it('two fans never overlap each other either (measured across the whole canvas)', () => {
        const cards: RowCard[] = [
            pic('p1'), pic('p2'),
            vid('a1', 10, 'p1', 900, 300), vid('a2', 20, 'p1', 260, 700),
            vid('b1', 30, 'p2', 480, 480), vid('b2', 40, 'p2', 1024, 200),
        ];
        const { pos } = planRowLayout(cards, fan);
        expect(overlappingPairs(rectsOf(cards, pos))).toEqual([]);
        // p1's fan still sits left of p2's, blocks in id order
        expect(pos.get('p1')!.x).toBeLessThan(pos.get('p2')!.x);
    });
});
