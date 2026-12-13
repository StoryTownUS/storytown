// @vitest-environment jsdom
/* TOOLS-B8 — the OUTPUT section on tool cards, INSIDE the real MuybridgeNodeGraph.
   An Upscale card on SeedVR2 (fal-seedvr: maker-documented X264 .mp4 / VP9 .webm /
   PRORES4444 .mov / GIF, quality low…maximum):
     - Output starts folded; summary "Maker default · 3840 × 2160";
     - Format lists MP4 H.264 / ProRes 4444 .mov / WebM (+ the maker's GIF);
       Quality low…maximum — nothing hidden;
     - picking ProRes → summary "ProRes 4444 · …", the big-file note, and Make it sends
       outputFormat 'PRORES4444 (.mov)' in the run request (runFinishingTool settings);
     - a greyed option ("not offered by <engine>") is a DISABLED option and a forced pick
       changes nothing (Alpha Gen on an engine that offers no format choice);
     - price comes from the engine manifest's own estimator (shown in the Price row). */

import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, afterEach, vi, beforeAll } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/hooks/use-app-toast', () => ({
    appToast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('@/hooks/use-media-url', () => ({ useMediaUrl: () => null, useThumbUrl: () => null, useMediaUrls: () => new Map() }));
vi.mock('@/lib/studio-bridge/browser-truth', () => ({ browserTruthContext: () => ({}) }));
vi.mock('@/lib/studio-bridge/cell-facts', () => ({ cellBaseFacts: () => ({ gpu: false }) }));
const TRUTH = { usable: true, proven: true, status: 'ok', label: 'ready', reason: '' };
vi.mock('@/lib/studio-bridge/tool-engines', () => ({
    toolEngines: (job: string) => job === 'upscale-video'
        ? [{ name: 'SeedVR2', manifestId: 'fal-seedvr', modelId: 'seedvr2', doorName: 'fal', cell: {}, truth: TRUTH }]
        : job === 'video-matte'
            ? [{ name: 'Veed Matte', manifestId: 'no-such-door', modelId: 'none', doorName: 'fal', cell: {}, truth: TRUTH }]
            : [],
}));
// SOURCE-SIZE TRUTH: the wired clip's MEASURED size (jsdom can't probe a video) — 1920 × 1080, 5 s.
vi.mock('@/components/vpb/ltx/finishing-card-run', async (orig) => ({ ...(await orig<Record<string, unknown>>()),
    clipSourceFacts: async () => ({ sourceWidth: 1920, sourceHeight: 1080, durationSec: 5 }) }));
vi.mock('@/lib/studio-bridge/finishing-tool', () => ({
    runFinishingTool: vi.fn(async () => ({ mediaKey: 'vault:out' })),
    resumeFinishingTool: vi.fn(),
    FinishingJobLinkLostError: class extends Error {},
    FinishingToolBugError: class extends Error {},
}));

import MuybridgeNodeGraph from '../components/vpb/MuybridgeNodeGraph';
import { useProjectStore } from '../stores/project-store';
import { runFinishingTool } from '@/lib/studio-bridge/finishing-tool';
import { FINISH_HANDLES } from '../components/vpb/muybridge-connect';
import { outputPlan } from '../components/vpb/tool-output';
import { stOptions, stChoose } from './st-select-helpers';

beforeAll(() => {
    for (const k of ['offsetWidth', 'offsetHeight'] as const) {
        Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get() { return 4000; } });
    }
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
        cb: (entries: { target: Element }[]) => void;
        constructor(cb: (entries: { target: Element }[]) => void) { this.cb = cb; }
        observe(target: Element) { queueMicrotask(() => this.cb([{ target }])); }
        unobserve() {}
        disconnect() {}
    };
});

const noop = () => {};
const SHOT = { shotIndex: 0, shotLabel: 'Shot 1', approvedImageUrl: '', versionLetter: 'A' };
const props = {
    orderedShots: [SHOT], motionStates: [], transitionStates: [], chainBreaks: new Set<number>(),
    cssAspect: '16 / 9', transferSourceIndex: null, performanceVideos: {}, generatingPerfTransfer: {},
    onUpdateMotion: noop, onGenerate: noop, onRetake: noop, onGenerateVoice: noop, onGenerateSfx: noop,
    onGenerateTalkingHead: noop, onFocus: noop, onStartTransfer: noop, onApplyTransfer: noop,
    onApplyTransferAll: noop, onDuplicate: noop, onRemove: noop, onPerformanceUpload: noop,
    onPerformanceRemove: noop, onGeneratePerfTransfer: noop, onToggleChainBreak: noop, onReorder: noop,
    onToast: noop,
} as unknown as React.ComponentProps<typeof MuybridgeNodeGraph>;

const SEEDVR = { manifestId: 'fal-seedvr', modelId: 'seedvr2' };

