// @vitest-environment jsdom
/**
 * Keyboard Delete / Backspace on a canvas card = ONE Ctrl+Z (task t_6269b885).
 *
 * Owner rule: Ctrl+Z always works, one press = the whole step.
 *
 * Root cause (audit, verified): the canvas keyboard delete goes through React
 * Flow's `deleteKeyCode` path, which emits a `remove` change batch into
 * `onNodesChange`. That path had NO `takeSnapshot()`, so pressing Delete made
 * the cards vanish with nothing on the undo stack. The card-MENU delete does
 * snapshot — but in its own handler, never through `onNodesChange` — so the fix
 * (snapshotting here) is NOT a double-snapshot.
 *
 * This test exercises the REAL shared primitives the fix uses:
 *   • `removedNodeIds()`  — the exported undo DOOR (muybridge-node-ops.ts):
 *                           "does this change batch drop anything, and what?"
 *   • `useUndoRedo()`     — the actual snapshot/undo implementation (mounted
 *                           through a real React root, no testing-library).
 *   • `applyNodeChanges()`— React Flow's own reducer, as the component calls it.
 *
 * The component's `onNodesChange` handler is reproduced faithfully below (it is
 * an inline closure and cannot be imported), so a regression in either
 * primitive fails here. Nothing is mocked: the assertion is on real history
 * depth and the real restored nodes/edges.
 */
import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { applyNodeChanges, type Node, type Edge, type NodeChange } from '@xyflow/react';
import { useUndoRedo } from '../components/vpb/useUndoRedo';
import { removedNodeIds } from '../components/vpb/muybridge-node-ops';

/* ── Fixture: two cards wired to each other (plus an unrelated card + wire),
   so a gesture drops cards AND their cables together while a bystander wire
   must survive. ── */
function card(id: string): Node {
    return { id, type: 'output', position: { x: 0, y: 0 }, data: {} };
}
function cable(source: string, target: string): Edge {
    return { id: `${source}->${target}`, source, target };
}

interface Harness {
    handler: (changes: NodeChange[]) => void;
    undo: () => void;
    canUndo: () => boolean;
    snapshot: () => { nodes: Node[]; edges: Edge[] };
    sideEffects: string[];
    unmount: () => void;
}

/** Mounts the real `useUndoRedo` hook over a mutable graph and exposes the
 * authenticated handler + controls. */
