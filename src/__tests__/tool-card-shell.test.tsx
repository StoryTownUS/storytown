// @vitest-environment jsdom
/* TOOLS-B3 — the tool cards drawn by ToolCardShell (owner mockup tools-nodes/template.html).
   Real jsdom renders THROUGH <ReactFlow> (like merge-card-component.test.tsx) so handles,
   `useEdges` and `updateNodeData` behave as on the canvas.
   jsdom has no layout, so offsetTop/offsetHeight/offsetParent are stubbed with a tiny fake
   layout (rows stacked 20px apart, preview at a fixed spot) — the shell must place each input
   handle INSIDE its own row's [offsetTop, offsetTop+offsetHeight] range, computed from the row,
   never a % guess. */

import './helpers/rf-jsdom-shim';
import React from 'react';
import { stPick, stOptions } from './st-select-helpers';
import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ReactFlow, ReactFlowProvider, type Node, type Edge } from '@xyflow/react';
import MuybridgeMergeNode from '../components/vpb/MuybridgeMergeNode';
import MuybridgeMatteNode from '../components/vpb/MuybridgeMatteNode';
import { MERGE_HANDLES, MATTE_HANDLES } from '../components/vpb/muybridge-connect';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/hooks/use-app-toast', () => ({
    appToast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/lib/studio-bridge/browser-truth', () => ({ browserTruthContext: () => ({}) }));
vi.mock('@/lib/studio-bridge/tool-engines', () => ({
    toolEngines: () => [
        { name: 'LTX-2.5 Alpha Gen', manifestId: 'comfy', modelId: 'ltx-alpha', doorName: 'GPU', cell: {}, truth: { usable: true, proven: true } },
        { name: 'Bria Video Background', manifestId: 'fal', modelId: 'bria-bg', doorName: 'Key', cell: {}, truth: { usable: false, proven: false, reason: 'no key' } },
    ],
}));

/* ── fake layout ─────────────────────────────────────────────────────────── */
const ROW_TOP0 = 200, ROW_STEP = 20, ROW_H = 16;
const PREVIEW_TOP = 60, PREVIEW_H = 120;
const FOLD_TOP = 190, FOLD_H = 18; // TOOLS-B6: every section link sits here in the fake layout
const proto = HTMLElement.prototype;
const saved = {
    offsetTop: Object.getOwnPropertyDescriptor(proto, 'offsetTop')!,
    offsetHeight: Object.getOwnPropertyDescriptor(proto, 'offsetHeight')!,
    offsetParent: Object.getOwnPropertyDescriptor(proto, 'offsetParent')!,
};
function rowIndex(el: HTMLElement): number {
    const card = el.closest('.tool-card');
    return card ? [...card.querySelectorAll('[data-tc-row]')].indexOf(el) : -1;
}
beforeAll(() => {
    Object.defineProperty(proto, 'offsetTop', {
        configurable: true,
        get(this: HTMLElement) {
            if (this.hasAttribute('data-tc-row')) return ROW_TOP0 + rowIndex(this) * ROW_STEP;
            if (this.hasAttribute('data-tc-preview')) return PREVIEW_TOP;
            if (this.hasAttribute('data-tc-fold')) return FOLD_TOP;
            return 0;
        },
    });
    Object.defineProperty(proto, 'offsetHeight', {
        configurable: true,
        get(this: HTMLElement) {
            if (this.hasAttribute('data-tc-row')) return ROW_H;
            if (this.hasAttribute('data-tc-fold')) return FOLD_H;
            if (this.hasAttribute('data-tc-preview')) return PREVIEW_H;
            return 0;
        },
    });
    Object.defineProperty(proto, 'offsetParent', {
        configurable: true,
        get(this: HTMLElement) { return this.parentElement?.closest('.tool-card') ?? null; },
    });
});
afterAll(() => {
    Object.defineProperty(proto, 'offsetTop', saved.offsetTop);
    Object.defineProperty(proto, 'offsetHeight', saved.offsetHeight);
    Object.defineProperty(proto, 'offsetParent', saved.offsetParent);
});

/* ── mount ───────────────────────────────────────────────────────────────── */
function Plate() { return <div className="plate">plate</div>; }
const nodeTypes = { mergeNode: MuybridgeMergeNode, matteNode: MuybridgeMatteNode, plateNode: Plate };

let host: HTMLElement;
let root: Root | null = null;
function mount(nodes: Node[], edges: Edge[] = []) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
        root!.render(
            <ReactFlowProvider>
                <div style={{ width: 1200, height: 800 }}>
                    <ReactFlow nodeTypes={nodeTypes} defaultNodes={nodes} defaultEdges={edges} />
                </div>
            </ReactFlowProvider>,
        );
    });
    return host;
}
/** open-speed (2026-11-13): a card measures its rows in the NEXT frame's batch (card/observe-size), never during
 *  mount — wait that frame before reading handle tops. */
