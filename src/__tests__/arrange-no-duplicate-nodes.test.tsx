// @vitest-environment jsdom
/* Arrange never adds a node (2026-11-09, head dev live, 26 cards): after a6153ed7, three Grid
   clicks grew `readPositions()` 44 → 68 → 116 while the unique ids stayed 26 — every loose picture
   was in TWO assemble buckets (the row plan's `arrangedRow` AND the loose-card nudge), and
   `assembleArrangedNodes` appended both copies. Duplicates then fed the next run and multiplied.
   This drives the REAL door (`__stMuybridgeHandle.arrangeCanvas` → handleAutoLayout → setNodes)
   on a mounted MuybridgeNodeGraph: shots wired to segments + loose pictures + tool cards; each
   preset 3×; node count unchanged, ids unique, positions identical after run 1. */
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, afterEach, afterAll, vi, beforeAll } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/hooks/use-app-toast', () => ({
    appToast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/studio-bridge/browser-truth', () => ({ browserTruthContext: () => ({}) }));
vi.mock('@/lib/studio-bridge/tool-engines', () => ({ toolEngines: () => [] }));
vi.mock('@/lib/studio-bridge/cell-facts', () => ({ cellBaseFacts: () => ({ gpu: false }) }));

import MuybridgeNodeGraph from '../components/vpb/MuybridgeNodeGraph';
import { useSegments } from '../stores/segment-store';
import { getCanvasArranger, readCanvasPositions, getCanvasCardDoors, type CanvasPositions } from '../components/vpb/ltx/muybridge-handle';
import type { Segment } from '../lib/segments';
import { EditorStoreProvider, createEditorStore } from '@ltx-editor/views/editor/editor-store';
import { createInitialEditorState } from '@ltx-editor/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@ltx-editor/views/editor/video-editor-utils';

beforeAll(() => {
    for (const k of ['offsetWidth', 'offsetHeight'] as const) {
        Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get() { return 400; } });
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
const SHOTS = Array.from({ length: 8 }, (_, i) => ({ shotIndex: i, shotLabel: `Shot ${i + 1}`, approvedImageUrl: '', versionLetter: 'A' }));
// Shots 0–3 feed a segment (saved picture link); shots 4–7 are loose pictures.
const SEGS = Array.from({ length: 4 }, (_, i) => ({
    id: `s${i}`, timelineId: 'tl1', trackId: 'V1', start: i * 5, duration: 5, source: { kind: 'words' },
    prompt: '', status: 'empty', job: 'text-to-video', modelPick: 'fal-ltx', createdAt: 1, updatedAt: 1,
    pictureId: `shot-${i}`,
} as unknown as Segment));
const props = {
    orderedShots: SHOTS, motionStates: [], transitionStates: [], chainBreaks: new Set<number>(),
    cssAspect: '16 / 9', transferSourceIndex: null, performanceVideos: {}, generatingPerfTransfer: {},
    onUpdateMotion: noop, onGenerate: noop, onRetake: noop, onGenerateVoice: noop, onGenerateSfx: noop,
    onGenerateTalkingHead: noop, onFocus: noop, onStartTransfer: noop, onApplyTransfer: noop,
    onApplyTransferAll: noop, onDuplicate: noop, onRemove: noop, onPerformanceUpload: noop,
    onPerformanceRemove: noop, onGeneratePerfTransfer: noop, onToggleChainBreak: noop, onReorder: noop,
    onToast: noop,
} as unknown as React.ComponentProps<typeof MuybridgeNodeGraph>;

let root: Root | null = null;
const flush = async () => { await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
afterEach(() => {
    act(() => { root?.unmount(); });
    root = null;
    document.body.innerHTML = '';
    useSegments.setState({ segments: [] } as never);
});
// React Flow's camera moves outlive unmount: onInit fits after 120 ms over 400 ms, Arrange fits over 300 ms, and
// @xyflow/system's panzoom destroy() neither stops the d3 move nor clears its move-end timer, which then calls
// onMoveEnd → setState. Let the last ones finish while jsdom still exists ("window is not defined" on GitHub's runner).
afterAll(async () => { await new Promise(r => setTimeout(r, 1000)); });

async function mount() {
    useSegments.setState({ segments: SEGS } as never);
    const host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(
        <EditorStoreProvider store={createEditorStore(createInitialEditorState(
            { assets: [], bins: {}, timelines: [], activeTimelineId: null } as never, { ...DEFAULT_LAYOUT }))}>
            <MuybridgeNodeGraph {...props} />
        </EditorStoreProvider>,
    ); });
    await flush(); await flush();
    const doors = getCanvasCardDoors()!;
    await act(async () => {
        expect(doors.add('prompt', { x: 200, y: 2000 }, null).ok).toBe(true);
        expect(doors.add('emotion', { x: 900, y: 2400 }, null).ok).toBe(true);
    });
    await flush();
}

async function arrange(preset: 'timeline' | 'grid' | 'stack' | 'fan'): Promise<CanvasPositions> {
    await act(async () => { getCanvasArranger()!(preset, true); });
    await flush(); await flush();
    return readCanvasPositions()!.slice().sort((a, b) => a.id.localeCompare(b.id));
}

describe('Arrange never adds a node — the real canvas door, 3× per preset', () => {
    for (const preset of ['timeline', 'grid', 'stack', 'fan'] as const) {
        it(`${preset}: count unchanged, ids unique, run 2 and 3 equal run 1`, async () => {
            await mount();
            const before = readCanvasPositions()!;
            expect(before.length).toBeGreaterThanOrEqual(8 + 4 + 2);
            expect(new Set(before.map(p => p.id)).size).toBe(before.length);
            const r1 = await arrange(preset);
            const r2 = await arrange(preset);
            const r3 = await arrange(preset);
            for (const r of [r1, r2, r3]) {
                expect(r.length).toBe(before.length);
                expect(new Set(r.map(p => p.id)).size).toBe(r.length);
            }
            expect(r2).toEqual(r1);
            expect(r3).toEqual(r1);
        });
    }
});

/* A group made with Group Selected keeps its cards: Arrange leaves the grouped cards AND the frame
   where they are (it used to lay the cards out in the row and leave the empty frame behind). */
describe('Arrange never pulls cards out of a group', () => {
    for (const preset of ['timeline', 'grid', 'stack', 'fan'] as const) {
        it(`${preset}: grouped cards and their frame do not move`, async () => {
            await mount();
            const doors = getCanvasCardDoors()!;
            let groupId = '';
            await act(async () => {
                const r = doors.group(['shot-5', 'shot-6'], 'Kept');
                expect(r.ok).toBe(true);
                groupId = (r as { cardId: string }).cardId;
            });
            await flush();
            const pick = (ps: CanvasPositions) => ps.filter(p => ['shot-5', 'shot-6', groupId].includes(p.id)).sort((a, b) => a.id.localeCompare(b.id));
            const before = pick(readCanvasPositions()!);
            expect(before.length).toBe(3);
            expect(pick(await arrange(preset))).toEqual(before);
            expect(pick(await arrange(preset))).toEqual(before);
        });
    }
});
