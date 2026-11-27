/* ═══════════════════════════════════════════════════════════════
   t_a3557818 — THE ORDER BUG: gold painted, drop connected NOTHING.

   OWNER/AXON LIVE FINDING (2026-10-26, on main after t_db1fc890 merged):
     Dragged shot-5's right cable strip SIDEWAYS onto shot-6's LEFT edge.
     The live line WAS gold (rgb 210,162,60, `html.mb-connecting--gold`) ✅ —
     but on RELEASE nothing happened: edges stayed 3→3, no gold cable, no toast.

   CAUSE: React Flow (xyflow) calls `onConnect` BEFORE `onConnectEnd`. The old
   drop point lived in a `lastDropRef` written by `onConnectEnd`, so inside
   `onConnect` it was ALWAYS the previous gesture's value (usually null) → the
   gold branch's `drop.nodeId === connection.target` test never passed → the
   whole gold door was dead.

   CURE: the drop is read from the POINTER the canvas tracks every `mousemove`
   during the drag (`lastPointerRef`), converted screen→flow and projected into
   the target card's own box. This file pins BOTH halves:

     1. `dropFromPointer` — the pure projection + classification (the owner's
        worked example: abs (1000,500) 480×270).
     2. The ORDER bug cannot come back — a fixture where `onConnect` runs with
        NO onConnectEnd drop still resolves the side from the pointer ref alone,
        and the wiring test proves the canvas never reads a `lastDropRef` again.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    dropFromPointer,
    dropPointInsideCard,
    cableKindForDrop,
    type NodeAbsBox,
} from '@/components/vpb/muybridge-connect';

/* The owner's worked example: a card whose ABSOLUTE flow box is (1000,500) 480×270. */
const NODE: NodeAbsBox = { x: 1000, y: 500, width: 480, height: 270 };

/* Screen px → flow px. The test injects a converter so the math is verifiable by hand;
   in the canvas this is React Flow's `screenToFlowPosition`. Identity here means
   "client point IS the flow point", which is exactly how the owner's numbers read. */
const identityFlow = (p: { x: number; y: number }) => ({ x: p.x, y: p.y });

/* 480 × 270 card. Left quarter starts at x=1000 and ends at 1000 + 480*0.25 = 1120.
   So x=1010 is inside the LEFT quarter → gold ('sequence'). y=635 is mid-card. */
const LEFT = { x: 1010, y: 635 };
/* x=1240 sits past 1000 + 480*0.75 = 1360? No — 1240 is inside but between the two
   quarters (1120…1360 is the middle band), so it is 'belonging'. */
const MIDDLE = { x: 1240, y: 505 };

describe('t_a3557818 · dropFromPointer — the owner’s worked example', () => {
    it('a pointer at flow (1010,635) on a (1000,500) 480×270 card is SEQUENCE (gold)', () => {
        const drop = dropFromPointer(LEFT, identityFlow, NODE);
        expect(drop).not.toBeNull();
        if (!drop) return;
        // px/py are measured INSIDE the card, not in absolute flow space.
        expect(drop.px).toBe(10);
        expect(drop.py).toBe(135);
        expect(drop.kind).toBe('sequence');
    });

    it('a pointer at flow (1240,505) on the same card is BELONGING (blue)', () => {
        const drop = dropFromPointer(MIDDLE, identityFlow, NODE);
        expect(drop).not.toBeNull();
        if (!drop) return;
        expect(drop.px).toBe(240);
        expect(drop.py).toBe(5);
        expect(drop.kind).toBe('belonging');
    });

    it('the injected converter is really used — the same client point maps differently', () => {
        // A converter that shifts by +1000 in x and +490 in y: the LEFT client point
        // (1010,635) then lands at flow (2010,1125), which is OUTSIDE the card → null.
        const shifted = (p: { x: number; y: number }) => ({ x: p.x + 1000, y: p.y + 490 });
        expect(dropFromPointer(LEFT, shifted, NODE)).toBeNull();
        // …and the client point that DOES land back on the left quarter resolves gold.
        const back = { x: LEFT.x - 1000, y: LEFT.y - 490 };
        const drop = dropFromPointer(back, shifted, NODE);
        expect(drop?.kind).toBe('sequence');
    });

    it('a pointer NOT over the card returns null (never a guessed side)', () => {
        expect(dropFromPointer({ x: 500, y: 500 }, identityFlow, NODE)).toBeNull();
        expect(dropFromPointer({ x: 1010, y: 900 }, identityFlow, NODE)).toBeNull();
    });

    it('an unusable card box (no measured size) returns null', () => {
        expect(dropFromPointer(LEFT, identityFlow, { x: 1000, y: 500, width: 0, height: 0 })).toBeNull();
    });

    it('the RIGHT quarter is gold too — the side rule is symmetric', () => {
        const right = { x: 1000 + 480 * 0.95, y: 500 + 135 };
        expect(dropFromPointer(right, identityFlow, NODE)?.kind).toBe('sequence');
    });

    it('dropFromPointer agrees with cableKindForDrop on the card-relative point', () => {
        const drop = dropFromPointer(LEFT, identityFlow, NODE);
        expect(drop).not.toBeNull();
        if (!drop) return;
        // px/py are card-relative, so the rule is asked with a zero-origin box of the card size.
        const zeroOrigin = { x: 0, y: 0, width: NODE.width, height: NODE.height };
        expect(drop.kind).toBe(cableKindForDrop(drop.px, drop.py, zeroOrigin));
        expect(drop.kind).toBe('sequence');
    });

    it('dropPointInsideCard is the raw projection (no classification)', () => {
        expect(dropPointInsideCard({ x: 1010, y: 635 }, NODE)).toEqual({ px: 10, py: 135 });
        expect(dropPointInsideCard({ x: 0, y: 0 }, NODE)).toBeNull();
    });
});

