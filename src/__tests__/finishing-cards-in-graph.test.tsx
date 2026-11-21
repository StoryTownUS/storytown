// @vitest-environment jsdom
/* TOOLS-B4 — the three finishing tool cards (Refine Details / Upscale / Decompression)
   rendered INSIDE the real MuybridgeNodeGraph (not alone): the card is added the way the
   owner adds it (right-click the canvas → Tools → <card>), then
     - a setting changed on the card STICKS (the TOOL_CARD_TYPES freeze trap),
     - Make it with nothing wired shows the error ON the card,
     - the Engine row comes only from toolEngines(job): a GPU engine is greyed
       "needs your GPU (not connected)"; a job with no engine says "no engine yet" and
       Make it is disabled with that reason,
     - one clip in + one clip out, no gold order ports. */

import './helpers/rf-jsdom-shim';
import React from 'react';
import { stPick, stOptions, stChoose, stValue } from './st-select-helpers';
// A whole canvas mount + real drop-down open/close cycles: ~0.5 s alone, several s on a busy full run — genuinely slow, 20 s.
vi.setConfig({ testTimeout: 20_000 });
import { describe, it, expect, afterEach, vi, beforeAll } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { interrupt } from 'd3-transition';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/hooks/use-app-toast', () => ({
    appToast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/studio-bridge/browser-truth', () => ({ browserTruthContext: () => ({}) }));
const runFinishingTool = vi.fn();
vi.mock('@/lib/studio-bridge/finishing-tool', () => ({
    runFinishingTool: (...a: unknown[]) => runFinishingTool(...a),
    resumeFinishingTool: vi.fn(),
    FinishingJobLinkLostError: class extends Error {},
    FinishingToolBugError: class extends Error {},
}));
vi.mock('@/lib/studio-bridge/tool-engines', () => ({
    // refine has one keyed engine + one GPU engine (not connected); upscale has one; decompress none.
    toolEngines: (job: string) => {
        if (job === 'refine') return [
            { name: 'Topaz Refine', manifestId: 'fal', modelId: 'topaz-refine', doorName: 'fal', cell: {}, truth: { usable: true, proven: true, status: 'ok', label: 'ready', reason: '' } },
            { name: 'SeedVR2', manifestId: 'comfy', modelId: 'seedvr2', doorName: 'ComfyUI', cell: {}, truth: { usable: false, proven: false, status: 'needs-gpu', label: 'needs GPU', reason: 'ComfyUI is not connected' } },
        ];
        if (job === 'upscale-video') return [
            { name: 'Topaz Upscale', manifestId: 'fal', modelId: 'topaz-upscale', doorName: 'fal', cell: {}, truth: { usable: true, proven: true, status: 'ok', label: 'ready', reason: '' } },
        ];
        return [];
    },
}));
vi.mock('@/lib/studio-bridge/cell-facts', () => ({ cellBaseFacts: () => ({ gpu: false }) }));

import MuybridgeNodeGraph from '../components/vpb/MuybridgeNodeGraph';
import { FINISH_HANDLES } from '../components/vpb/muybridge-connect';

beforeAll(() => {
    // jsdom: React Flow wants ResizeObserver.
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
    onPerformanceRemove: noop, onGeneratePerfTransfer: noop, onToggleChainBreak: noop, onReorder: noop,
} as unknown as React.ComponentProps<typeof MuybridgeNodeGraph>;

let host: HTMLElement;
let root: Root | null = null;
function mountGraph() {
    host = document.createElement('div');
    host.style.width = '1200px'; host.style.height = '800px';
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(<MuybridgeNodeGraph {...props} />); });
    return host;
}
const tick = (ms = 0) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
/* GUARD Q1 flake: the canvas's open-view camera (onInit → 120 ms timer → a 400 ms d3 zoom transition) outlived the
   test. React Flow's unmount only drops the 'zoom' listener, so the transition's END still fired onMoveEnd →
   setState after this file's jsdom was torn down ("window is not defined", unhandled error, red full run).
   Deterministic stop, no sleeping on luck: let the 120 ms timer fire (a later timer always fires after it), end the
   camera transition now (interrupt → d3-zoom 'end' → React Flow's setTimeout 0 → onMoveEnd), drain that tick while
   still mounted, then unmount. */
afterEach(async () => {
    await tick(130);
    host?.querySelectorAll('*').forEach(el => interrupt(el));
    await tick();
    act(() => { root?.unmount(); });
    root = null;
    document.body.innerHTML = '';
    runFinishingTool.mockReset();
});

function openToolsMenu(): HTMLElement[] {
    const pane = host.querySelector('.react-flow__pane') as HTMLElement;
    expect(pane, 'canvas pane rendered').not.toBeNull();
    act(() => { pane.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })); });
    return [...document.querySelectorAll('.muybridge-context-menu__item')] as HTMLElement[];
}

