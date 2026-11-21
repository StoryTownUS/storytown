// @vitest-environment jsdom
/* TOOLS-B5 — wires into tool cards, INSIDE the real MuybridgeNodeGraph (not alone).
   A real React Flow drag (mousedown on a handle → mousemove → mouseup on the document, the
   same events xyflow's XYHandle listens to):
     - drag from a shot's GOLD `sequence-out` over Merge → three big zones
       "Foreground" / "Background" / "Matte" are visible;
     - drop on Background → the cable lands on `merge-bg-in`, wears the CLIP style (purple),
       and the shot keeps its place (no gold sequence cable is written);
     - drop on the card OUTSIDE every zone → nothing connects + "Drop on Foreground,
       Background or Matte." toast;
     - a sound card's wire → the zones are greyed and say "A sound can’t go into Merge."
   jsdom has no layout, so three small shims stand in for the browser: element sizes
   (offsetWidth/Height — React Flow only measures non-zero nodes), a ResizeObserver that
   reports once, and `document.elementFromPoint` (pointed at the element under the
   "pointer" by the test, exactly what the browser would return). */

import './helpers/rf-jsdom-shim';
import React from 'react';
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
import { MERGE_HANDLES } from '../components/vpb/muybridge-connect';
import { CLIP_CABLE_COLOR } from '../components/vpb/muybridge-edges';
import { GOLD } from '../components/vpb/cascade-palette';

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

const toasts: { msg: string; type: string }[] = [];
const noop = () => {};
const SHOT = { shotIndex: 0, shotLabel: 'Shot 1', approvedImageUrl: '', versionLetter: 'A' };
const props = {
    orderedShots: [SHOT], motionStates: [], transitionStates: [], chainBreaks: new Set<number>(),
    cssAspect: '16 / 9', transferSourceIndex: null, performanceVideos: {}, generatingPerfTransfer: {},
    onUpdateMotion: noop, onGenerate: noop, onRetake: noop, onGenerateVoice: noop, onGenerateSfx: noop,
    onGenerateTalkingHead: noop, onFocus: noop, onStartTransfer: noop, onApplyTransfer: noop,
    onApplyTransferAll: noop, onDuplicate: noop, onRemove: noop, onPerformanceUpload: noop,
    onPerformanceRemove: noop, onGeneratePerfTransfer: noop, onToggleChainBreak: noop, onReorder: noop,
    onToast: (msg: string, type: string) => { toasts.push({ msg, type }); },
} as unknown as React.ComponentProps<typeof MuybridgeNodeGraph>;

let host: HTMLElement;
let root: Root | null = null;
const flush = async () => { await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

async function mountGraph() {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(<MuybridgeNodeGraph {...props} />); });
    await flush(); await flush();
    return host;
}
afterEach(() => {
    act(() => { root?.unmount(); });
    root = null;
    document.body.innerHTML = '';
    toasts.length = 0;
    pointTarget = null;
});

async function addMerge(): Promise<HTMLElement> {
    const pane = host.querySelector('.react-flow__pane') as HTMLElement;
    act(() => { pane.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })); });
    const item = ([...document.querySelectorAll('.muybridge-context-menu__item')] as HTMLElement[])
        .filter(b => (b.textContent ?? '').includes('Merge')).pop();
    expect(item, 'Tools menu has Merge').toBeTruthy();
    await act(async () => { item!.click(); });
    await flush(); await flush();
    return mergeCard();
}
const mergeCard = () => [...host.querySelectorAll('.tool-card')]
    .find(c => c.querySelector('.tool-card__name')?.textContent === 'Merge') as HTMLElement;
const zonesOf = (card: HTMLElement) => [...card.querySelectorAll('[data-tc-zone]')] as HTMLElement[];

function handleOf(nodeId: string, handleId: string): HTMLElement {
    const h = host.querySelector(`.react-flow__node[data-id="${nodeId}"] .react-flow__handle[data-handleid="${handleId}"]`) as HTMLElement;
    expect(h, `${nodeId} has handle ${handleId}`).not.toBeNull();
    return h;
}

/** Start a real xyflow drag on `handle` and move the pointer onto `card`. */
async function dragOver(handle: HTMLElement, card: HTMLElement) {
    pointTarget = handle;
    act(() => { handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 })); });
    pointTarget = card;
    act(() => { document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 400, clientY: 300 })); });
    // React's onMouseEnter is driven by mouseover (relatedTarget outside the card).
    act(() => { card.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body })); });
    await flush();
}
async function releaseOn(el: Element) {
    pointTarget = el;
    act(() => { document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 402, clientY: 302 })); });
    act(() => { document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 402, clientY: 302 })); });
    await flush(); await flush();
}
const hasEdge = (s: string, t: string) =>
    ((globalThis as unknown as { __stMuybridgeHandle: { hasEdge: (a: string, b: string) => boolean } }).__stMuybridgeHandle.hasEdge)(s, t);

