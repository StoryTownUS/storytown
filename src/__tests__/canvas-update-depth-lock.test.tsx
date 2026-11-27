// @vitest-environment jsdom
/* LOCK — the canvas never loops into "Maximum update depth exceeded" (Axon review 2026-11-13, see LOCKS.md).
   The crash (every open of a 78-card board, /muybridge): each card that flipped light↔full (canvas-speed.tsx) and
   every ToolCardShell that mounted called React Flow's `useUpdateNodeInternals` on its own → one rAF + one store
   write PER CARD in the same frame. Each write forced a sync commit while the canvas's setNodes (the dimension
   changes) was still pending; React counts every such commit as nested and throws past 50.
   Fix: `useBatchedNodeInternals` — every id asked for in one frame goes out in ONE call.
   This mounts 240 cards + tool cards through the real <ReactFlow> with a controlled onNodesChange → setNodes,
   crosses the light-card zoom both ways with real size changes, and runs rAF the way a browser does (all callbacks
   in one task, a microtask checkpoint after each — jsdom's own rAF has no checkpoint and would hide the bug). */
import './helpers/rf-jsdom-shim';
import React, { useEffect, useState } from 'react';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ReactFlow, ReactFlowProvider, Handle, Position, applyNodeChanges, useStoreApi, type Node, type NodeChange, type NodeProps } from '@xyflow/react';
import { speedNodeTypes, useBatchedNodeInternals, LOD_ZOOM } from '@/components/vpb/canvas-speed';

const N = 240, TOOLS = 60;
const thrown: unknown[] = [];

/* ── browser-faithful rAF: one task per frame, microtask checkpoint after every callback ── */
let frame: FrameRequestCallback[] = [];
const realRaf = window.requestAnimationFrame;
function fakeRaf(cb: FrameRequestCallback): number {
    frame.push(cb);
    if (frame.length === 1) setTimeout(async () => {
        const list = frame; frame = [];
        for (const f of list) {
            try { f(performance.now()); } catch (e) { thrown.push(e); }
            for (let i = 0; i < 8; i++) await Promise.resolve();   // the checkpoint (React's sync flush runs here)
        }
    }, 16);
    return frame.length;
}
/** Wait out frames + React's scheduler. */
const settle = async (ms = 400) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };

/* ── sizes: a node's box is its card's inline size (light box = lightSizeOf; full card = 300×200) ── */
function boxOf(el: HTMLElement): { w: number; h: number } {
    const card = el.classList.contains('react-flow__node') ? (el.firstElementChild as HTMLElement | null) : el;
    return { w: parseFloat(card?.style.width ?? '') || 0, h: parseFloat(card?.style.height ?? '') || 0 };
}
/** ResizeObserver: like a browser, one callback per frame for everything observed since. */
class FakeRO {
    private els = new Set<Element>(); private queued = false;
    constructor(private cb: ResizeObserverCallback) {}
    observe(el: Element) { this.els.add(el); if (!this.queued) { this.queued = true; setTimeout(() => { this.queued = false; this.cb([...this.els].map(target => ({ target }) as ResizeObserverEntry), this as unknown as ResizeObserver); }, 0); } }
    unobserve(el: Element) { this.els.delete(el); }
    disconnect() { this.els.clear(); }
}

function FullCard(_p: NodeProps) {
    return (
        <div className="full-card" style={{ width: 300, height: 200 }}>
            <Handle type="target" position={Position.Top} id="in" />
            <Handle type="source" position={Position.Bottom} id="out" />
        </div>
    );
}
/** A tool card the way ToolCardShell is: it re-reads its handles on mount. */
function ToolCard({ id }: NodeProps) {
    const update = useBatchedNodeInternals();
    useEffect(() => { update(id); }, [id, update]);
    return <div className="tool" style={{ width: 320, height: 260 }}><Handle type="target" position={Position.Top} id="finish-clip-in" /></div>;
}
const types = speedNodeTypes({ shot: FullCard, tool: ToolCard } as Record<string, React.ComponentType<NodeProps>>);
const initial: Node[] = Array.from({ length: N + TOOLS }, (_, i) => ({
    id: `n${i}`, type: i < N ? 'shot' : 'tool', position: { x: (i % 20) * 520, y: Math.floor(i / 20) * 700 }, data: {},
}));

