// @vitest-environment jsdom
/* TOOLS-B1 fix 2 (live check, t_efb8dce6) — Axon's LIVE check found "Make it" with nothing
   wired on the Merge card shows NOTHING: no error on the card, no toast. This is a REAL jsdom
   render of `MuybridgeMergeNode` inside a `ReactFlowProvider` (its <Handle>s need the store
   context) + a real click on the "Make it" button, so it fails if the card's error path ever
   stops reaching the DOM (house law: loud errors, never a silent catch). */

import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ReactFlow, ReactFlowProvider, type Node } from '@xyflow/react';
import MuybridgeMergeNode from '../components/vpb/MuybridgeMergeNode';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/hooks/use-app-toast', () => ({
    appToast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

const nodeTypes = { mergeNode: MuybridgeMergeNode };

let host: HTMLElement;
let root: Root | null = null;

/** Mounts the card THROUGH a real `<ReactFlow>` renderer (not a bare component render) —
 *  `updateNodeData` only round-trips into the card's `data` prop when React Flow's own
 *  NodeRenderer owns the node, exactly like the real canvas. A bare
 *  `<MuybridgeMergeNode data={...}/>` render (as the sibling import-node test does) never
 *  sees `updateNodeData` writes, so it can't catch this bug. */
function mount() {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const initialNodes: Node[] = [{ id: 'merge-1', type: 'mergeNode', position: { x: 0, y: 0 }, data: {} }];
    act(() => {
        root!.render(
            <ReactFlowProvider>
                <div style={{ width: 800, height: 600 }}>
                    <ReactFlow nodeTypes={nodeTypes} defaultNodes={initialNodes} edges={[]} />
                </div>
            </ReactFlowProvider>,
        );
    });
    return host;
}

afterEach(() => {
    act(() => { root?.unmount(); });
    root = null;
    document.body.innerHTML = '';
    vi.clearAllMocks();
});

describe('MuybridgeMergeNode — "Make it" with nothing wired must be LOUD (TOOLS-B1 fix 2)', () => {
    it('clicking Make it with no inputs shows the refusal message on the card', async () => {
        const el = mount();
        const btn = el.querySelector('.mb-tool-card__make-it') as HTMLButtonElement;
        expect(btn).not.toBeNull();
        await act(async () => {
            btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            // the handler is async — let its microtasks/finally settle
            await Promise.resolve();
            await Promise.resolve();
        });
        const errorEl = el.querySelector('.mb-tool-card__error');
        expect(errorEl, 'the card must show a loud error, never nothing').not.toBeNull();
        expect(errorEl!.textContent).toMatch(/Merge:/);
    });

    it('also fires a toast with the same message (house law: card + toast, never one alone)', async () => {
        const { appToast } = await import('@/hooks/use-app-toast');
        const el = mount();
        const btn = el.querySelector('.mb-tool-card__make-it') as HTMLButtonElement;
        await act(async () => {
            btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(appToast.error).toHaveBeenCalled();
        expect((appToast.error as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatch(/Merge:/);
    });
});
