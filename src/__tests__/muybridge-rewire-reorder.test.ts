// 2026-10-24 — Fix "what comes next" = story order (t_b6b33bef).
//
// Alejandro's rule (final): the GOLD SIDE dots on the Muybridge canvas
// (sequence-in = Position.Left, sequence-out = Position.Right, handles
// `sequence-in` / `sequence-out`) mean "what comes next" — the STORY ORDER.
// Every other dot is TOP (in) / BOTTOM (out) and means "belongs to".
//
// Rewire = re-edit ("a playful way of editing"): the user cuts a gold wire,
// moves a picture, reconnects — and the story ORDER follows the wires.
//
// This test proves the whole chain end-to-end, without a browser:
//   canvas edges ──deriveSequenceOrder──▶ shot order ──applySequenceOrder──▶ storyboard
// The two functions are the pure cores of the canvas order-derivation effect
// (MuybridgeNodeGraph.tsx) and of MuybridgePanel's onSequenceChange — the exact
// code the app runs. Node ids are `shot-<index>`; the shot index IS the identity
// (never array position).
//
// t_870cf5ae — the SAME file also pins the ONE Pictures input: the shot card's five
// labelled top dots (first / last / direction / chain / more) collapsed to a single
// centred `pictures` port. A wire saved BEFORE the tidy-up still carries a legacy
// target handle ('first' / 'last' / 'more') and must keep working — every picture
// handle is read into ONE ordered list (live port first, then the legacy ids in
// their historical order), identity by edge/node id, never array position.
import { describe, it, expect } from 'vitest';
import {
    deriveSequenceOrder, applySequenceOrder,
    PICTURE_HANDLES, PICTURE_HANDLE_ORDER, isPictureHandle,
    resolvePictureWires, orderedPictureEdges,
} from '@/components/vpb/muybridge-wiring';

/** A gold sequence wire (SIDE handles) from one canvas node to the next. */
const seq = (source: string, target: string) => ({
    source, target, sourceHandle: 'sequence-out', targetHandle: 'sequence-in',
});

/** A storyboard row: identity is the shot index, `label` is only for readable asserts. */
const row = (shotIndex: number, label: string) => ({ shotIndex, label });

describe('rewire = reorder — the story order follows the gold wires', () => {
    // The owner's exact scenario: A->B->C, then cut A->B and B->C,
    // connect B->A and A->C. Derived order must be B,A,C.
    it('A->B->C rewired to B->A->C yields B,A,C', () => {
        const shotIndices = [0, 1, 2]; // shot-0 = A, shot-1 = B, shot-2 = C

        // Before: A -> B -> C (one complete chain)
        const before = deriveSequenceOrder(
            [seq('shot-0', 'shot-1'), seq('shot-1', 'shot-2')],
            shotIndices,
        );
        expect(before).toEqual([0, 1, 2]);

        // The user cuts A->B and B->C, draws B->A and A->C.
        const after = deriveSequenceOrder(
            [seq('shot-1', 'shot-0'), seq('shot-0', 'shot-2')],
            shotIndices,
        );
        expect(after).toEqual([1, 0, 2]);

        // …and the storyboard the timeline consumes follows the wires.
        const prev = [row(0, 'A'), row(1, 'B'), row(2, 'C')];
        expect(applySequenceOrder(prev, after!).map(r => r.label)).toEqual(['B', 'A', 'C']);
    });

    it('the derived order flows through to the storyboard order (single chain)', () => {
        const shotIndices = [0, 1, 2, 3];
        const ordered = deriveSequenceOrder(
            [seq('shot-2', 'shot-0'), seq('shot-0', 'shot-1'), seq('shot-1', 'shot-3')],
            shotIndices,
        );
        expect(ordered).toEqual([2, 0, 1, 3]);

        const prev = [row(0, 'A'), row(1, 'B'), row(2, 'C'), row(3, 'D')];
        expect(applySequenceOrder(prev, ordered!).map(r => r.label)).toEqual(['C', 'A', 'B', 'D']);
    });

    it('hops transparently over an Output (transition) node between two shots', () => {
        // shot-0 ─seq─▶ out-1 (Output card) ─seq─▶ shot-2
        const ordered = deriveSequenceOrder(
            [seq('shot-0', 'out-1'), seq('out-1', 'shot-2')],
            [0, 2],
        );
        expect(ordered).toEqual([0, 2]);
    });

    it('returns null when the graph is not one complete chain (order NOT rewritten)', () => {
        // Two separate chains over three shots — ambiguous, so never re-cut.
        const ordered = deriveSequenceOrder(
            [seq('shot-0', 'shot-1')], // shot-2 has no incoming, so two heads
            [0, 1, 2],
        );
        expect(ordered).toBeNull();
    });

    it('a card with no gold wires is not in the sequence — it keeps its place', () => {
        // Complete chain over shots 0 and 1; shot-2 is a lone card (no wires).
        // deriveSequenceOrder rejects the incomplete graph…
        expect(deriveSequenceOrder([seq('shot-0', 'shot-1')], [0, 1, 2])).toBeNull();

        // …and even if an order is handed to the storyboard that omits shot-2,
        // that shot survives and stays where it was.
        const prev = [row(0, 'A'), row(1, 'B'), row(2, 'lonely')];
        expect(applySequenceOrder(prev, [1, 0]).map(r => r.shotIndex)).toEqual([1, 0, 2]);
    });

    it('no sequence wires at all → null (a fresh board is never re-cut)', () => {
        expect(deriveSequenceOrder([], [0, 1, 2])).toBeNull();
        // Non-sequence wires (the "belongs to" top/bottom family) are ignored.
        expect(deriveSequenceOrder(
            [{ source: 'shot-0', target: 'shot-1', sourceHandle: 'image-out', targetHandle: 'image-in' }],
            [0, 1],
        )).toBeNull();
    });
});

