'use client';

import { markUndoable, unmarkUndoable, reportUndo } from '@/lib/undo/undo-order';
import { useCallback, useRef } from 'react';
import type { Node, Edge } from '@xyflow/react';

interface Snapshot {
    nodes: Node[];
    edges: Edge[];
}

const MAX_HISTORY = 30;

/**
 * Lightweight undo/redo for ReactFlow node graphs.
 * Call `takeSnapshot()` before any state-changing operation.
 * Call `undo()`/`redo()` to restore previous/next state.
 */
export function useUndoRedo(
    setNodes: (updater: (nodes: Node[]) => Node[]) => void,
    setEdges: (updater: (edges: Edge[]) => Edge[]) => void,
    getNodes: () => Node[],
    getEdges: () => Edge[],
) {
    const past = useRef<Snapshot[]>([]);
    const future = useRef<Snapshot[]>([]);

    const takeSnapshot = useCallback(() => {
        past.current.push({
            nodes: getNodes().map(n => ({ ...n, position: { ...n.position } })),
            edges: getEdges().map(e => ({ ...e })),
        });
        if (past.current.length > MAX_HISTORY) past.current.shift();
        markUndoable('canvas'); // one app-wide undo order (lib/undo/undo-order.ts)
        future.current = []; // clear redo stack on new action
    }, [getNodes, getEdges]);

    const undo = useCallback(() => {
        const prev = past.current.pop();
        if (!prev) return;
        unmarkUndoable('canvas');
        reportUndo({ system: 'canvas', kind: 'undo', ok: true, message: 'Undid the last canvas change.' });

        // Save current state to redo
        future.current.push({
            nodes: getNodes().map(n => ({ ...n, position: { ...n.position } })),
            edges: getEdges().map(e => ({ ...e })),
        });

        setNodes(() => prev.nodes);
        setEdges(() => prev.edges);
    }, [getNodes, getEdges, setNodes, setEdges]);

    const redo = useCallback(() => {
        const next = future.current.pop();
        if (!next) return;
        markUndoable('canvas');
        reportUndo({ system: 'canvas', kind: 'redo', ok: true, message: 'Redid a canvas change.' });

        // Save current state to undo
        past.current.push({
            nodes: getNodes().map(n => ({ ...n, position: { ...n.position } })),
            edges: getEdges().map(e => ({ ...e })),
        });

        setNodes(() => next.nodes);
        setEdges(() => next.edges);
    }, [getNodes, getEdges, setNodes, setEdges]);

    const canUndo = () => past.current.length > 0;
    const canRedo = () => future.current.length > 0;

    return { takeSnapshot, undo, redo, canUndo, canRedo };
}
