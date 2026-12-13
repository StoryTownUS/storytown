// @vitest-environment jsdom
/* REIMAGINE CARD lock (Axon live check 2026-12-09, after cc/change-cards-fix). On the REAL MuybridgeNodeGraph:
   a) a FRESH Reimagine card starts on an engine that IS on its Model list (was: the decider's best for ALL
      video-to-video → a Restyle engine → "not available any more — pick another");
   b) ⤢ Expand shows the Guide Frames strip when the picked engine takes guide frames (grid guideFramesOf — Luma Ray 3.2);
   c) no leftover rows: no "auto" word, no "720p", no second "Engine" row; Luma's own settings only when Luma is picked.
   No paid calls (fetch throws). */
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, afterEach, vi, beforeAll } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';

vi.setConfig({ testTimeout: 30_000 });
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ALL: TruthContext = { keyBag: new Set(['falKey', 'runwayKey', 'lumaKey', 'klingAccessKey', 'klingSecretKey', 'akoolKey', 'higgsfieldKey', 'replicateKey', 'googleKey']), gpuReachable: false, today: '2026-12-09' };
vi.mock('@/lib/studio-bridge/browser-truth', async (orig) => ({ ...(await orig<typeof import('@/lib/studio-bridge/browser-truth')>()),
    browserTruthContext: () => ALL, browserTruthContextNow: async () => ALL }));
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/components/vpb/muybridge-row-layout', async (orig) => ({ ...(await orig<typeof import('@/components/vpb/muybridge-row-layout')>()), openViewDecision: () => 'keep' }));
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network in this test'); }));

import MuybridgeNodeGraph from '../components/vpb/MuybridgeNodeGraph';
import { useProjectStore } from '../stores/project-store';
import { TOOL_BY_KEY } from '../components/vpb/tool-manifest';
import { changeEngineRows } from '../components/vpb/change-card-facts';
import { guideFramesOf } from '../lib/studio-bridge/grid';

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

const TOOL = TOOL_BY_KEY['performance-reimagine']!;
const LUMA = 'luma-ray|ray-3.2';
let host: HTMLElement;
let root: Root | null = null;
const tick = async (ms = 15) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };

async function mountWith(toolParams?: Record<string, unknown>) {
    useProjectStore.setState({
        isHydrated: true,
        project: {
            id: 'p-reimagine', name: 'Reimagine film',
            canvasWiring: { version: 2, positions: {}, edges: [], extras: [{ id: 'reim', type: 'fxNode', position: { x: 400, y: 0 }, data: { toolKey: 'performance-reimagine', ...(toolParams ? { toolParams } : {}) } }] },
        } as never,
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(<MuybridgeNodeGraph {...props} />); });
    await tick(0); await tick(0); await tick(0);
}
afterEach(() => {
    act(() => { root?.unmount(); });
    root = null;
    document.body.innerHTML = '';
    useProjectStore.setState({ project: null } as never);
});
const card = () => host.querySelector('.react-flow__node[data-id="reim"]') as HTMLElement;
const modelValue = () => (card().querySelector('[data-testid="change-model"]') as HTMLElement | null)?.getAttribute('data-value')
    ?? (card().querySelector('[data-testid="change-model"]') as HTMLSelectElement | null)?.value ?? '';
const savedEngine = () => String(((useProjectStore.getState().project as { canvasWiring?: { extras?: Array<{ id: string; data?: { toolParams?: { preferredProvider?: string } } }> } } | null)
    ?.canvasWiring?.extras?.find(e => e.id === 'reim')?.data?.toolParams?.preferredProvider) ?? '');
async function until(f: () => boolean, ms = 4000): Promise<boolean> {
    const t0 = Date.now();
    while (!f()) { if (Date.now() - t0 > ms) return false; await tick(); }
    return true;
}
async function expand() {
    const btn = card().querySelector('[data-testid="tool-expand-btn"]') as HTMLButtonElement;
    await act(async () => { btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
    expect(await until(() => !!document.querySelector('[data-testid="tool-expand"]')), 'Expand opened').toBe(true);
    await tick(50);
    return document.querySelector('[data-testid="tool-expand"]') as HTMLElement;
}
const noLeftovers = (el: HTMLElement) => {
    const t = el.textContent ?? '';
    expect(t).not.toMatch(/\bauto\b/i);
    expect(t).not.toMatch(/720p/);
    expect(t).not.toMatch(/not available any more/);
    const labels = [...el.querySelectorAll('.muybridge-tool-param-label')].map(l => l.textContent?.trim());
    expect(labels).not.toContain('Engine');
    expect(labels).not.toContain('Resolution');
    expect(labels).not.toContain('Level');
};

describe('Reimagine card on the real canvas', () => {
    it('a) a fresh card starts on an engine ON its Model list (usable), b/c) Expand: no leftovers, strip iff the engine takes frames', async () => {
        await mountWith();
        const listed = changeEngineRows(TOOL, ALL, '').filter(r => r.usable).map(r => r.id);
        expect(await until(() => !!modelValue() || !!savedEngine()), 'the card picked an engine').toBe(true);
        const engine = modelValue() || savedEngine();
        expect(listed, `fresh card engine ${engine}`).toContain(engine);
        noLeftovers(card());
        const win = await expand();
        noLeftovers(win);
        expect(!!win.querySelector('[data-testid="guide-frames"]')).toBe(!!guideFramesOf(engine));
    });

    it('b/c) on Luma Ray 3.2: Guide Frames strip (0/64, 121 frames) + Luma\'s own Preservation, its default named, no "auto"', async () => {
        expect(guideFramesOf(LUMA)).toMatchObject({ kind: 'pinned', max: 64 });
        await mountWith({ preferredProvider: LUMA, prompt: 'moonlit courtyard' });
        const win = await expand();
        const strip = win.querySelector('[data-testid="guide-frames"]') as HTMLElement;
        expect(strip, 'Guide Frames strip').not.toBeNull();
        expect(strip.textContent).toMatch(/Guide Frames/);
        expect(strip.textContent).toMatch(/0\s*\/\s*64/);
        noLeftovers(win);
        const labels = [...win.querySelectorAll('.muybridge-tool-param-label')].map(l => l.textContent?.trim());
        // CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): Luma's own list from its manifest — "Keep original" (the 9 strength
        // bands, the owner's words), untouched = Luma's default ("Maker default"), the controls under More settings.
        expect(labels).toContain('Keep original');
        expect(win.textContent).toMatch(/Maker default/);
        // order: monitor → guide frames → source → model → words → settings → size
        const ctl = [...win.querySelectorAll('.tool-expand__controls > [data-row]')].map(e => (e as HTMLElement).dataset.row);
        expect(ctl.slice(0, 4)).toEqual(['source', 'model', 'words', 'settings']);
    });

    it('c) on a non-Luma engine: no Luma settings rows', async () => {
        const rows = changeEngineRows(TOOL, ALL, '');
        const other = rows.find(r => r.usable && !r.id.startsWith('luma-ray|'))?.id;
        expect(other, JSON.stringify(rows.map(r => [r.id, r.usable, r.reason]))).toBeTruthy();
        await mountWith({ preferredProvider: other });
        const labels = [...card().querySelectorAll('.muybridge-tool-param-label')].map(l => l.textContent?.trim());
        expect(labels).not.toContain('Keep original');
        expect(labels).not.toContain('Follow pose');
        expect(labels).not.toContain('HDR');
        noLeftovers(card());
    });
});
