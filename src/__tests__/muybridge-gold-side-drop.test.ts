/* ═══════════════════════════════════════════════════════════════
   t_5605f2b2 — REPAIR #2: a SIDEWAYS GOLD drop on a card's SIDE must really connect.

   OWNER (the owner): "Grab the cable from either side of the card … if I connect
   to the SIDE of a card it is GOLD." (t_db1fc890 built the rule; t_a3557818 read
   the drop from the pointer. Both shipped — and the sideways drop STILL connected
   nothing.)

   WHY IT STILL FAILED (Axon's live finding on main, with t_a3557818 merged):
     - the live line painted gold (`mb-connecting--gold`) ✅
     - element under the pointer at release = the target card's `cable-left` Handle,
       classes `source connectable connectablestart connectableend connectingto`
       — NOT `valid`
     - edges 2→2, no toast, no console line: `onConnect` NEVER RAN.

   CAUSE. Both picture-zone CABLE STRIPS are React Flow `type="source"` handles
   (`muybridge-card-zones.tsx`), exactly like the card's own gold `sequence-out`
   dot. React Flow's DEFAULT (strict) connection mode does not make a source→source
   connection — the release is dropped inside xyflow's handle logic, BEFORE
   `isValidConnection` is asked and before `onConnect` fires. No amount of pointer
   tracking in `onConnect` can help: `onConnect` is never called.

   FIX. Finish the gesture on RELEASE (`handleConnectEnd`), which always runs, from
   the pointer the drag tracked. The rule is the pure `resolveSideDrop`
   (`muybridge-connect.ts`) so the whole decision is provable without a canvas —
   and the canvas is NOT switched to `connectionMode="loose"` (that would let every
   ordinary blue cable land backwards onto any source handle).

   Two halves are pinned here:
     1. the PURE rule (`resolveSideDrop`) — every branch, including the double-run
        guard that keeps a cable `onConnect` already made from being made twice;
     2. the WIRING — the canvas calls it, and the gold arm runs the SAME
        `runGoldCable` door a gold cable uses (one Ctrl+Z, the timeline still asks).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveSideDrop } from '@/components/vpb/muybridge-connect';

/* A real 480 × 270 card at flow (100, 100). */
const RECT = { x: 100, y: 100, width: 480, height: 270 };

describe('t_5605f2b2 · resolveSideDrop — what a HUB drag’s release must DO', () => {
    it('a SIDEWAYS drop on a card’s side is GOLD (the timeline-order door)', () => {
        expect(resolveSideDrop({ fromHub: true, madeEdge: false, overNodeId: 'shot-7', kind: 'sequence' })).toBe('gold');
    });

    it('a release that did NOT land on a side is BLUE (the ordinary card cable)', () => {
        expect(resolveSideDrop({ fromHub: true, madeEdge: false, overNodeId: 'shot-7', kind: 'belonging' })).toBe('blue');
    });

    it('a cable `onConnect` ALREADY made is NOT repeated — the DOUBLE-RUN GUARD', () => {
        // React Flow fires `onConnect` before `onConnectEnd`; repeating the edge here would
        // double every cable XYFlow resolves on its own.
        expect(resolveSideDrop({ fromHub: true, madeEdge: true, overNodeId: 'shot-7', kind: 'sequence' })).toBe('none');
        expect(resolveSideDrop({ fromHub: true, madeEdge: true, overNodeId: 'shot-7', kind: 'belonging' })).toBe('none');
    });

    it('a drag that did NOT start on a hub source is left alone (a legacy dot drag)', () => {
        expect(resolveSideDrop({ fromHub: false, madeEdge: false, overNodeId: 'shot-7', kind: 'sequence' })).toBe('none');
    });

    it('a release over empty canvas is a plain SILENT cancel — never a toast', () => {
        expect(resolveSideDrop({ fromHub: true, madeEdge: false, overNodeId: null, kind: 'sequence' })).toBe('cancel');
        expect(resolveSideDrop({ fromHub: true, madeEdge: false, overNodeId: null, kind: null })).toBe('cancel');
    });

    /* t_0abff331 — this USED to assert 'cancel' (silent). Axon's live drag proved that is
       exactly how a broken rect hid itself: `nodeRectRef` returned null for every real card,
       `kind` came back undefined, and the drop vanished with no toast. A release that lands
       ON a card without a readable kind is 'unreadable' — it TOASTS. Only a release over
       EMPTY canvas (overNodeId null, just above) stays a silent cancel. */
    it('a hub release ON a card with NO readable kind is UNREADABLE — it shouts, never a blue guess', () => {
        expect(resolveSideDrop({ fromHub: true, madeEdge: false, overNodeId: 'shot-7', kind: null })).toBe('unreadable');
        expect(resolveSideDrop({ fromHub: true, madeEdge: false, overNodeId: 'shot-7', kind: undefined })).toBe('unreadable');
    });

    it('the guard order: `madeEdge` wins over every other fact', () => {
        expect(resolveSideDrop({ fromHub: false, madeEdge: true, overNodeId: null, kind: null })).toBe('none');
    });
});

