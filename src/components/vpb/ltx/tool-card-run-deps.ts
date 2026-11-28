/** TOOLS-H6 (2026-11-08): the ONE builder for a tool card's `ToolCardRunDeps` (matte/merge/grade/
 *  finishing "Make it" run deps, `muybridge-handle.ts`'s `registerToolCardRunDeps`).
 *
 *  Root cause this exists to fix: `MuybridgeNodeGraph.tsx` used to build `updateCardData` as a bare
 *  `setNodes(prev => ...)` call with NO write to `nodesRef.current`. React state updates are not
 *  applied synchronously, so `getNodes()` (which reads `nodesRef.current`) called right after an
 *  `updateCardData(cardId, {engine})` in the SAME tick (as `makeToolCard`'s finishing/grade/matte
 *  branches do: write the engine, then immediately re-read the node to compute `engineNow`) saw the
 *  node BEFORE the patch — `engineNow` undefined → `engineInfoFor` undefined → `outputPlan(null)` →
 *  the false "this engine doesn't offer any format picks" refusal (FlashVSR + ProRes 4444, live bug).
 *  The same stale read could also let a Settings/Output patch written in the same call go missing
 *  from the job that actually runs (a quiet format swap).
 *
 *  Fix: `updateCardData` here writes `nodesRef.current` to the new array FIRST (synchronously, before
 *  `setNodes` even queues), so ANY `getNodes()` call made afterwards — in the same tick or later —
 *  sees the patch. `setNodes` is still called with the plain array (not a functional updater) so React
 *  schedules the real re-render; this mirrors the existing ref-then-setState order already used
 *  elsewhere in `MuybridgeNodeGraph.tsx` (e.g. the picture-wire and segment-add paths), never a new
 *  pattern. Pulled out to a pure function (no React/store/DOM) so it is unit-testable without mounting
 *  the canvas. */

export interface ToolCardRunDepsNode {
    id: string;
    type?: string;
    data?: Record<string, unknown>;
}

export interface ToolCardRunDepsEdge {
    source: string;
    target: string;
    targetHandle?: string | null;
}

/** Minimal shape of a React Flow node this helper needs to read/patch `data` on — structurally
 *  compatible with `@xyflow/react`'s `Node`, so the real canvas can pass its live array straight in. */
export interface PatchableNode {
    id: string;
    data?: Record<string, unknown>;
}

export interface ToolCardRunDepsBuilt {
    getNodes(): ToolCardRunDepsNode[];
    getEdges(): ToolCardRunDepsEdge[];
    updateCardData(cardId: string, patch: Record<string, unknown>): void;
    clipKeyOfNode(nodeId: string): string | undefined;
}

/** Builds the `ToolCardRunDeps` the AD's `makeToolCard` tool (and the card's own "Make it" button)
 *  run against. `nodesRef`/`edgesRef` are the canvas's live mutable refs (never a stale snapshot);
 *  `setNodes` schedules the real React re-render with the SAME array `nodesRef.current` is set to —
 *  never a functional updater here, so the ref write and the state write can never disagree. */
export function makeToolCardRunDeps<N extends PatchableNode, E extends ToolCardRunDepsEdge>(
    nodesRef: { current: N[] },
    edgesRef: { current: E[] },
    setNodes: (next: N[]) => void,
    clipKeyOfNode: (nodeId: string) => string | undefined,
): ToolCardRunDepsBuilt {
    const updateCardData = (cardId: string, patch: Record<string, unknown>): void => {
        const next = nodesRef.current.map((n) =>
            n.id === cardId ? { ...n, data: { ...(n.data as Record<string, unknown>), ...patch } } : n,
        ) as N[];
        // TOOLS-H6: write the ref BEFORE setNodes — a `getNodes()` call made right after this
        // `updateCardData` (same tick, before React re-renders) must see the patch.
        nodesRef.current = next;
        setNodes(next);
    };
    return {
        getNodes: () => nodesRef.current as unknown as ToolCardRunDepsNode[],
        getEdges: () => edgesRef.current as unknown as ToolCardRunDepsEdge[],
        updateCardData,
        clipKeyOfNode,
    };
}

/** rehearsal3 G1 (2026-11-28): the ONE canvas write for adding a planned tool card + its wires (Merge over…, a
 *  clip's/card's Tools menu). Same rule as `updateCardData` above: write `nodesRef`/`edgesRef` FIRST, then hand
 *  React the same arrays. Live bug: `handleMergeOver` queued `setNodes(prev => [...prev, card])`; the very next
 *  `updateCardData(matte, {error: undefined})` built its list from the stale ref (no Merge card) and its plain
 *  `setNodes(next)` overwrote the add — the card appeared and vanished. */
export function addCardNow<N, E>(
    nodesRef: { current: N[] },
    edgesRef: { current: E[] },
    setNodes: (next: N[]) => void,
    setEdges: (next: E[]) => void,
    node: N,
    edges: E[],
    addEdgeTo: (edge: E, list: E[]) => E[] = (e, l) => [...l, e],
): void {
    const nextNodes = [...nodesRef.current, node];
    const nextEdges = edges.reduce((acc, e) => addEdgeTo(e, acc), edgesRef.current);
    nodesRef.current = nextNodes;
    edgesRef.current = nextEdges;
    setNodes(nextNodes);
    setEdges(nextEdges);
}

/** The canvas's "Merge over…" door (`registerMergeOverAdder`) — MuybridgeNodeGraph builds it with its own refs and
 *  setters, the lock test builds it the same way: `planMergeOver` (the drag's connect rules) → one undo step →
 *  `addCardNow` (refs first). */
export function makeMergeOverAdder<N extends { id: string }, E>(
    nodesRef: { current: N[] },
    edgesRef: { current: E[] },
    setNodes: (next: N[]) => void,
    setEdges: (next: E[]) => void,
    takeSnapshot: () => void,
    plan: (matteCardId: string, backgroundSegmentId: string, nodes: N[], edges: E[]) => { ok: true; node: N; edges: E[] } | { ok: false; error: string },
    dress: (e: E) => E,
    addEdgeTo: (edge: E, list: E[]) => E[],
) {
    return (matteCardId: string, backgroundSegmentId: string): { ok: true; cardId: string } | { ok: false; error: string } => {
        const p = plan(matteCardId, backgroundSegmentId, nodesRef.current, edgesRef.current);
        if (!p.ok) return { ok: false, error: p.error };
        takeSnapshot();
        addCardNow(nodesRef, edgesRef, setNodes, setEdges, p.node, p.edges.map(dress), addEdgeTo);
        return { ok: true, cardId: p.node.id };
    };
}
