import type { Node, Edge, ReactFlowInstance } from '@xyflow/react';
import type { GroupNodeData } from './MuybridgeGroupNode';

/* ═══════════════════════════════════════════════════════════════════════
   Node operations — delete / duplicate / reset / group / ungroup and the
   context-menu builders. Pure graph transforms: each takes nodes/edges and
   returns the new arrays (or built objects); the component keeps the
   useCallback wrappers, guards that decide WHETHER to act, undo snapshots,
   and all setNodes/setEdges calls.
   ═══════════════════════════════════════════════════════════════════════ */

/* ── Keyboard-delete undo door (t_6269b885) ──
 * ONE ACTION, TWO DOORS: pressing Delete/Backspace on a canvas card and the
 * AD asking "delete these cards" are the SAME action — one undo step for the
 * whole gesture. This pure predicate is the single decision: given a batch of
 * React Flow node changes, does it remove anything (so the caller must take
 * exactly ONE undo snapshot before applying it)? Returns the ids that will be
 * dropped so callers can do per-id side effects (e.g. removeShot).
 *
 * TRAP (this file exists because of it): calling onNodesChange directly from
 * the keyboard produced NO snapshot, so the cards vanished with no undo. The
 * card-menu delete snapshots in its own handler and NEVER flows through
 * onNodesChange — so snapshotting here does NOT double-snapshot. Guard: only
 * take the snapshot when removals.length > 0 (a pure position/select batch
 * costs a frame and makes Ctrl+Z a no-op step, which the owner rule forbids). */
// Takes the REAL React Flow change shape: its union includes `add`/`replace`
// items that carry `item` but no `id`, so the parameter is structurally loose
// and we narrow on `type === 'remove'` (which always carries an `id`).
export function removedNodeIds(changes: Array<{ type: string; id?: string }>): string[] {
    return changes
        .filter((c): c is { type: string; id: string } => c.type === 'remove' && typeof c.id === 'string')
        .map(c => c.id);
}

/* ── M3.2h Part 3: Delete node + edges (guarded in the component: shot
 * cards are NOT deletable) ── */
export function removeNodeById(nodes: Node[], nodeId: string): Node[] {
    return nodes.filter(n => n.id !== nodeId);
}

export function removeEdgesTouching(edges: Edge[], nodeId: string): Edge[] {
    return edges.filter(e => e.source !== nodeId && e.target !== nodeId);
}

/* ── M3.2h Part 3: Duplicate node (clone with offset) ── */
export function cloneNodeWithOffset(source: Node): Node {
    const newId = `${source.type || 'node'}-${Date.now()}`;
    // Clone data, stripping functions (they'll be rehydrated by M3.2c effect)
    const dataClone = { ...(source.data as Record<string, unknown>) };
    // Remove function handlers — the rehydration effect will re-attach them
    for (const key of Object.keys(dataClone)) {
        if (typeof dataClone[key] === 'function') delete dataClone[key];
    }
    // Clear generation state on output clones
    if (source.type === 'output') {
        dataClone.status = 'idle';
        dataClone.videoUrl = null;
        dataClone.errorMessage = undefined;
    }
    return {
        ...source,
        id: newId,
        position: { x: (source.position?.x ?? 0) + 40, y: (source.position?.y ?? 0) + 40 },
        data: dataClone,
        selected: false,
    };
}

/* ── M3.2h Part 3: Reset Output node back to idle ── */
export function resetOutputNode(nodes: Node[], nodeId: string): Node[] {
    return nodes.map(n => {
        if (n.id !== nodeId || n.type !== 'output') return n;
        return {
            ...n,
            data: {
                ...n.data,
                status: 'idle',
                videoUrl: null,
                errorMessage: undefined,
            },
        };
    });
}

/* ── Phase 3: Group selected nodes into a collapsible Group Region ──
 * Builds the group container from the live selection; returns null when
 * fewer than 2 nodes are selected (the component then does nothing). */