/* ─────────────────────────────────────────────────────────────────────────────
   THE ORDER BUG CANNOT COME BACK.

   Simulate the real React Flow ordering: a gesture where `onConnect` is invoked
   with NO `onConnectEnd` having run at all — exactly the live case. The drop must
   still resolve from the POINTER ref the drag tracked, and the wiring must show
   the canvas never consults a `lastDropRef` (the mechanism that was stale).
   ───────────────────────────────────────────────────────────────────────────── */

describe('t_a3557818 · the ORDER bug (onConnect before onConnectEnd) cannot come back', () => {
    /* The canvas' gold branch reduced to its essence: it has a pointer ref (written
       during the drag) and NO onConnectEnd drop. This is the exact state `onConnect`
       is in the moment React Flow fires it. */
    function resolveDropWithNoConnectEnd(
        lastPointerRef: { current: { x: number; y: number } | null },
        targetNodeAbs: NodeAbsBox | undefined,
        screenToFlow: (p: { x: number; y: number }) => { x: number; y: number },
    ) {
        // Mirrors: const tgtRect = nodeRectRef(target); const pointer = lastPointerRef.current;
        //           const drop = (tgtRect && pointer) ? dropFromPointer(...) : null;
        const pointer = lastPointerRef.current;
        const drop = targetNodeAbs && pointer
            ? dropFromPointer(pointer, screenToFlow, targetNodeAbs)
            : null;
        return drop;
    }

    it('with NO onConnectEnd drop, the side still comes from the pointer the drag tracked', () => {
        // The drag moved the pointer over the target's left quarter; only the pointer
        // ref was written (handleConnectStart / the compass onMove), NOT onConnectEnd.
        const lastPointerRef = { current: { x: 1010, y: 635 } };
        const drop = resolveDropWithNoConnectEnd(lastPointerRef, NODE, identityFlow);
        expect(drop).not.toBeNull();
        expect(drop?.kind).toBe('sequence');
    });

    it('the OLD mechanism would have failed here — a stale/null drop connects nothing', () => {
        // Reproduce the bug's shape: a "lastDropRef"-style value that onConnectEnd never
        // got to write this gesture. It is null → the gold branch bails → nothing connects.
        const lastDropRef: { current: { nodeId: string; px: number; py: number } | null } = { current: null };
        const connectionTarget = 'shot-6';
        const oldDropNodeId = lastDropRef.current?.nodeId; // undefined
        // The old guard `drop.nodeId === connection.target` could never pass:
        expect(oldDropNodeId === connectionTarget).toBe(false);

        // The NEW path does not consult that value at all — it reads the pointer.
        const lastPointerRef = { current: { x: 1010, y: 635 } };
        const drop = resolveDropWithNoConnectEnd(lastPointerRef, NODE, identityFlow);
        expect(drop?.kind).toBe('sequence'); // ✅ predicated purely on WHERE the pointer is
    });

    it('no pointer tracked → no drop (the branch falls back to blue, never a stale guess)', () => {
        const drop = resolveDropWithNoConnectEnd({ current: null }, NODE, identityFlow);
        expect(drop).toBeNull();
    });
});

/* The wiring: the canvas must READ the pointer, not a last-drop ref written by onConnectEnd. */
const VPB = resolve(__dirname, '../components/vpb');
const readGraph = () => readFileSync(resolve(VPB, 'MuybridgeNodeGraph.tsx'), 'utf8');

describe('t_a3557818 · wiring — the gold door reads the POINTER ref', () => {
    it('tracks the pointer on gesture start and on every move', () => {
        const g = readGraph();
        // Written at gesture start (`handleConnectStart`)…
        expect(g).toMatch(/lastPointerRef\.current = \{ x: event\.clientX, y: event\.clientY \}/);
        // …and on the compass move listener, so a gesture with no FINAL move is still covered.
        expect(g).toMatch(/lastPointerRef\.current = \{ x: moveEvent\.clientX, y: moveEvent\.clientY \}/);
    });

    it('the gold branch derives the drop from the pointer + the target card box', () => {
        const g = readGraph();
        expect(g).toMatch(/dropFromPointer\(pointer, screenToFlowPositionRef\.current, tgtRect\)/);
        expect(g).toMatch(/drop\?\.kind === 'sequence'/);
    });

    it('onConnectEnd does NOT write a last-drop ref (the stale-order mechanism is gone)', () => {
        const g = readGraph();
        expect(g).not.toMatch(/lastDropRef/);
        expect(g).not.toMatch(/drop\.nodeId === connection\.target/);
    });
});
