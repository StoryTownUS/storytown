// @vitest-environment jsdom
/* TOOLS-B6 — tool-card sections fold/unfold on click, INSIDE the real MuybridgeNodeGraph.
   The five tool cards (Merge, Alpha Gen, Refine Details, Upscale, Decompression) are put on
   the canvas the way a reload does it: from the project's saved canvas wiring (extras).
     - every section starts FOLDED: link + ▸ + one-line summary ("— · — · —", "Over · 100%");
     - click / Enter / Space on a link → its rows show (▾), card grows; again → folds back;
     - a setting changed while open survives a fold (summary + value);
     - the open sections are written to the card's data → into the saved wiring (survives reload),
       and a card saved open comes back open;
     - all five closed cards have the SAME height;
     - dragging a wire over a folded Merge still shows all 3 drop zones, on the card.
   jsdom has no layout: element sizes are 4000 (React Flow only measures non-zero nodes) and a
   card's own height comes from `cardHeight` below — a model of the CSS in muybridge-nodes.css
   (fixed head / engine / preview / foot, fold lines 18px, rows 20px, set min-height 2 lines).
   On-screen sizes are Axon's check; this pins the STRUCTURE that makes them equal. */

import './helpers/rf-jsdom-shim';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, afterEach, vi, beforeAll } from 'vitest';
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
import { useProjectStore } from '../stores/project-store';

/* ── jsdom layout shims ── */
let pointTarget: Element | null = null;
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
    (document as unknown as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint = () => pointTarget;
});

/** The card's height per the CSS (muybridge-nodes.css `.tool-card__*`), counting only what shows. */
function cardHeight(card: HTMLElement): number {
    const visible = (el: Element) => !el.closest('[hidden]');
    let h = 28 /* head */ + 30 /* foot */;
    if (card.querySelector('.tool-card__engine')) h += 20;
    if (card.querySelector('.tool-card__media-wrap')) h += 140;
    h += card.querySelectorAll('.tool-card__pending, .tool-card__error').length * 16;
    const lines = [...card.querySelectorAll('.tool-card__fold-line')].length;
    const rows = [...card.querySelectorAll('.tool-card__row')].filter(visible);
    const rowsH = rows.reduce((s, r) => s + (r.classList.contains('tool-card__row--wide') ? 36 : 20), 0);
    const items = lines + rows.length;
    const setH = 14 /* padding */ + lines * 18 + rowsH + Math.max(0, items - 1) * 5;
    h += Math.max(setH, 3 * 18 + 2 * 5 + 14); // .tool-card__set min-height: three link lines (TOOLS-B8)
    return h;
}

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

const CARDS = [
    { id: 'merge-1', type: 'mergeNode', name: 'Merge' },
    { id: 'matte-1', type: 'matteNode', name: 'Alpha Gen' },
    { id: 'refine-1', type: 'refineNode', name: 'Refine Details' },
    { id: 'upscale-1', type: 'upscaleNode', name: 'Upscale' },
    { id: 'decompress-1', type: 'decompressNode', name: 'Decompression' },
];