describe('TOOLS-B5 — dragging a wire over a tool card (inside MuybridgeNodeGraph)', () => {
    it('gold handle over Merge → 3 big zones; drop on Background → merge-bg-in, clip style, shot keeps its order', async () => {
        await mountGraph();
        const merge = await addMerge();
        const mergeId = merge.closest('.react-flow__node')!.getAttribute('data-id')!;
        expect(zonesOf(merge)).toHaveLength(0); // no drag → no zones
        const shotNode = () => host.querySelector('.react-flow__node[data-id="shot-0"]') as HTMLElement;
        const shotPlace = shotNode().style.transform;

        await dragOver(handleOf('shot-0', 'sequence-out'), merge);
        const zones = zonesOf(mergeCard());
        expect(zones.map(z => z.querySelector('.tool-card__zone-label')!.textContent)).toEqual(['Foreground', 'Background', 'Matte']);
        expect(zones.map(z => z.dataset.tcZone)).toEqual([MERGE_HANDLES.fgIn, MERGE_HANDLES.bgIn, MERGE_HANDLES.matteIn]);
        expect(zones.every(z => !z.classList.contains('is-off')), 'a picture shot can go into every zone').toBe(true);

        await releaseOn(zones[1].querySelector('.tool-card__zone-label')!);
        expect(hasEdge('shot-0', mergeId)).toBe(true);
        // Background row now names the shot; Foreground + Matte stay empty — exactly that input.
        const rows = [...mergeCard().querySelectorAll('.tool-card__row')] as HTMLElement[];
        const row = (label: string) => rows.find(r => r.querySelector('.tool-card__k')?.textContent === label)!;
        expect(row('Background').querySelector('.tool-card__v')!.textContent).not.toMatch(/not connected|—|^$/i);
        expect(row('Foreground').querySelector('.tool-card__v')!.textContent).toBe(row('Matte').querySelector('.tool-card__v')!.textContent);
        // The cable wears the CLIP style (purple), not gold.
        const edges = host.querySelectorAll('.react-flow__edge');
        expect(edges).toHaveLength(1);
        const edge = edges[0] as SVGElement | null;
        expect(edge, 'the cable is drawn').not.toBeNull();
        expect(edge!.getAttribute('class')).toContain('muybridge-edge--clip');
        expect(edge!.getAttribute('class')).not.toContain('muybridge-edge--sequence');
        const strokes = [...edge!.querySelectorAll('path')].map(p => p.getAttribute('stroke'));
        expect(strokes, 'the cable path is clip purple').toContain(CLIP_CABLE_COLOR);
        expect(strokes).not.toContain(GOLD.body);
        // Zones are gone once the drag ends.
        expect(zonesOf(mergeCard())).toHaveLength(0);
        // The shot keeps its place (it was not moved / pulled out of its sequence).
        expect(shotNode().style.transform).toBe(shotPlace);
        expect(toasts.filter(t => t.type === 'warning')).toEqual([]);
    });

    it('a ONE-input tool (Upscale) shows one big "Clip in" zone; dropping there connects a clip cable', async () => {
        await mountGraph();
        const pane = host.querySelector('.react-flow__pane') as HTMLElement;
        act(() => { pane.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })); });
        const item = ([...document.querySelectorAll('.muybridge-context-menu__item')] as HTMLElement[])
            .filter(b => (b.textContent ?? '').includes('Upscale')).pop()!;
        await act(async () => { item.click(); });
        await flush(); await flush();
        const card = () => [...host.querySelectorAll('.tool-card')].find(c => c.querySelector('.tool-card__name')?.textContent === 'Upscale') as HTMLElement;
        const cardId = card().closest('.react-flow__node')!.getAttribute('data-id')!;
        await dragOver(handleOf('shot-0', 'sequence-out'), card());
        const zones = zonesOf(card());
        expect(zones.map(z => z.querySelector('.tool-card__zone-label')!.textContent)).toEqual(['Clip in']);
        await releaseOn(zones[0]);
        expect(hasEdge('shot-0', cardId)).toBe(true);
        expect(host.querySelector('.react-flow__edge')!.getAttribute('class')).toContain('muybridge-edge--clip');
    });

    it('drop on the card OUTSIDE every zone → nothing connects + "Drop on Foreground, Background or Matte."', async () => {
        await mountGraph();
        const merge = await addMerge();
        const mergeId = merge.closest('.react-flow__node')!.getAttribute('data-id')!;
        await dragOver(handleOf('shot-0', 'sequence-out'), merge);
        const drop = mergeCard().querySelector('.tool-card__drop') as HTMLElement;
        expect(drop).not.toBeNull();
        await releaseOn(drop); // the gap between zones, not a zone
        expect(hasEdge('shot-0', mergeId)).toBe(false);
        expect(toasts).toContainEqual({ msg: 'Drop on Foreground, Background or Matte.', type: 'warning' });
    });

    it('a SOUND card’s wire over Merge → every zone greyed with the reason; dropping on one connects nothing, loudly', async () => {
        await mountGraph();
        const merge = await addMerge();
        const mergeId = merge.closest('.react-flow__node')!.getAttribute('data-id')!;
        const handle = (globalThis as unknown as { __stMuybridgeHandle: { placeSoundCard: (p: unknown, f: { x: number; y: number }) => string } }).__stMuybridgeHandle;
        let soundId = '';
        await act(async () => { soundId = handle.placeSoundCard({ label: 'Score', mediaKey: 'bin-audio:score', duration: 4 }, { x: 0, y: 600 }); });
        await flush(); await flush();
        const out = host.querySelector(`.react-flow__node[data-id="${soundId}"] .react-flow__handle.source`) as HTMLElement;
        expect(out, 'sound card has an output').not.toBeNull();

        await dragOver(out, mergeCard());
        const zones = zonesOf(mergeCard());
        expect(zones).toHaveLength(3);
        for (const z of zones) {
            expect(z.classList.contains('is-off')).toBe(true);
            expect(z.querySelector('.tool-card__zone-why')!.textContent).toBe('A sound can’t go into Merge.');
        }
        await releaseOn(zones[0]);
        expect(hasEdge(soundId, mergeId)).toBe(false);
        expect(toasts).toContainEqual({ msg: 'A sound can’t go into Merge.', type: 'warning' });
    });
});

