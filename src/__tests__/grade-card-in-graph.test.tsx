// @vitest-environment jsdom
/* TOOLS-B7 — the GRADE tool card rendered INSIDE the real MuybridgeNodeGraph, added the
   way the owner adds it (right-click the canvas → Tools → Grade):
     - Engine row = "Exact (in your browser · free)" + toolEngines('grade') (AI looks),
       tip "Best results: Decompression → Grade" under Exact, the honest AI note under an AI engine,
     - COLOUR + LOOK sections; a setting STICKS (TOOL_CARD_TYPES freeze trap),
     - Make it with nothing wired → the error ON the card (no ffmpeg, no maker),
     - a big move shows the honest banding warning,
     - one clip in + one clip out, no gold order ports. */

import './helpers/rf-jsdom-shim';
import React from 'react';
import { stChoose, stOptions } from './st-select-helpers';
import { describe, it, expect, afterEach, vi, beforeAll } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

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
    toolEngines: (job: string) => job === 'grade'
        ? [{ name: 'Look AI', manifestId: 'fal', modelId: 'look-ai', doorName: 'fal', cell: {}, truth: { usable: true, proven: true, status: 'ok', label: 'ready', reason: '' } }]
        : [],
}));
vi.mock('@/lib/studio-bridge/cell-facts', () => ({ cellBaseFacts: () => ({ gpu: false }) }));
const gradeClip = vi.fn();
vi.mock('@/lib/compose-grade/grade-clip', async (orig) => ({
    ...(await orig<typeof import('@/lib/compose-grade/grade-clip')>()),
    gradeClip: (...a: unknown[]) => gradeClip(...a),
}));

import MuybridgeNodeGraph from '../components/vpb/MuybridgeNodeGraph';
import { FINISH_HANDLES } from '../components/vpb/muybridge-connect';
import { GRADE_BIG_MOVE_WARNING } from '@/lib/compose-grade/grade-graph';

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
}
afterEach(() => {
    act(() => { root?.unmount(); });
    root = null;
    document.body.innerHTML = '';
    runFinishingTool.mockReset();
    gradeClip.mockReset();
});

const tick = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
const grade = () => [...host.querySelectorAll('.tool-card')].find(c => c.querySelector('.tool-card__name')?.textContent === 'Grade') as HTMLElement;

async function addGrade(): Promise<HTMLElement> {
    const pane = host.querySelector('.react-flow__pane') as HTMLElement;
    act(() => { pane.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })); });
    const item = ([...document.querySelectorAll('.muybridge-context-menu__item')] as HTMLElement[]).find(b => b.textContent?.includes('Grade'));
    expect(item, 'Tools menu has "Grade"').toBeTruthy();
    await act(async () => { item!.click(); });
    await tick();
    expect(grade(), 'Grade card on the canvas').toBeTruthy();
    return grade();
}

async function typeNumber(label: string, v: string) {
    const input = grade().querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await tick();
}

describe('TOOLS-B7 — Grade card inside MuybridgeNodeGraph', () => {
    it('mockup shape: Exact + AI engines, tip line, COLOUR + LOOK, one clip in / one out, no gold ports', async () => {
        mountGraph();
        const card = await addGrade();
        const opts = (await stOptions(card.querySelector('.tool-card__engine button.st-select')!)).map(o => o.text);
        expect(opts[0]).toBe('Exact (in your browser · free)');
        expect(opts.some(o => o.includes('Look AI'))).toBe(true);
        expect(card.querySelector('[data-tc-engine-sub]')!.textContent).toBe('Best results: Decompression → Grade');
        expect(card.querySelector('[data-tc-section] [data-tc-fold]')).not.toBeNull();
        expect([...card.querySelectorAll('.tool-card__k')].map(x => x.textContent))
            .toEqual(['Lift', 'Gamma', 'Gain', 'Saturation', 'Temperature', 'Tint', 'LUT', 'Strength', 'Format', 'Quality', 'Size']); // TOOLS-B8: + Output
        // sliders centred on 0
        const gainSlider = card.querySelector('input[aria-label="Gain slider"]') as HTMLInputElement;
        expect([gainSlider.min, gainSlider.max, gainSlider.value]).toEqual(['-100', '100', '0']);
        expect(card.querySelector(`[data-handleid="${FINISH_HANDLES.clipIn}"]`)).not.toBeNull();
        expect(card.querySelector(`[data-handleid="${FINISH_HANDLES.clipOut}"]`)).not.toBeNull();
        expect(card.querySelectorAll('.react-flow__handle').length).toBe(2);
        expect(card.querySelector('[data-handleid="sequence-in"], [data-handleid="sequence-out"]')).toBeNull();
        expect(card.querySelector('[data-tc-warning]')).toBeNull();
    });

    it('a setting STICKS (Gain typed → still there after re-render)', async () => {
        mountGraph();
        await addGrade();
        await typeNumber('Gain', '20');
        expect((grade().querySelector('input[aria-label="Gain"]') as HTMLInputElement).value).toBe('20');
        expect((grade().querySelector('input[aria-label="Gain slider"]') as HTMLInputElement).value).toBe('20');
    });

    it('a big move shows the honest banding warning (and it goes away when moved back)', async () => {
        mountGraph();
        await addGrade();
        await typeNumber('Saturation', '30');
        expect(grade().querySelector('[data-tc-warning]')).toBeNull();
        await typeNumber('Gain', '80');
        expect(grade().querySelector('[data-tc-warning]')!.textContent).toBe(GRADE_BIG_MOVE_WARNING);
        await typeNumber('Gain', '10');
        expect(grade().querySelector('[data-tc-warning]')).toBeNull();
    });

    it('Make it with nothing wired → the error is ON the card (no ffmpeg, no maker)', async () => {
        mountGraph();
        await addGrade();
        await act(async () => { (grade().querySelector('.tool-card__go') as HTMLButtonElement).click(); });
        await tick();
        expect(grade().querySelector('.tool-card__error')!.textContent).toBe('Grade: connect a clip first.');
        expect(gradeClip).not.toHaveBeenCalled();
        expect(runFinishingTool).not.toHaveBeenCalled();
    });

    it('AI engine: honest note under the engine, Prompt + Strength rows instead of COLOUR/LOOK', async () => {
        mountGraph();
        await addGrade();
        await stChoose(grade().querySelector('.tool-card__engine button.st-select')!, 'fal|look-ai');
        await tick();
        expect(grade().querySelector('[data-tc-engine-sub]')!.textContent).toBe('re-creates the picture — faces and details can change');
        expect([...grade().querySelectorAll('.tool-card__k')].map(x => x.textContent)).toEqual(['Prompt', 'Strength', 'Format', 'Quality', 'Size']); // TOOLS-B8: + Output; NO-PRICES lock (2026-11-11): no Price row
    });
});