let setNodesCalls = 0, appRenders = 0;
let store: ReturnType<typeof useStoreApi> | null = null;
function StoreTap() { store = useStoreApi(); return null; }
function Canvas() {
    appRenders++;
    const [nodes, setNodes] = useState(initial);
    const onNodesChange = (c: NodeChange[]) => { setNodesCalls++; setNodes(ns => applyNodeChanges(c, ns)); };
    return <ReactFlow nodes={nodes} edges={[]} onNodesChange={onNodesChange} nodeTypes={types} defaultViewport={{ x: 0, y: 0, zoom: LOD_ZOOM / 2 }} minZoom={0.02}><StoreTap /></ReactFlow>;
}

let errSpy: ReturnType<typeof vi.spyOn>;
const restore: Array<() => void> = [];
beforeAll(() => {
    window.requestAnimationFrame = fakeRaf;
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = FakeRO;
    for (const k of ['offsetWidth', 'offsetHeight'] as const) {
        const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)!;
        Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get(this: HTMLElement) { const b = boxOf(this); return k === 'offsetWidth' ? b.w : b.h; } });
        restore.push(() => Object.defineProperty(HTMLElement.prototype, k, d));
    }
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => { window.requestAnimationFrame = realRaf; restore.forEach(f => f()); errSpy.mockRestore(); });

describe('canvas: no update-depth loop when hundreds of cards flip or mount at once', () => {
    it(`${N} cards + ${TOOLS} tool cards cross the light-card zoom both ways, sizes change — bounded, no loop`, async () => {
        const host = document.createElement('div'); document.body.appendChild(host);
        const root = createRoot(host);
        act(() => { root.render(<ReactFlowProvider><Canvas /></ReactFlowProvider>); });
        await settle();
        expect(document.querySelectorAll('[data-lite]').length).toBe(N + TOOLS);      // zoomed out: all light
        const loopErrors = () => [
            ...errSpy.mock.calls.map(c => c.map(String).join(' ')).filter(t => /Maximum update depth/.test(t)),
            ...thrown.map(String),
        ];
        const zoomTo = async (z: number) => {
            const before = setNodesCalls;
            act(() => { store!.setState({ transform: [0, 0, z] }); });
            await settle();
            expect(loopErrors()).toEqual([]);                                            // the crash itself
            return setNodesCalls - before;
        };
        for (let round = 0; round < 3; round++) {
            const inCalls = await zoomTo(1);                                             // light → full (+ tool cards mount)
            expect(document.querySelectorAll('.full-card').length).toBe(N);
            expect(inCalls).toBeLessThanOrEqual(6);                                      // was one per card
            const outCalls = await zoomTo(LOD_ZOOM / 2);                                 // full → light
            expect(document.querySelectorAll('[data-lite]').length).toBe(N + TOOLS);
            expect(outCalls).toBeLessThanOrEqual(6);
        }
        // the full sizes really reached React Flow (dimension changes flowed through setNodes)
        expect(store!.getState().nodeLookup.get('n0')?.measured).toEqual({ width: 300, height: 200 });
        expect(appRenders).toBeLessThan(80);
        expect(loopErrors()).toEqual([]);
        act(() => { root.unmount(); }); host.remove();
    }, 60_000);

    it('every card on the canvas re-reads handles through the ONE batched door (no per-card useUpdateNodeInternals)', () => {
        const dir = resolve(__dirname, '../components/vpb');
        const offenders = readdirSync(dir).filter(f => /\.tsx?$/.test(f) && f !== 'canvas-speed.tsx')
            .filter(f => /useUpdateNodeInternals\s*\(/.test(readFileSync(resolve(dir, f), 'utf8')));
        expect(offenders).toEqual([]);
        expect(readFileSync(resolve(dir, 'ToolCardShell.tsx'), 'utf8')).toMatch(/useBatchedNodeInternals\(\)/);
    });
});
