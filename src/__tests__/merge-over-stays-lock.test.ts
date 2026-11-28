// @vitest-environment jsdom
/**
 * rehearsal 3 G1 (2026-11-28) — LOCKS.md row "Merge over: the card stays". "Merge over…" added the Merge card, then it
 * vanished: the canvas door queued `setNodes(prev => [...prev, card])`, and `mergeOverFromMatte`'s very next
 * `updateCardData(matte, {error: undefined})` built a list from the stale `nodesRef` and overwrote the add.
 * This drives the REAL canvas write path — `makeMergeOverAdder` (what MuybridgeNodeGraph registers) + the real
 * `makeToolCardRunDeps` (the card/AD run deps) + the real `planMergeOver` / `dressEdge` / React Flow `addEdge` —
 * against a React-like state that applies queued updates only at "render" (then copies state → refs, like the canvas).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addEdge, type Edge, type Node } from '@xyflow/react';
import { mergeOverFromMatte, type MergeOverDeps } from '@/components/vpb/ltx/matte-card-run';
import { planMergeOver } from '@/components/vpb/ltx/tool-card-door';
import { makeMergeOverAdder, makeToolCardRunDeps } from '@/components/vpb/ltx/tool-card-run-deps';
import { dressEdge } from '@/components/vpb/muybridge-edges';
import { MATTE_HANDLES, MERGE_HANDLES } from '@/components/vpb/muybridge-connect';

const LTX_CUT = 'finishing:video-matte:fal-ltx-alpha-gen:1';

/** React's useState in miniature: a setter queues (value or updater); `render()` applies the queue in order and,
 *  like MuybridgeNodeGraph (nodesRef.current = nodes on every render), copies state into the ref. */
function reactish<T>(initial: T[]) {
    let state = initial;
    const ref = { current: initial };
    const queue: Array<T[] | ((p: T[]) => T[])> = [];
    const set = (v: T[] | ((p: T[]) => T[])) => { queue.push(v); };
    const render = () => { for (const u of queue.splice(0)) state = typeof u === 'function' ? u(state) : u; ref.current = state; };
    return { ref, set, render, get: () => state };
}

describe('G1 — the Merge card made by "Merge over…" stays on the canvas', () => {
    it('after Merge over the Merge card + its 3 wires exist; a later card-data update does not remove it', async () => {
        const nodes = reactish<Node>([
            { id: 'segment-leo', type: 'segmentNode', position: { x: 0, y: 0 }, data: {} },
            { id: 'segment-1j', type: 'segmentNode', position: { x: 0, y: 400 }, data: {} },
            { id: 'matte-1', type: 'matteNode', position: { x: 600, y: 0 }, data: { resultMediaKey: LTX_CUT, resultMatteKey: `${LTX_CUT}:matte`, error: 'old' } },
        ]);
        const edges = reactish<Edge>([{ id: 'e0', source: 'segment-leo', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn }]);
        const run = makeToolCardRunDeps(nodes.ref, edges.ref, nodes.set, () => undefined);
        const adder = makeMergeOverAdder(nodes.ref, edges.ref, nodes.set, edges.set, () => {}, planMergeOver, dressEdge, addEdge);
        const deps: MergeOverDeps = {
            ...run,
            findShot: () => ({ ok: true, segmentId: '1j', name: 'Shot 1J' }),
            addMergeOver: adder,
            seeThrough: async () => { throw new Error('not for LTX'); },
            matteFromAlpha: async () => { throw new Error('not for LTX'); },
        };
        const r = await mergeOverFromMatte('matte-1', 'Shot 1J', deps);
        if (!r.ok) throw new Error(r.error);
        nodes.render(); edges.render();
        const merge = nodes.get().find((n) => n.id === r.cardId);
        expect(merge?.type).toBe('mergeNode');
        expect(nodes.get().find((n) => n.id === 'matte-1')?.data.error).toBeUndefined();
        const wires = edges.get().filter((e) => e.target === r.cardId);
        expect(Object.fromEntries(wires.map((e) => [e.targetHandle, e.source]))).toEqual({
            [MERGE_HANDLES.fgIn]: 'segment-leo', [MERGE_HANDLES.matteIn]: 'matte-1', [MERGE_HANDLES.bgIn]: 'segment-1j',
        });
        // a later card-data update (any card) keeps it
        run.updateCardData('matte-1', { label: 'x' });
        nodes.render();
        expect(nodes.get().some((n) => n.id === r.cardId)).toBe(true);
        expect(edges.get().filter((e) => e.target === r.cardId)).toHaveLength(3);
    });

    it('the canvas registers the shared door (never an inline setNodes(prev => …) add again)', () => {
        const g = readFileSync(join(__dirname, '..', 'components/vpb/MuybridgeNodeGraph.tsx'), 'utf8');
        expect(g).toMatch(/const handleMergeOver = useMemo\(\(\) => makeMergeOverAdder\(nodesRef, edgesRef, setNodes, setEdges/);
        expect(g).not.toMatch(/setNodes\(prev => \[\.\.\.prev, plan\.node\]\)/);
    });
});