export function makeGroupFromSelection(
    live: Node[],
    ids: string[] | undefined,
    b: {
        buildOnLabelChange: () => GroupNodeData['onLabelChange'];
        buildOnToggleCollapse: () => GroupNodeData['onToggleCollapse'];
    },
): { group: Node; selectedIds: Set<string> } | null {
    // Prefer the ids captured when the menu opened (live RF store); fall back to
    // whatever is selected now. Both ignore group nodes.
    const selected = ids && ids.length
        ? live.filter(n => ids.includes(n.id) && n.type !== 'groupNode')
        : live.filter(n => n.selected && n.type !== 'groupNode');
    if (selected.length < 2) return null;

    // Compute bounding box of selected nodes
    const PAD = 40;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of selected) {
        const x = n.position.x;
        const y = n.position.y;
        const w = (n.measured?.width ?? 480);
        const h = (n.measured?.height ?? 270);
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x + w > maxX) maxX = x + w;
        if (y + h > maxY) maxY = y + h;
    }

    const groupId = `group-${Date.now()}`;
    const childIds = selected.map(n => n.id);
    const data: GroupNodeData = {
        label: '',
        width: maxX - minX + PAD * 2,
        height: maxY - minY + PAD * 2,
        childNodeIds: childIds,
        badgeText: `${childIds.length} cards`,
        onLabelChange: b.buildOnLabelChange(),
        onToggleCollapse: b.buildOnToggleCollapse(),
    };

    return {
        group: {
            id: groupId,
            type: 'groupNode',
            position: { x: minX - PAD, y: minY - PAD },
            data: data as Record<string, unknown>,
            zIndex: -1,
        },
        selectedIds: new Set(childIds),
    };
}

/* ── Phase 3: Ungroup — dissolve the container, free the children intact ── */
export function ungroupNodes(prev: Node[], groupId: string): Node[] {
    const group = prev.find(n => n.id === groupId);
    if (!group) return prev;
    const childIds = ((group.data as Record<string, unknown>).childNodeIds as string[] | undefined) ?? [];
    return prev
        .map(n => childIds.includes(n.id) ? { ...n, hidden: false } : n) // unhide if collapsed
        .filter(n => n.id !== groupId);                                   // remove the container
}

/* Restore any edges that were rerouted to this group's chip while collapsed,
 * then drop any edge still pointing at the (now-removed) group as a safety net */
export function ungroupEdges(prev: Edge[], groupId: string): Edge[] {
    return prev.map(e => {
        const rr = (e.data as { __grpReroute?: { source?: string; sourceHandle?: string | null; target?: string; targetHandle?: string | null } } | undefined)?.__grpReroute;
        if (rr && (e.source === groupId || e.target === groupId)) {
            const restored = { ...e };
            if (rr.source !== undefined) { restored.source = rr.source; restored.sourceHandle = rr.sourceHandle ?? undefined; }
            if (rr.target !== undefined) { restored.target = rr.target; restored.targetHandle = rr.targetHandle ?? undefined; }
            const d = { ...(e.data ?? {}) } as Record<string, unknown>; delete d.__grpReroute; restored.data = d;
            return restored;
        }
        return e;
    }).filter(e => e.source !== groupId && e.target !== groupId);
}

/* ── Context-menu builders ── */

/* Phase 3: read the live selection from the ReactFlow store (authoritative +
 * current, unlike React `nodes` state which lags a marquee drag by a frame). */
export function liveSelectedNonGroupIds(live: Node[]): string[] {
    return live
        .filter(n => n.selected && n.type !== 'groupNode')
        .map(n => n.id);
}

/* Shared position math for the pane / node / selection context menus:
 * canvas-relative x/y for the menu itself + flow coordinates for anything
 * the menu creates. */
export function menuPositionFromEvent(
    e: { clientX: number; clientY: number },
    bounds: DOMRect | null | undefined,
    rf: ReactFlowInstance | null,
): { x: number; y: number; flowX: number; flowY: number } {
    const offsetX = bounds ? e.clientX - bounds.left : e.clientX;
    const offsetY = bounds ? e.clientY - bounds.top : e.clientY;
    const flowPos = rf?.screenToFlowPosition({ x: e.clientX, y: e.clientY })
        ?? { x: offsetX, y: offsetY };
    return { x: offsetX, y: offsetY, flowX: flowPos.x, flowY: flowPos.y };
}