let host: HTMLElement;
let root: Root | null = null;
const flush = async () => { await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

/** Mount the canvas with the five tool cards in the saved wiring (= what a reload restores). */
async function mountGraph(data: Record<string, Record<string, unknown>> = {}) {
    useProjectStore.setState({
        isHydrated: true,
        project: {
            id: 'p-b6', name: 'Fold film',
            canvasWiring: {
                version: 2,
                positions: {},
                extras: CARDS.map((c, i) => ({ id: c.id, type: c.type, position: { x: 400, y: i * 400 }, data: data[c.id] ?? {} })),
                edges: [],
            },
        } as never,
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(<MuybridgeNodeGraph {...props} />); });
    await flush(); await flush(); await flush();
}
const realUpdateWiring = useProjectStore.getState().updateCanvasWiring;
afterEach(() => {
    act(() => { root?.unmount(); });
    root = null;
    document.body.innerHTML = '';
    pointTarget = null;
    useProjectStore.setState({ project: null, updateCanvasWiring: realUpdateWiring } as never);
});

const card = (name: string) => [...host.querySelectorAll('.tool-card')]
    .find(c => c.querySelector('.tool-card__name')?.textContent === name) as HTMLElement;
const link = (c: HTMLElement, key: string) => c.querySelector(`[data-tc-fold="${key}"]`) as HTMLButtonElement;
const body = (c: HTMLElement, key: string) => c.querySelector(`[data-tc-fold-body="${key}"]`) as HTMLElement;
const summary = (c: HTMLElement, key: string) => c.querySelector(`[data-tc-summary="${key}"]`)?.textContent ?? null;

describe('TOOLS-B6 — tool-card sections fold/unfold (inside MuybridgeNodeGraph)', () => {
    it('every section starts FOLDED: link + ▸ + one-line summary; all five closed cards are the SAME height', async () => {
        await mountGraph();
        for (const c of CARDS) expect(card(c.name), `${c.name} card on the canvas`).toBeTruthy();

        const merge = card('Merge');
        expect(link(merge, 'inputs').textContent).toBe('Inputs▸');
        expect(link(merge, 'composite').textContent).toBe('Composite▸');
        expect(link(merge, 'inputs').getAttribute('aria-expanded')).toBe('false');
        expect(body(merge, 'inputs').hidden).toBe(true);
        expect(body(merge, 'composite').hidden).toBe(true);
        expect(summary(merge, 'inputs')).toBe('— · — · —');
        expect(summary(merge, 'composite')).toBe('Over · 100%');
        // Merge has no engine pick, but still the engine LINE (same closed size) — saying what runs it.
        expect(merge.querySelector('.tool-card__engine')!.textContent).toContain('FFmpeg');

        for (const c of CARDS.slice(1)) {
            const el = card(c.name);
            // TOOLS-B8: Upscale's only setting (Size) moved into Output → no Settings section.
            if (c.name !== 'Upscale') {
                expect(link(el, 'settings').textContent, `${c.name} settings link`).toBe('Settings▸');
                expect(body(el, 'settings').hidden).toBe(true);
            }
            expect(link(el, 'output').textContent, `${c.name} output link`).toBe('Output▸');
            expect(body(el, 'output').hidden).toBe(true);
            expect([...el.querySelectorAll('.tool-card__row')].every(r => r.closest('[hidden]'))).toBe(true);
        }
        expect(link(merge, 'output').textContent).toBe('Output▸');
        expect(summary(merge, 'output')).toBe('MP4 H.264 · same as the Background');
        expect(summary(card('Alpha Gen'), 'settings')).toBe('1.00 · main subject');

        const heights = CARDS.map(c => cardHeight(card(c.name)));
        expect(new Set(heights).size, `closed heights ${heights.join(', ')}`).toBe(1);
    });

    it('click a link → rows show + summary goes + card grows; click again → folds back; saved in the card data', async () => {
        await mountGraph();
        const closed = cardHeight(card('Merge'));

        await act(async () => { link(card('Merge'), 'inputs').click(); });
        await flush();
        let merge = card('Merge');
        expect(body(merge, 'inputs').hidden).toBe(false);
        expect(link(merge, 'inputs').textContent).toBe('Inputs▾');
        expect(link(merge, 'inputs').getAttribute('aria-expanded')).toBe('true');
        expect(summary(merge, 'inputs')).toBeNull();
        expect(body(merge, 'composite').hidden, 'only the clicked section opens').toBe(true);
        expect(cardHeight(merge)).toBeGreaterThan(closed);

        // written to the card's own data → the autosaved wiring (what a reload reads)
        const writes: Array<{ extras: Array<{ id: string; data: Record<string, unknown> }> }> = [];
        useProjectStore.setState({ updateCanvasWiring: (w: never) => { writes.push(w); } } as never);
        await act(async () => { await new Promise(r => setTimeout(r, 700)); });
        const last = writes[writes.length - 1];
        expect(last, 'autosave wrote the wiring').toBeTruthy();
        expect(last.extras.find(e => e.id === 'merge-1')?.data.openSections).toEqual(['inputs']);

        await act(async () => { link(card('Merge'), 'inputs').click(); });
        await flush();
        merge = card('Merge');
        expect(body(merge, 'inputs').hidden).toBe(true);
        expect(summary(merge, 'inputs')).toBe('— · — · —');
        expect(cardHeight(merge)).toBe(closed);
    });

    it('keyboard: Enter and Space on a link toggle it (once each)', async () => {
        await mountGraph();
        const key = async (k: string) => {
            await act(async () => { link(card('Upscale'), 'output').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); });
            await flush();
        };
        await key('Enter');
        expect(body(card('Upscale'), 'output').hidden).toBe(false);
        await key(' ');
        expect(body(card('Upscale'), 'output').hidden).toBe(true);
    });

    it('a setting changed while open survives a fold (summary shows it, reopening shows it)', async () => {
        await mountGraph();
        await act(async () => { link(card('Merge'), 'composite').click(); });
        await flush();
        const opacity = card('Merge').querySelector('input[aria-label="Opacity"]') as HTMLInputElement;
        await act(async () => {
            const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
            set.call(opacity, '40');
            opacity.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await flush();
        await act(async () => { link(card('Merge'), 'composite').click(); });
        await flush();
        expect(summary(card('Merge'), 'composite')).toBe('Over · 40%');
        await act(async () => { link(card('Merge'), 'composite').click(); });
        await flush();
        expect((card('Merge').querySelector('input[aria-label="Opacity"]') as HTMLInputElement).value).toBe('40');
    });

    it('a card saved OPEN comes back open after a reload (fold state lives in the card data)', async () => {
        await mountGraph({ 'merge-1': { openSections: ['composite'] } });
        const merge = card('Merge');
        expect(body(merge, 'composite').hidden).toBe(false);
        expect(body(merge, 'inputs').hidden).toBe(true);
    });

    it('INPUTS folded: dragging a wire over Merge still shows all 3 zones, over the WHOLE card', async () => {
        await mountGraph();
        const merge = card('Merge');
        expect(body(merge, 'inputs').hidden).toBe(true);
        // the 3 input handles still exist (connectable) while folded
        for (const h of ['merge-fg-in', 'merge-bg-in', 'merge-matte-in']) {
            expect(merge.querySelector(`.react-flow__handle[data-handleid="${h}"]`), h).not.toBeNull();
        }
        const handle = host.querySelector('.react-flow__node[data-id="shot-0"] .react-flow__handle[data-handleid="sequence-out"]') as HTMLElement;
        pointTarget = handle;
        act(() => { handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 })); });
        pointTarget = merge;
        act(() => { document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 400, clientY: 300 })); });
        act(() => { merge.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })); });
        await flush();

        const drop = card('Merge').querySelector('.tool-card__drop') as HTMLElement;
        expect(drop, 'drop overlay shown').not.toBeNull();
        expect(drop.parentElement).toBe(card('Merge'));
        const zones = [...drop.querySelectorAll('[data-tc-zone]')].map(z => z.querySelector('.tool-card__zone-label')!.textContent);
        expect(zones).toEqual(['Foreground', 'Background', 'Matte']);

        // The overlay covers the whole card (inset 0) and three zones fit in a CLOSED card.
        const css = fs.readFileSync(path.resolve(__dirname, '../components/vpb/muybridge-nodes.css'), 'utf8');
        const rule = css.match(/\.tool-card \.tool-card__drop \{([^}]*)\}/)![1];
        expect(rule).toMatch(/inset:\s*0/);
        const zoneMin = Number(css.match(/\.tool-card \.tool-card__zone \{[^}]*min-height:\s*(\d+)px/)![1]);
        const needed = 3 * zoneMin + 2 * 6 + 16; // zones + gaps + padding (rule above)
        expect(needed).toBeLessThanOrEqual(cardHeight(card('Merge')));

        act(() => { document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 400, clientY: 300 })); });
        await flush();
    });
});
