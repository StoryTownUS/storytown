// @vitest-environment jsdom
/* ⤢ EXPAND on the REAL canvas (live bug, Axon 2026-12-09): on the Muybridge page Restyle's "⤢ Expand" opened nothing —
   the card's updateNodeData({ expanded: true }) arrived at MuybridgeNodeGraph's onNodesChange as a 'replace' and was
   dropped (fxNode wasn't in TOOL_CARD_TYPES). The old lock mounted a bare card with `expanded: true` already in its
   data, so it never went through the canvas. This mounts the REAL MuybridgeNodeGraph with every Change it card + every
   ToolCardShell card in the saved wiring (= a reload), CLICKS each card's Expand, and asserts the window is in the DOM;
   Esc closes it. Same rule for the version pick (v1 ▾ writes resultMediaKey the same way). No paid calls. */
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, afterEach, vi, beforeAll } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

vi.setConfig({ testTimeout: 30_000 });
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/studio-bridge/tool-engines', () => ({ toolEngines: () => [] }));
vi.mock('@/lib/studio-bridge/cell-facts', () => ({ cellBaseFacts: () => ({ gpu: false }) }));
// jsdom's pane is 0 × 0: the open-view camera would "fit" to zoom 0.02 (light cards, no buttons) — keep the camera still.
vi.mock('@/components/vpb/muybridge-row-layout', async (orig) => ({ ...(await orig<typeof import('@/components/vpb/muybridge-row-layout')>()), openViewDecision: () => 'keep' }));
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network in this test'); }));

import MuybridgeNodeGraph from '../components/vpb/MuybridgeNodeGraph';
import { useProjectStore } from '../stores/project-store';
import { TOOLS } from '../components/vpb/tool-manifest';
import { isChangeCard } from '../components/vpb/MuybridgeModifierNode';

beforeAll(() => {
    const g = globalThis as unknown as { ResizeObserver?: unknown };
    if (!g.ResizeObserver) g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
});

const noop = () => {};
const props = {
    orderedShots: [], motionStates: [], transitionStates: [], chainBreaks: new Set<number>(),
    cssAspect: '16 / 9', transferSourceIndex: null, performanceVideos: {}, generatingPerfTransfer: {},
    onUpdateMotion: noop, onGenerate: noop, onRetake: noop, onGenerateVoice: noop, onGenerateSfx: noop,
    onGenerateTalkingHead: noop, onFocus: noop, onStartTransfer: noop, onApplyTransfer: noop,
    onApplyTransferAll: noop, onDuplicate: noop, onRemove: noop, onPerformanceUpload: noop,
    onPerformanceRemove: noop, onGeneratePerfTransfer: noop, onToggleChainBreak: noop, onReorder: noop, onToast: noop,
} as unknown as React.ComponentProps<typeof MuybridgeNodeGraph>;

// Change it cards: fxNode (nodeKindForTool → 'fx'), read off the manifest — never a hand list.
const CHANGE = TOOLS.filter(isChangeCard).map(t => ({ id: `chg-${t.key}`, type: 'fxNode', data: { toolKey: t.key, toolParams: { preferredProvider: 'none|none' } } }));
const SHELL = ['mergeNode', 'matteNode', 'refineNode', 'upscaleNode', 'decompressNode', 'gradeNode'].map(type => ({ id: `t-${type}`, type, data: {} }));
const CARDS = [...CHANGE, ...SHELL];

let host: HTMLElement;
let root: Root | null = null;
const flush = async () => { await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

async function mountGraph() {
    useProjectStore.setState({
        isHydrated: true,
        project: {
            id: 'p-expand', name: 'Expand film',
            canvasWiring: { version: 2, positions: {}, edges: [], extras: CARDS.map((c, i) => ({ ...c, position: { x: 400 + i * 4, y: i * 4 } })) },
        } as never,
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(<MuybridgeNodeGraph {...props} />); });
    await flush(); await flush(); await flush();
}
afterEach(() => {
    act(() => { root?.unmount(); });
    root = null;
    document.body.innerHTML = '';
    useProjectStore.setState({ project: null } as never);
});

/** Bounded wait (2 s) for the window to show / go — a busy full run re-renders the canvas a beat later. */
async function waitFor(open: boolean): Promise<boolean> {
    const t0 = Date.now();
    while (!!document.querySelector('[data-testid="tool-expand"]') !== open) {
        if (Date.now() - t0 > 2000) return false;
        await act(async () => { await new Promise(r => setTimeout(r, 15)); });
    }
    return true;
}
const nodeEl = (id: string) => host.querySelector(`.react-flow__node[data-id="${id}"]`) as HTMLElement | null;

describe('⤢ Expand opens its window on the REAL Muybridge canvas', () => {
    it('every Change it card (fxNode) and every ToolCardShell card: click → window; Esc → closed', async () => {
        await mountGraph();
        expect(CHANGE.length).toBe(7);
        for (const c of CARDS) {
            const el = nodeEl(c.id);
            expect(el, `${c.id} on the canvas`).not.toBeNull();
            const btn = el!.querySelector('[data-testid="tool-expand-btn"]') as HTMLButtonElement;
            expect(btn, `${c.id} has ⤢ Expand`).not.toBeNull();
            expect(document.querySelector('[data-testid="tool-expand"]')).toBeNull();
            await act(async () => { btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
            expect(await waitFor(true), `${c.id}: Expand opened the window`).toBe(true);
            await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
            expect(await waitFor(false), `${c.id}: Esc closed it`).toBe(true);
        }
    });
});