// ── t_870cf5ae: ONE Pictures input — legacy 'first' / 'last' / 'more' edges map to it ──────────
// The shot card's five labelled top dots collapsed to ONE centred "Pictures" input. Wires saved
// before the tidy-up still carry the legacy target handles and must keep working: `pictures` is
// the live port and is read FIRST, then the legacy ids in their historical order — identity by
// edge/node id, never array position. These are the exact pure cores the canvas runs
// (`readShotPicturesNow` → resolvePictureWires; the shot-info + corner-name passes → orderedPictureEdges).
describe('the ONE Pictures input (t_870cf5ae)', () => {
    it('knows all four picture handles — the live port and the three legacy ids', () => {
        expect([...PICTURE_HANDLE_ORDER]).toEqual(['pictures', 'first', 'last', 'more']);
        for (const h of ['pictures', 'first', 'last', 'more']) {
            expect(PICTURE_HANDLES.has(h)).toBe(true);
            expect(isPictureHandle(h)).toBe(true);
        }
        // Not picture wires: direction, chain, and nothing at all.
        for (const h of ['prompt', 'chain-in', 'sequence-in', 'image-in', '', null, undefined]) {
            expect(isPictureHandle(h as string | null | undefined)).toBe(false);
        }
    });

    it('old first/last/more wires resolve into ONE ordered key list (live port first)', () => {
        // A project saved before the tidy-up: three pictures on the legacy dots, in this graph
        // order. They must all be read, in the owner's order: pictures → first → last → more.
        const wires = [
            { handle: 'more',  key: 'K-more-1'  },
            { handle: 'last',  key: 'K-last'    },
            { handle: 'first', key: 'K-first'   },
            { handle: 'more',  key: 'K-more-2'  },
            { handle: 'first', key: 'K-first'   },   // a duplicate key wired twice
        ];
        expect(resolvePictureWires(wires)).toEqual(['K-first', 'K-last', 'K-more-1', 'K-more-2']);
    });

    it('a fresh wire on the live "pictures" port sorts AHEAD of the legacy leftovers', () => {
        const wires = [
            { handle: 'first',    key: 'K-legacy-a' },
            { handle: 'pictures', key: 'K-new'      },
            { handle: 'last',     key: 'K-legacy-b' },
        ];
        // The first and last wired pictures (what the card back opens on) follow this order.
        expect(resolvePictureWires(wires)).toEqual(['K-new', 'K-legacy-a', 'K-legacy-b']);
    });

    it('a null key (a wire with no readable picture) is dropped, never ordered', () => {
        const wires = [
            { handle: 'pictures', key: null },
            { handle: 'first',    key: 'K-first' },
            { handle: 'more',     key: undefined },
        ];
        expect(resolvePictureWires(wires)).toEqual(['K-first']);
    });

    it('the same rule for EDGES keeps identity by edge id, and preserves saved order in each group', () => {
        // The readers that work on edges (shot-info pass, corner-name pass) use orderedPictureEdges.
        const e = (id: string, targetHandle: string) => ({ id, source: `shot-${id}`, targetHandle });
        const intoShot = [
            e('e-more-2', 'more'),
            e('e-last',   'last'),
            e('e-pics-1', 'pictures'),
            e('e-first',  'first'),
            e('e-pics-2', 'pictures'),
            e('e-prompt', 'prompt'),        // not a picture wire — must not appear
        ];
        expect(orderedPictureEdges(intoShot).map(x => x.id))
            .toEqual(['e-pics-1', 'e-pics-2', 'e-first', 'e-last', 'e-more-2']);
        // Identity is the edge id: the very same ORDER comes back whatever the array is reshuffled to.
        const shuffled = [intoShot[5], intoShot[0], intoShot[3], intoShot[2], intoShot[1], intoShot[4]];
        expect(orderedPictureEdges(shuffled).map(x => x.id))
            .toEqual(['e-pics-1', 'e-pics-2', 'e-first', 'e-last', 'e-more-2']);
    });

    it('an edge with NO target handle is NOT a picture wire (ambiguous — excluded, never guessed)', () => {
        // An edge with no targetHandle carries no picture slot, so it is never read as one — the
        // live port is the explicit 'pictures' id only. This keeps the rule strict: identity is the
        // handle, not an absent value that a future wire type could reuse.
        expect(orderedPictureEdges([
            { id: 'a', targetHandle: 'first' },
            { id: 'b', targetHandle: undefined },
            { id: 'c', targetHandle: 'pictures' },
        ]).map(x => x.id)).toEqual(['c', 'a']);
    });
});