async function addCard(name: string): Promise<HTMLElement> {
    const item = openToolsMenu().find(b => b.textContent?.trim().endsWith(name) || b.textContent?.includes(name));
    expect(item, `Tools menu has "${name}"`).toBeTruthy();
    await act(async () => { item!.click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const card = [...host.querySelectorAll('.tool-card')].find(c => c.querySelector('.tool-card__name')?.textContent === name) as HTMLElement | undefined;
    expect(card, `${name} card on the canvas`).toBeTruthy();
    return card!;
}

function cardNamed(name: string): HTMLElement {
    return [...host.querySelectorAll('.tool-card')].find(c => c.querySelector('.tool-card__name')?.textContent === name) as HTMLElement;
}
/** The card AFTER a re-render: under a busy full run it is back a beat later — wait (bounded, 3 s) like st-select-helpers. */
async function liveCard(name: string): Promise<HTMLElement> {
    const t0 = Date.now();
    while (!cardNamed(name)) {
        if (Date.now() - t0 > 3000) throw new Error(`the ${name} card is not on the canvas (waited 3000 ms)`);
        await act(async () => { await new Promise(r => setTimeout(r, 15)); });
    }
    return cardNamed(name);
}

describe('TOOLS-B4 — finishing cards inside MuybridgeNodeGraph', () => {
    it('right-click → Tools lists Merge, Matte, Refine Details, Upscale, Decompression', () => {
        mountGraph();
        const labels = openToolsMenu().map(b => b.textContent ?? '');
        for (const name of ['Merge', 'Matte', 'Refine Details', 'Upscale', 'Decompression']) {
            expect(labels.some(l => l.includes(name)), name).toBe(true);
        }
    });

    it('REFINE DETAILS: mockup rows, engines from the grid, GPU engine greyed, setting sticks', async () => {
        mountGraph();
        const card = await addCard('Refine Details');
        expect(card.querySelector('.tool-card__kind')!.textContent).toBe('tool');
        expect(card.querySelector('[data-tc-preview]')).not.toBeNull();
        expect([...card.querySelectorAll('.tool-card__k')].map(x => x.textContent)).toEqual(['Strength', 'Prompt', 'Format', 'Quality', 'Size']); // TOOLS-B8: Size lives in Output
        expect(card.querySelector('.tool-card__engine')!.textContent).toContain('Engine');
        expect(card.querySelector('.tool-card__foot')!.textContent).toContain('Send to timeline');
        expect(card.querySelector('.tool-card__go')!.textContent).toBe('Make it');
        // Size = real pixels, biggest first.
        const size = stPick(card, 'Size')!;
        expect(size.querySelector('.st-select-value')!.textContent).toMatch(/^\d{3,4} × \d{3,4}$/);
        // Engines only from toolEngines('refine'): GPU one greyed with the owner's words.
        const opts = (await stOptions(card.querySelector('.tool-card__engine button.st-select')!)).map(o => ({ t: `${o.text} ${o.why ?? ''}`, d: o.disabled }));
        expect(opts.some(o => o.t.includes('Topaz Refine') && !o.d)).toBe(true);
        expect(opts.some(o => o.t.includes('SeedVR2') && o.t.includes('needs your GPU (not connected)') && o.d)).toBe(true);
        // Ports: one clip in, one clip out, no gold order ports.
        expect(card.querySelector(`[data-tc-handle="${FINISH_HANDLES.clipIn}"], [data-handleid="${FINISH_HANDLES.clipIn}"]`)).not.toBeNull();
        expect(card.querySelector(`[data-handleid="${FINISH_HANDLES.clipOut}"]`)).not.toBeNull();
        expect(card.querySelectorAll('.react-flow__handle').length).toBe(2);
        expect(card.querySelector('[data-handleid="sequence-in"], [data-handleid="sequence-out"]')).toBeNull();

        // A setting STICKS (the TOOL_CARD_TYPES freeze trap).
        const prompt = card.querySelector('input[aria-label="Prompt"]') as HTMLInputElement;
        await act(async () => {
            const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
            set.call(prompt, 'fine film grain');
            prompt.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(((await liveCard('Refine Details')).querySelector('input[aria-label="Prompt"]') as HTMLInputElement).value).toBe('fine film grain');

        const sizeNow = stPick((await liveCard('Refine Details')), 'Size')!;
        const second = (await stOptions(sizeNow))[1].value;
        await stChoose(stPick((await liveCard('Refine Details')), 'Size')!, second); // the card re-renders: take the live trigger
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(stValue(stPick((await liveCard('Refine Details')), 'Size'))).toBe(second);
    });

    it('Make it with nothing wired → the error is visible ON the card (no engine call)', async () => {
        mountGraph();
        const card = await addCard('Upscale');
        expect([...card.querySelectorAll('.tool-card__k')].map(x => x.textContent)).toEqual(['Format', 'Quality', 'Size']); // TOOLS-B8: Output section
        expect((await stOptions(card.querySelector('.tool-card__engine button.st-select')!)).map(o => o.text).join(' | ')).toContain('Topaz Upscale');
        expect(card.querySelector('input[aria-label="Strength"]')).toBeNull();
        await act(async () => { (card.querySelector('.tool-card__go') as HTMLButtonElement).click(); });
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect((await liveCard('Upscale')).textContent).toContain('Upscale: connect a clip first.');
        expect(runFinishingTool).not.toHaveBeenCalled();
    });

    it('DECOMPRESSION with no engine in the grid: "no engine yet" and Make it disabled with that reason', async () => {
        mountGraph();
        const card = await addCard('Decompression');
        expect(card.textContent).toContain('no engine yet');
        expect(card.querySelector('input[aria-label="Strength"]')).not.toBeNull();
        expect(stPick(card, 'Size')).toBeNull();
        const go = card.querySelector('.tool-card__go') as HTMLButtonElement;
        expect(go.disabled).toBe(true);
        expect(go.title).toBe('Decompression: no engine yet');
    });
});
