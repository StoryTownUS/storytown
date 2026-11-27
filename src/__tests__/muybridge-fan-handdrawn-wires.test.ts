// t_65b3e1a8 — Fan #3. Fan #2 (t_36753f91) fixed the overlaps but live on Margaux the feeder
// pictures did NOT move: they stayed interleaved in the storyboard shot-N row (y 494–522) while
// their segments sat at y 1358 — 860px below, no arc.
//
// ROOT CAUSE (Axon's read, VERIFIED here): the picture wires the USER drew BY HAND carry generic
// edge ids (`edge-1792821300900-6c1h`) instead of `edge-picwire-…`, AND their `sourceHandle` is
// NULL (the picwire edges the code itself creates carry `sourceHandle: 'image-out'`). The arrange
// path gated every picture wire on `e.sourceHandle === 'image-out'` (and on the picwire id), so
// hand-drawn feeders were invisible: `feedsSomething` / stillsForSegment never saw them and the
// pictures were left in place as "loose".
//
// THE FIX: a feeder is ANY edge whose SOURCE is a picture node and whose TARGET is a segment node,
// decided by NODE TYPE + `isPictureHandle(targetHandle)` — never by the edge id, never by
// `sourceHandle`. ONE reader (`feederEdges`) is shared by Fan / Row / Stack / the feedsSomething
// test. This file is the oracle: it loads the REAL live canvas dump and runs the same plan the
// Arrange button runs.
import { describe, it, expect } from 'vitest';
import { feederEdges, fedSegmentIds, isPictureFeeder } from '@/components/vpb/muybridge-wiring';
import { planRowLayout, type RowCard } from '@/components/vpb/muybridge-row-layout';
import type { Edge } from '@xyflow/react';
import live from './fixtures/muybridge-fan-margaux-live.json';

/* ── the real canvas, as the Arrange handler sees it ──────────────────────────────────────── */

type LiveNode = { id: string; type: string; x: number; y: number; w: number; h: number };
type LiveEdge = { id: string; source: string; target: string; sourceHandle: string | null; targetHandle: string | null };

const nodes = (live as { nodes: LiveNode[] }).nodes;
const rawEdges = (live as { edges: LiveEdge[] }).edges;

const nodeById = new Map(nodes.map(n => [n.id, n]));
const isPictureNode = (id: string) => {
    const n = nodeById.get(id);
    return !!n && (n.type === 'importNode' || n.type === 'cardNode' || n.type === 'shotCard');
};
const isSegmentNode = (id: string) => nodeById.get(id)?.type === 'segmentNode';

/** The edges as React Flow hands them to the arrange handler (runtime ids stripped). */
const edges: Edge[] = rawEdges.map(e => ({
    id: e.id, source: e.source, target: e.target,
    sourceHandle: e.sourceHandle ?? undefined,
    targetHandle: e.targetHandle ?? undefined,
}));

/* ── the single reader: hand-drawn wires ARE feeders ─────────────────────────────────────── */

describe('feeder reader counts hand-drawn picture wires (t_65b3e1a8)', () => {
    const feeders = feederEdges(edges, isPictureNode, isSegmentNode);

    it('ends A. every feeder is a picture→segment edge with a picture handle on the target', () => {
        expect(feeders.length).toBeGreaterThan(0);
        for (const e of feeders) {
            expect(isPictureNode(e.source)).toBe(true);
            expect(isSegmentNode(e.target)).toBe(true);
            expect(isPictureFeeder(e, isPictureNode, isSegmentNode)).toBe(true);
        }
    });

    it('ends B. the hand-drawn wires (generic id + NULL sourceHandle) are counted', () => {
        const handDrawn = rawEdges.filter(e =>
            /^edge-\d+-[a-z0-9]+$/.test(e.id) && e.sourceHandle === null);
        expect(handDrawn.length).toBe(5);                       // the real canvas has five of them
        const got = new Set(feeders.map(e => e.id));
        for (const e of handDrawn) expect(got.has(e.id)).toBe(true);
    });

    it('ends C. the legacy picwire wire (last handle) is counted too — same reader', () => {
        expect(feeders.some(e => e.id === 'edge-picwire-seg-mvkecthl-dtdbgs-last-1792770648108')).toBe(true);
    });

    it('ends D. sequence wires are NOT feeders (card shot-N → segment)', () => {
        expect(feeders.some(e => e.id.startsWith('edge-seq-'))).toBe(false);
    });

    it('ends E. every segment that a hand-drawn wire points at is recognised as fed', () => {
        const fed = fedSegmentIds(edges, isPictureNode);
        expect(fed.has('segment-seg-mvkecthl-sf2q60')).toBe(true);
        expect(fed.has('segment-seg-mvkecthl-53kmvi')).toBe(true);
        expect(fed.has('segment-seg-mvkecthl-qz4cb7')).toBe(true);
        expect(fed.has('segment-seg-mvkecthl-wn9oqx')).toBe(true);
        expect(fed.has('segment-seg-mvllt5b5-lkpl0x')).toBe(true);
        expect(fed.has('segment-seg-mvkecthl-dtdbgs')).toBe(true);
    });
});

/* ── the same plan the Arrange button runs, on the real dump ─────────────────────────────── */

const o = { cardW: 480, cardH: 380, gapX: 120, gapY: 140 };
const fan = { ...o, orientation: 'fan' as const };
/** The storyboard shot-N row's live y band (Arrange leaves it where the user put it). */
const STORYBOARD_Y = 480;
const opts = { ...fan, storyboardY: STORYBOARD_Y };