/* The drop point itself is NOT re-tested here: it is `dropFromPointer`, already covered by
   the compass suite next door. What matters is WHICH point the handler hands it — see the
   wiring block below. */

/* ─────────────────────────────────────────────────────────────────────────────
   THE WIRING. A pure helper with no caller is a bug that SHIPS GREEN, so the
   release handler's touch-points are pinned to source. The canvas is far too big
   to render here (no @testing-library/react), so these read the file — the same
   approach the t_db1fc890 compass suite uses next door.
   ───────────────────────────────────────────────────────────────────────────── */
const VPB = resolve(__dirname, '../components/vpb');
const readVpb = (f: string) => readFileSync(resolve(VPB, f), 'utf8');

describe('t_5605f2b2 · the wiring (a helper nobody calls would ship green)', () => {
    it('the canvas IMPORTS the release rule', () => {
        const g = readVpb('MuybridgeNodeGraph.tsx');
        expect(g).toMatch(/resolveSideDrop/);
        expect(g).toMatch(/from '\.\/muybridge-connect'/);
    });

    it('the release handler DECIDES with the pure rule, from a SCREEN point', () => {
        const g = readVpb('MuybridgeNodeGraph.tsx');
        expect(g).toMatch(/const decision = resolveSideDrop\(\{/);
        // The release handler still runs on `onConnectEnd` — that is the whole point:
        // `onConnect` never fires for a source→source release, so THIS must finish it.
        expect(g).toMatch(/onConnectEnd=\{handleConnectEnd\}/);
        // The drop comes from a SCREEN point: the tracked pointer, with `state.pointer`
        // (also screen px) as the fallback for a drag that ended with no final move event.
        expect(g).toMatch(/const screenPt = pointer \?\? state\?\.pointer \?\? null;/);
        expect(g).toMatch(/dropFromPointer\(screenPt, screenToFlowPositionRef\.current, tgtRect\)/);
        // ⚠️ `state.to` MUST NOT come back: xyflow fills it with a FLOW point on a valid
        // release and a raw SCREEN point on an invalid one, and this handler only ever runs
        // for an invalid one — reading it would mix two coordinate spaces in one variable.
        expect(g).not.toMatch(/state\?\.to\b|pointFromFlowish/);
        // The hub source is read through the ONE helper — never by comparing a literal id.
        expect(g).toMatch(/const fromHub = isHubSourceHandle\(state\?\.fromHandle\?\.id\);/);
    });

    it('the GOLD arm runs the SAME door a gold cable uses — never a raw addEdge', () => {
        const g = readVpb('MuybridgeNodeGraph.tsx');
        // The release handler's gold branch goes through buildCompassConnection → runGoldCable…
        expect(g).toMatch(/decision === 'gold'/);
        expect(g).toMatch(/buildCompassConnection\(\s*state\?\.fromNode\?\.id \?\? '', toNodeId \?\? '', 'sequence',/);
        expect(g).toMatch(/const g = runGoldCableRef\.current\(built\.source, built\.target\);/);
        // …and the BLUE arm ends in the SAME `onConnect` every other cable does.
        expect(g).toMatch(/decision === 'blue'/);
        expect(g).toMatch(/onConnectRef\.current\?\.\(\{/);
    });

    it('the canvas is NOT switched to loose mode — that would let blue cables land backwards', () => {
        const g = readVpb('MuybridgeNodeGraph.tsx');
        // Only the React Flow PROP counts; the phrase also appears in the release handler's own
        // comment explaining why loose mode was rejected, which is prose, not a prop.
        expect(g).not.toMatch(/connectionMode=\{['"]loose['"]\}/);
        expect(g).not.toMatch(/\sconnectionMode="loose"/);
    });

    it('the DOUBLE-RUN guard is set wherever `onConnect` really lands a gesture', () => {
        const g = readVpb('MuybridgeNodeGraph.tsx');
        expect(g).toMatch(/const connectMadeEdgeRef = useRef\(false\);/);
        // Every landing arm sets it: the hub gold drop, the dot-to-dot gold pair, and the
        // ordinary edge write.
        const sets = g.match(/connectMadeEdgeRef\.current = true;/g) ?? [];
        expect(sets.length).toBeGreaterThanOrEqual(3);
        // …and the release handler reads+clears it exactly once.
        expect(g).toMatch(/const madeEdge = connectMadeEdgeRef\.current;\s*\n\s*connectMadeEdgeRef\.current = false;/);
    });

    it('the pointer is still cleared on the NEXT task, so the synchronous `onConnect` can read it', () => {
        const g = readVpb('MuybridgeNodeGraph.tsx');
        expect(g).toMatch(/window\.setTimeout\(\(\) => \{ lastPointerRef\.current = null; \}, 0\);/);
    });
});