function mount(initialNodes: Node[], initialEdges: Edge[]): Harness {
    let nodes = initialNodes;
    let edges = initialEdges;
    const sideEffects: string[] = [];

    const setNodes = (u: (n: Node[]) => Node[]) => { nodes = u(nodes); };
    const setEdges = (u: (e: Edge[]) => Edge[]) => { edges = u(edges); };

    const api: { takeSnapshot: () => void; undo: () => void; canUndo: () => boolean } = {
        takeSnapshot: () => {},
        undo: () => {},
        canUndo: () => false,
    };

    function Harness() {
        const u = useUndoRedo(setNodes, setEdges, () => nodes, () => edges);
        api.takeSnapshot = u.takeSnapshot;
        api.undo = u.undo;
        api.canUndo = u.canUndo;
        return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    act(() => { root.render(React.createElement(Harness)); });

    // The component's `onNodesChange` remove path, reproduced in lockstep with
    // MuybridgeNodeGraph.tsx (~:1528-1553): same filter → same guard nesting →
    // same per-id side effect → same ONE takeSnapshot on a non-empty remove
    // batch → same edge sweep → same `applyNodeChanges`. (mirror the structure
    // exactly: `if (filtered.length > 0) { … if (removeIds.length > 0) { … } }`)
    const handler = (changes: NodeChange[]) => {
        const filtered = changes.filter(c => {
            if (c.type === 'replace') return false;
            if (c.type === 'remove' && c.id.startsWith('shot-')) return false; // shot cards not deletable
            return true;
        });
        if (filtered.length > 0) {
            const removeIds = removedNodeIds(filtered);
            for (const id of removeIds) if (id.startsWith('segment-')) sideEffects.push(id);
            if (removeIds.length > 0) {
                api.takeSnapshot(); // ONE snapshot for the whole gesture
                setEdges(prev => prev.filter(e => !removeIds.includes(e.source) && !removeIds.includes(e.target)));
            }
            setNodes(nds => applyNodeChanges(filtered, nds));
        }
    };

    return {
        handler,
        undo: () => act(() => { api.undo(); }),
        canUndo: () => api.canUndo(),
        snapshot: () => ({ nodes, edges }),
        sideEffects,
        unmount: () => { act(() => { root.unmount(); }); container.remove(); },
    };
}

const mounted: Harness[] = [];
afterEach(() => { mounted.splice(0).forEach(h => h.unmount()); });
function mountTracked(n: Node[], e: Edge[]) { const h = mount(n, e); mounted.push(h); return h; }

describe('keyboard delete of canvas cards = one undo step', () => {
    it('removing 2 cards in one change batch takes exactly ONE snapshot; undo restores both cards + cables', () => {
        const g = mountTracked(
            [card('gen-a'), card('gen-b'), card('gen-keep'), card('gen-keep2')],
            [cable('gen-a', 'gen-b'), cable('gen-keep', 'gen-keep2')],
        );
        expect(g.canUndo()).toBe(false);

        // ONE keyboard gesture selecting both cards → React Flow emits one remove batch.
        act(() => {
            g.handler([
                { type: 'remove', id: 'gen-a' },
                { type: 'remove', id: 'gen-b' },
            ]);
        });

        // Both cards gone, cables touching them gone, the bystander wire kept.
        const afterDelete = g.snapshot();
        expect(afterDelete.nodes.map(n => n.id).sort()).toEqual(['gen-keep', 'gen-keep2']);
        expect(afterDelete.edges.map(e => e.id)).toEqual(['gen-keep->gen-keep2']);

        // ONE undo step for the whole gesture — not two.
        expect(g.canUndo()).toBe(true);
        g.undo();
        expect(g.canUndo()).toBe(false); // a single press consumed the whole step

        const afterUndo = g.snapshot();
        expect(afterUndo.nodes.map(n => n.id).sort()).toEqual(['gen-a', 'gen-b', 'gen-keep', 'gen-keep2']);
        expect(afterUndo.edges.map(e => e.id).sort()).toEqual(['gen-a->gen-b', 'gen-keep->gen-keep2']);
    });

    it('a position-only batch takes NO snapshot (a drag must not burn an undo step)', () => {
        const g = mountTracked([card('gen-a')], []);
        act(() => {
            g.handler([{ type: 'position', id: 'gen-a', position: { x: 10, y: 20 } }]);
        });
        expect(g.canUndo()).toBe(false);
        expect(g.snapshot().nodes[0].position).toEqual({ x: 10, y: 20 });
    });

    it('replace (StoreUpdater echo) changes take no snapshot and drop nothing', () => {
        const g = mountTracked([card('gen-a')], []);
        act(() => {
            g.handler([{ type: 'replace', id: 'gen-a', item: card('gen-a') }]);
        });
        expect(g.canUndo()).toBe(false);
        expect(g.snapshot().nodes.map(n => n.id)).toEqual(['gen-a']);
    });

    it('shot cards are not deletable: their remove is filtered out and takes no snapshot', () => {
        const g = mountTracked([card('shot-1'), card('gen-a')], []);
        act(() => {
            g.handler([{ type: 'remove', id: 'shot-1' }]);
        });
        expect(g.canUndo()).toBe(false);
        expect(g.snapshot().nodes.map(n => n.id).sort()).toEqual(['gen-a', 'shot-1']);
    });

    it('a segment- card removal triggers the per-id side effect (timeline box/clip cleanup)', () => {
        const g = mountTracked([card('segment-7')], []);
        act(() => {
            g.handler([{ type: 'remove', id: 'segment-7' }]);
        });
        expect(g.sideEffects).toEqual(['segment-7']);
        expect(g.canUndo()).toBe(true);
    });
});
