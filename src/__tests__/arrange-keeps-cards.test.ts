/**
 * t_224477c2 — Arrange ONLY moves cards: the same card ids before and after, always.
 *
 * The live bug: on the FIRST Arrange after opening Muybridge, 10 storyboard shot cards
 * (`shot-8` … `shot-17`) vanished from the canvas. The root cause was in the assemble step of
 * `handleAutoLayout` (MuybridgeNodeGraph.tsx): the final `return` rebuilt the node list from
 * five whitelisted buckets, and a LOOSE PICTURE — a `shot-N` card wired to nothing, which the
 * row plan deliberately leaves where the user put it — belonged to none of them. `arrangedRow`
 * excluded it (via `loosePicIds`) and the derived pass excluded every cardNode/shotCard, so it
 * fell out of the return and was gone.
 *
 * The fix is the pure `assembleArrangedNodes(prev, buckets)` in muybridge-row-layout.ts: every
 * node in `prev` that no bucket claimed is carried through by id. These tests pin that
 * contract without needing React Flow.
 */
import { describe, expect, it } from 'vitest';
import { assembleArrangedNodes } from '@/components/vpb/muybridge-row-layout';

type N = { id: string; type: string; position: { x: number; y: number } };

const n = (id: string, type = 'cardNode', x = 0, y = 0): N => ({ id, type, position: { x, y } });

const idsOf = (nodes: ReadonlyArray<{ id: string }>) => nodes.map(x => x.id).sort();
const uniqueCount = (nodes: ReadonlyArray<{ id: string }>) => new Set(nodes.map(x => x.id)).size;

describe('assembleArrangedNodes — Arrange never drops a card (t_224477c2)', () => {
    it('keeps a loose picture card that no bucket claimed (the live bug)', () => {
        // The canvas as it stood before Arrange: a segment, a wired picture placed by the row
        // plan, and a loose shot card (wired to nothing) that no bucket will ever claim.
        const prev: N[] = [
            n('segment-1', 'segmentNode', 0, 0),
            n('shot-1', 'cardNode', 100, 0),
            n('shot-8', 'cardNode', 900, 400), // loose — must survive
        ];
        const arrangedRow = [
            { ...prev[0], position: { x: 0, y: 0 } }, // placed by the row plan
        ];
        const arrangedDerived: N[] = [];
        const arrangedUnconnected: N[] = [];
        const arrangedStickies: N[] = [];
        const groupNodes: N[] = [];

        const out = assembleArrangedNodes(prev, [
            arrangedRow,
            arrangedDerived,
            arrangedUnconnected,
            arrangedStickies,
            groupNodes,
        ]);

        expect(idsOf(out)).toEqual(['segment-1', 'shot-1', 'shot-8']);
        // The loose card is untouched: same id, same position it had.
        const loose = out.find(x => x.id === 'shot-8')!;
        expect(loose.position).toEqual({ x: 900, y: 400 });
    });

    it('preserves every input id — the exact 69 → 59 failure', () => {
        // 18 storyboard cards: 8 feed a segment (placed by the row plan), 10 are loose.
        // Before the fix the 10 loose ones were dropped: 69 in → 59 out.
        const segments: N[] = [n('segment-1', 'segmentNode')];
        const wired = Array.from({ length: 8 }, (_, i) => n(`shot-${i}`)); // 0..7 — wired
        const loose = Array.from({ length: 10 }, (_, i) => n(`shot-${i + 8}`)); // 8..17 — loose
        const others = Array.from({ length: 41 }, (_, i) => n(`other-${i}`, 'importNode'));
        const prev = [...segments, ...wired, ...loose, ...others];
        expect(prev).toHaveLength(60);

        // Buckets claim only what they place: segments + wired shots arranged, the rest "other".
        const arrangedRow = [...segments, ...wired];
        const arrangedUnconnected = others;

        const out = assembleArrangedNodes(prev, [
            arrangedRow,
            [],
            arrangedUnconnected,
            [],
            [],
        ]);

        expect(out).toHaveLength(prev.length); // nothing vanished
        expect(idsOf(out)).toEqual(idsOf(prev)); // same ids, both ways
        expect(uniqueCount(out)).toBe(out.length); // no duplicates
        for (const id of ['shot-8', 'shot-12', 'shot-17']) {
            expect(out.some(x => x.id === id)).toBe(true);
        }
    });

    it('never mutates or drops from `prev` — union is a superset of prev by id', () => {
        const prev: N[] = [
            n('a', 'segmentNode'),
            n('b', 'cardNode'),
            n('c', 'stickyNote'),
            n('d', 'groupNode'),
            n('e', 'importNode'),
        ];
        const before = JSON.parse(JSON.stringify(prev));

        // The harshest case: the caller hands back EMPTY buckets (a plan that placed nothing).
        const out = assembleArrangedNodes(prev, [[], [], [], [], []]);

        expect(idsOf(out)).toEqual(idsOf(prev));
        expect(out).toHaveLength(prev.length);
        expect(prev).toEqual(before); // prev untouched
    });

    it('a claimed node is not duplicated when it also appears unclaimed', () => {
        const prev: N[] = [n('shot-1'), n('shot-2')];
        const arrangedRow = [{ ...prev[0], position: { x: 50, y: 50 } }];
        const out = assembleArrangedNodes(prev, [arrangedRow, [], [], [], []]);
        expect(out).toHaveLength(2);
        expect(uniqueCount(out)).toBe(2);
        // The placed copy wins (first in order), with the arranged position.
        expect(out[0].position).toEqual({ x: 50, y: 50 });
    });
});