type Placed = { id: string; x: number; y: number; w: number; h: number };

const rects = (cards: RowCard[], pos: Map<string, { x: number; y: number }>): Placed[] =>
    cards.filter(c => pos.has(c.id)).map(c => ({
        id: c.id, x: pos.get(c.id)!.x, y: pos.get(c.id)!.y,
        w: c.w && c.w > 0 ? c.w : o.cardW,
        h: c.h && c.h > 0 ? c.h : o.cardH,
    }));

const overlaps = (rs: Placed[]): string[] => {
    const hits: string[] = [];
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
        const A = rs[i], B = rs[j];
        if (A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.h && B.y < A.y + A.h)
            hits.push(`${A.id}×${B.id}`);
    }
    return hits;
};

/** Build the RowCards exactly as the arrange handler does: pictures are identified as feeders by
 *  the ONE reader, and each feeder's picture rides its own segment (head = feedsFromPicture). */
function rowCardsFromLive(): RowCard[] {
    const feeders = feederEdges(edges, isPictureNode, isSegmentNode);
    const heads = new Map<string, string>();                // segment → first feeder picture
    const stillsFor = new Map<string, string[]>();          // segment → the rest
    for (const e of feeders) {
        if (!heads.has(e.target)) { heads.set(e.target, e.source); continue; }
        const arr = stillsFor.get(e.target) ?? [];
        if (!arr.includes(e.source)) arr.push(e.source);
        stillsFor.set(e.target, arr);
    }

    const cards: RowCard[] = [];
    let i = 0;
    for (const n of nodes) {
        if (n.type === 'segmentNode') {
            cards.push({
                id: n.id, kind: 'segment',
                start: 1 + i++,
                feedsFromPicture: heads.get(n.id),
                stills: stillsFor.get(n.id),
            });
        }
    }
    // Every picture lands in the storyboard band unless it is a feeder (then planRowLayout lifts it).
    let order = 0;
    for (const n of nodes) {
        if (n.type !== 'segmentNode')
            cards.push({ id: n.id, kind: 'picture', start: Infinity, order: order++, w: n.w, h: n.h });
    }
    return cards;
}

describe('Arrange → Fan on the REAL Margaux dump, hand-drawn feeders (t_65b3e1a8)', () => {
    const cards = rowCardsFromLive();
    const { pos } = planRowLayout(cards, opts);
    const feeders = feederEdges(edges, isPictureNode, isSegmentNode);
    const feederIds = [...new Set(feeders.map(e => e.source))];
    const segmentIds = nodes.filter(n => n.type === 'segmentNode').map(n => n.id);
    const shotIds = nodes.filter(n => n.type === 'cardNode').map(n => n.id);

    it('0. places every card (nothing dropped)', () => {
        for (const c of cards) expect(pos.has(c.id)).toBe(true);
    });

    it('1. every feeder sits ABOVE its own segment (the 860px gap is closed)', () => {
        for (const e of feeders) {
            const feeder = pos.get(e.source)!, seg = pos.get(e.target)!;
            expect(feeder.y).toBeLessThan(seg.y);
        }
    });

    it('1b. NO feeder is left in the storyboard shot-N row’s y band', () => {
        const bandBottom = Math.max(...shotIds.map(id => pos.get(id)!.y + o.cardH));
        const trespassers = feederIds.filter(id => {
            const p = pos.get(id)!;
            return p.y < bandBottom && STORYBOARD_Y < p.y + o.cardH;
        });
        expect(trespassers).toEqual([]);
    });

    it('1c. the feeders sit BELOW the whole storyboard band', () => {
        const bandBottom = Math.max(...shotIds.map(id => pos.get(id)!.y + o.cardH));
        for (const id of feederIds) expect(pos.get(id)!.y).toBeGreaterThanOrEqual(bandBottom);
    });

    it('2. the feeders ride a soft ARC: the middle is highest, outer pair symmetric', () => {
        // group feeders per segment, in x order
        for (const seg of segmentIds) {
            const ids = feeders.filter(e => e.target === seg).map(e => e.source);
            if (ids.length < 3) continue;                   // an arc needs ≥3
            const ys = ids.map(id => pos.get(id)!.y);
            const mid = ys[1];
            expect(mid).toBeLessThanOrEqual(ys[0]);
            expect(mid).toBeLessThanOrEqual(ys[2]);
            expect(ys[0]).toBeCloseTo(ys[2], 6);
        }
    });

    it('3. ZERO overlaps across the WHOLE canvas (the storyboard shot-N row included)', () => {
        expect(overlaps(rects(cards, pos))).toEqual([]);
    });

    it('4. the storyboard shot-N row is untouched: same y band, one flat row left→right', () => {
        const ys = shotIds.map(id => pos.get(id)!);
        for (const p of ys) expect(p.y).toBe(STORYBOARD_Y);
        const xs = shotIds.map(id => pos.get(id)!.x);
        expect(xs).toEqual([...xs].sort((a, b) => a - b));
    });

    it('5. segments all sit BELOW the storyboard band (nothing interleaved)', () => {
        const bandBottom = Math.max(...shotIds.map(id => pos.get(id)!.y + o.cardH));
        for (const id of segmentIds) expect(pos.get(id)!.y).toBeGreaterThanOrEqual(bandBottom);
    });
});