const nextFrame = () => act(async () => { await new Promise(r => setTimeout(r, 40)); });
afterEach(() => {
    act(() => { root?.unmount(); });
    root = null;
    document.body.innerHTML = '';
    vi.clearAllMocks();
});

function handleTop(el: HTMLElement, handleId: string): number {
    const h = el.querySelector(`[data-tc-handle="${handleId}"]`) as HTMLElement | null;
    expect(h, `handle ${handleId} rendered`).not.toBeNull();
    expect(h!.style.top, `handle ${handleId} has a measured px top`).toMatch(/px$/);
    return parseFloat(h!.style.top);
}

describe('ToolCardShell — Merge card (mockup MERGE)', () => {
    const mergeNode: Node = { id: 'merge-1', type: 'mergeNode', position: { x: 400, y: 0 }, data: {} };

    it('renders the mockup sections: head NAME · TOOL, preview, INPUTS + COMPOSITE, foot', () => {
        const el = mount([mergeNode]);
        const card = el.querySelector('.tool-card.merge-node') as HTMLElement;
        expect(card).not.toBeNull();
        expect(card.querySelector('.tool-card__name')!.textContent).toBe('Merge');
        expect(card.querySelector('.tool-card__kind')!.textContent).toBe('tool');
        expect(card.querySelector('[data-tc-preview]')).not.toBeNull();
        const heads = [...card.querySelectorAll('[data-tc-fold]')].map(x => x.textContent);
        expect(heads).toEqual(['Inputs▸', 'Composite▸', 'Output▸']); // TOOLS-B8: + Output // TOOLS-B6: links, all folded at start
        const labels = [...card.querySelectorAll('.tool-card__k')].map(x => x.textContent);
        expect(labels).toEqual(['Foreground', 'Background', 'Matte', 'Mode', 'Opacity', 'Edge soften', 'Edge shrink / grow', 'Position', 'Scale', 'Remove green spill', 'Spill mix', 'Spill expand', 'Screen edge shrink', 'Format', 'Quality', 'Size']);
        const units = [...card.querySelectorAll('.tool-card__v > u')].map(x => x.textContent);
        expect(units).toEqual(['%', 'px', 'px', 'x', 'y', '%', 'px']); // rehearsal 5: + Screen edge shrink
        // Opacity/Scale shown as % of the engine's 0..1 / ×1 values
        expect((card.querySelector('input[aria-label="Opacity"]') as HTMLInputElement).value).toBe('100');
        expect((card.querySelector('input[aria-label="Scale"]') as HTMLInputElement).value).toBe('100');
        expect(card.querySelector('.tool-card__foot')!.textContent).toContain('Properties');
        expect(card.querySelector('.tool-card__go')!.textContent).toBe('Make it');
        // no boxed old look left behind
        expect(card.querySelector('.mb-tool-card__ports, .mb-tool-card__port-label')).toBeNull();
    });

    it('each INPUTS handle sits inside its OWN row (top from the row, not a % guess)', async () => {
        // INPUTS opened (saved in the card data) → handles follow their rows.
        const el = mount([{ ...mergeNode, data: { openSections: ['inputs'] } }]);
        await nextFrame();
        const card = el.querySelector('.tool-card.merge-node') as HTMLElement;
        const pairs: Array<[string, string]> = [['fg', MERGE_HANDLES.fgIn], ['bg', MERGE_HANDLES.bgIn], ['matte', MERGE_HANDLES.matteIn]];
        for (const [rowKey, handleId] of pairs) {
            const row = card.querySelector(`[data-tc-row="${rowKey}"]`) as HTMLElement;
            const top = handleTop(card, handleId);
            expect(top).toBeGreaterThanOrEqual(row.offsetTop);
            expect(top).toBeLessThanOrEqual(row.offsetTop + row.offsetHeight);
            expect(top).toBe(row.offsetTop + row.offsetHeight / 2);
        }
        // three different rows → three different heights, top-to-bottom in row order
        const tops = pairs.map(([, h]) => handleTop(card, h));
        expect(tops[0]).toBeLessThan(tops[1]);
        expect(tops[1]).toBeLessThan(tops[2]);
        // output on the right, level with the preview's centre
        expect(handleTop(card, MERGE_HANDLES.clipOut)).toBe(PREVIEW_TOP + PREVIEW_H / 2);
        expect(card.querySelector(`[data-tc-handle="${MERGE_HANDLES.clipOut}"]`)!.className).toContain('react-flow__handle-right');
    });

    it('TOOLS-B6: INPUTS folded → the 3 input handles stack level with the INPUTS link (still 3 handles)', async () => {
        const el = mount([mergeNode]);
        await nextFrame();
        const card = el.querySelector('.tool-card.merge-node') as HTMLElement;
        const mid = FOLD_TOP + FOLD_H / 2;
        const tops = [MERGE_HANDLES.fgIn, MERGE_HANDLES.bgIn, MERGE_HANDLES.matteIn].map(h => handleTop(card, h));
        expect(tops).toEqual([mid - 7, mid, mid + 7]);
        // output stays level with the preview
        expect(handleTop(card, MERGE_HANDLES.clipOut)).toBe(PREVIEW_TOP + PREVIEW_H / 2);
    });

    it("INPUTS shows the wired source's name, 'not connected' otherwise", () => {
        const el = mount(
            [{ id: 'plate-1', type: 'plateNode', position: { x: 0, y: 0 }, data: { name: "Rosie's diner" } }, mergeNode],
            [{ id: 'e1', source: 'plate-1', target: 'merge-1', targetHandle: MERGE_HANDLES.bgIn }],
        );
        const card = el.querySelector('.tool-card.merge-node') as HTMLElement;
        expect(card.querySelector('[data-tc-row="bg"] .tool-card__v')!.textContent).toBe("Rosie's diner");
        expect(card.querySelector('[data-tc-row="fg"] .tool-card__v')!.textContent).toBe('not connected');
    });

    it("'Make it' with nothing wired shows the error ON the card (loud, in flow)", async () => {
        const el = mount([mergeNode]);
        const btn = el.querySelector('.tool-card.merge-node .tool-card__go') as HTMLButtonElement;
        await act(async () => {
            btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await Promise.resolve();
            await Promise.resolve();
        });
        const err = el.querySelector('.tool-card.merge-node .tool-card__error');
        expect(err, 'the card must show a loud error').not.toBeNull();
        expect(err!.textContent).toMatch(/Merge:/);
        const { appToast } = await import('@/hooks/use-app-toast');
        expect(appToast.error).toHaveBeenCalled();
    });
});