let host: HTMLElement;
let root: Root | null = null;
const flush = async () => { await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

async function mountGraph() {
    useProjectStore.setState({
        isHydrated: true,
        project: {
            id: 'p-b8', name: 'Output film',
            canvasWiring: {
                version: 2,
                positions: {},
                extras: [
                    // source: an already-made clip (a finishing card's own result = a durable key)
                    { id: 'refine-1', type: 'refineNode', position: { x: 0, y: 0 }, data: { resultMediaKey: 'vault:in' } },
                    { id: 'upscale-1', type: 'upscaleNode', position: { x: 400, y: 0 }, data: { engine: SEEDVR } },
                    { id: 'matte-1', type: 'matteNode', position: { x: 800, y: 0 }, data: { engine: { manifestId: 'no-such-door', modelId: 'none' } } },
                ],
                edges: [{ id: 'e1', source: 'refine-1', sourceHandle: FINISH_HANDLES.clipOut, target: 'upscale-1', targetHandle: FINISH_HANDLES.clipIn }],
            },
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
    vi.clearAllMocks();
});

const card = (name: string) => [...host.querySelectorAll('.tool-card')]
    .find(c => c.querySelector('.tool-card__name')?.textContent === name) as HTMLElement;
const summary = (c: HTMLElement, key: string) => c.querySelector(`[data-tc-summary="${key}"]`)?.textContent ?? null;
const menu = (c: HTMLElement, field: string) => c.querySelector(`button.st-select[data-tc-output="${field}"]`) as HTMLElement;
const options = (s: HTMLElement) => stOptions(s);
async function choose(s: HTMLElement, value: string) {
    await stChoose(s, value);   // a greyed row can't be clicked — like a person, nothing happens
    await flush();
}

describe('TOOLS-B8 — OUTPUT section on tool cards (inside MuybridgeNodeGraph)', () => {
    it('Upscale on SeedVR2: folded summary, all formats + qualities listed (none hidden), maker words', async () => {
        await mountGraph();
        const up = card('Upscale');
        expect(up).toBeTruthy();
        expect(summary(up, 'output')).toBe('Maker default · 2560 × 1440'); // SeedVR2's smallest real size above the 1920 × 1080 clip
        const f = await options(menu(up, 'format'));
        expect(f.map(o => o.text)).toEqual(['Maker default', 'MP4 H.264', 'ProRes 4444 .mov', 'WebM', 'GIF (.gif)']);
        expect(f.every(o => !o.disabled)).toBe(true);
        expect(f.find(o => o.text === 'ProRes 4444 .mov')!.value).toBe('PRORES4444 (.mov)');
        expect((await options(menu(up, 'quality'))).map(o => o.text)).toEqual(['Maker default', 'Low', 'Medium', 'High', 'Maximum']);
        // NO-PRICES lock (2026-11-11): no Price row on a tool card (the estimator still prices the run for Usage).
        expect(up.textContent).not.toMatch(/\$\d/);
    });

    it('picking ProRes on the upscaler → summary + big-file note, and it reaches the run request', async () => {
        await mountGraph();
        await choose(menu(card('Upscale'), 'format'), 'PRORES4444 (.mov)');
        await choose(menu(card('Upscale'), 'quality'), 'maximum');
        const up = card('Upscale');
        expect(summary(up, 'output')).toBe('ProRes 4444 · Maximum · 2560 × 1440');
        const note = up.querySelector('[data-tc-output="note"]')!.textContent!;
        expect(note).toMatch(/^large file \(~\d+(\.\d)? GB\/min\) — saved to the Bin; counts toward cloud space$/);

        const go = [...up.querySelectorAll('button')].find(b => b.textContent === 'Make it') as HTMLButtonElement;
        expect(go.disabled).toBe(false);
        await act(async () => { go.click(); });
        await flush(); await flush();
        expect(runFinishingTool).toHaveBeenCalledTimes(1);
        expect(runFinishingTool).toHaveBeenCalledWith(expect.objectContaining({
            job: 'upscale-video', door: 'fal-seedvr', modelId: 'seedvr2', inputMediaKey: 'vault:in',
            settings: expect.objectContaining({ outputFormat: 'PRORES4444 (.mov)', outputQuality: 'maximum', width: 2560, height: 1440, sourceWidth: 1920, sourceHeight: 1080 }),
        }));
    });

    it('a greyed option says "not offered by <engine>" and can NOT be picked', async () => {
        await mountGraph();
        const matte = card('Alpha Gen');
        const fmt = await options(menu(matte, 'format'));
        const prores = fmt.find(o => o.text?.startsWith('ProRes 4444 .mov'))!;
        expect(prores.disabled).toBe(true);
        expect(prores.text).toBe('ProRes 4444 .mov');
        expect(prores.why).toBe('not offered by Veed Matte');   // the reason, as the row's second line
        expect(fmt.filter(o => o.value !== '').every(o => o.disabled)).toBe(true); // shown, never hidden

        await choose(menu(matte, 'format'), prores.value);
        expect(summary(card('Alpha Gen'), 'output')).toBe('Maker default · same as the clip in');
        const node = useProjectStore.getState().project; // nothing written into the card
        expect(JSON.stringify(node)).not.toContain('outputFormat');
    });

    it('engine without a documented block → every option greyed, nothing invented', () => {
        const p = outputPlan({ manifestId: 'no-such-door', modelId: 'x', name: 'Ghost' });
        expect(p.documented).toBe(false);
        expect([...p.formats, ...p.quality].every(o => !o.offered && o.why === 'not offered by Ghost')).toBe(true);
    });
});