describe('ToolCardShell — Matte card (mockup ALPHA GEN)', () => {
    const matteNode: Node = { id: 'matte-1', type: 'matteNode', position: { x: 0, y: 0 }, data: {} };

    it('renders Engine row (from toolEngines), preview, Strength slider centred on the default, Picks', async () => {
        const el = mount([matteNode]);
        await nextFrame();
        const card = el.querySelector('.tool-card.matte-node') as HTMLElement;
        expect(card.querySelector('.tool-card__name')!.textContent).toBe('Alpha Gen');
        const engine = stPick(card, 'Alpha Gen engine')!;
        expect(engine).not.toBeNull();
        const opts = (await stOptions(engine)).filter(o => o.value).map(o => [o.text, o.disabled]);
        // GRAYED-MENUS lock (2026-11-11): the locked engine stays listed, grayed, with what unlocks it.
        expect(opts).toEqual([['LTX-2.5 Alpha Gen', false], ['Bria Video Background · Key — no key', true]]);
        expect(card.querySelector('[data-tc-preview]')).not.toBeNull();
        const slider = card.querySelector('input[type="range"][aria-label="Strength"]') as HTMLInputElement;
        expect(slider).not.toBeNull();
        // centred on the maker default: default value is the exact middle of the range
        expect(Number(slider.value)).toBe((Number(slider.min) + Number(slider.max)) / 2);
        expect(card.querySelector('.tool-card__tick')).not.toBeNull();
        expect(card.querySelector('[data-tc-row="picks"]')!.textContent).toContain('main subject');
        // in (clip) on the left, out (matte) on the right, level with the preview
        expect(card.querySelector(`[data-tc-handle="${MATTE_HANDLES.clipIn}"]`)!.className).toContain('react-flow__handle-left');
        expect(card.querySelector(`[data-tc-handle="${MATTE_HANDLES.matteOut}"]`)!.className).toContain('tool-card__port--matte');
        expect(handleTop(card, MATTE_HANDLES.matteOut)).toBe(PREVIEW_TOP + PREVIEW_H / 2);
        const inTop = handleTop(card, MATTE_HANDLES.clipIn);
        expect(inTop).toBeGreaterThanOrEqual(PREVIEW_TOP);
        expect(inTop).toBeLessThanOrEqual(PREVIEW_TOP + PREVIEW_H);
    });

    it("'Make it' with no engine picked shows the error on the card", async () => {
        const el = mount([matteNode]);
        const btn = el.querySelector('.tool-card.matte-node .tool-card__go') as HTMLButtonElement;
        await act(async () => {
            btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await Promise.resolve();
            await Promise.resolve();
        });
        // ltx-alpha-gen-api (owner 2026-11-27): a card with no pick takes the first usable engine, so with one
        // usable here the next loud error is the missing clip; with none it is "pick an engine first".
        expect(el.querySelector('.tool-card.matte-node .tool-card__error')!.textContent).toMatch(/Matte: (pick an engine|connect a clip) first/);
    });
});
