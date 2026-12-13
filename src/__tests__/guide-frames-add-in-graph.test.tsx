// @vitest-environment jsdom
/* GUIDE FRAMES "+ Add" on the REAL canvas (live bug, Axon 2026-12-09). Mounts the REAL MuybridgeNodeGraph with a Restyle
   card on Ray3.2 (fal), CLICKS ⤢ Expand, then "+ Add" on the strip with a real <video> element in the monitor (jsdom
   has no decoder: the video's size + the canvas PNG are the only stand-ins) → 1/64 + a pin (thumb + time) saved in the
   Bin through the real putMediaToBin + MediaKey. A failing grab shows its plain message on the strip + the error log.
   Each pin action mounts its existing door. No paid calls. */
import 'fake-indexeddb/auto';
import './helpers/rf-jsdom-shim';
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, afterEach, vi, beforeAll } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

vi.setConfig({ testTimeout: 30_000 });
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/studio-bridge/cell-facts', () => ({ cellBaseFacts: () => ({ gpu: false }) }));
vi.mock('@/components/vpb/muybridge-row-layout', async (orig) => ({ ...(await orig<typeof import('@/components/vpb/muybridge-row-layout')>()), openViewDecision: () => 'keep' }));
vi.mock('@/lib/studio-bridge/browser-truth', async (orig) => ({ ...(await orig<typeof import('@/lib/studio-bridge/browser-truth')>()),
    browserTruthContext: () => ({ keyBag: new Set(['falKey', 'lumaKey', 'runwayKey']), gpuReachable: false, today: '2026-12-09' }) }));
// the pin actions' doors, as markers (their own tests cover what is inside)
vi.mock('@/components/ImageEditor', () => ({ ImageEditor: (p: { initialMode?: string; onClose: () => void }) => (
    <div data-testid="image-editor" data-mode={p.initialMode ?? 'paint'}><button data-testid="image-editor-close" onClick={p.onClose} /></div>) }));
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network in this test'); }));

import MuybridgeNodeGraph from '../components/vpb/MuybridgeNodeGraph';
import { useProjectStore } from '../stores/project-store';
import { useErrorLogStore } from '../stores/error-log-store';
import { usePipelineUIStore } from '../stores/pipeline-ui-store';
import { createProject } from '../lib/schema';

const RAY_FAL = 'fal-luma-modify|ray-3.2-video-to-video';
let grabFails = false;
beforeAll(() => {
    const g = globalThis as unknown as { ResizeObserver?: unknown };
    if (!g.ResizeObserver) g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 1280 });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 720 });
    HTMLMediaElement.prototype.pause = () => {};
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage() {} })) as never;
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) { cb(grabFails ? null : new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })); };
    URL.createObjectURL = () => 'blob:thumb'; // jsdom's Blob is not Node's — the URL is display-only here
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

let host: HTMLElement;
let root: Root | null = null;
const tick = async (ms = 0) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };
async function until(fn: () => unknown, what: string) {
    const t0 = Date.now();
    while (!fn()) { if (Date.now() - t0 > 3000) throw new Error(`timed out: ${what}`); await tick(15); }
}
const q = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as T | null;
const click = async (el: Element | null) => { expect(el).not.toBeNull(); await act(async () => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }); };

async function openStrip(guidePins: unknown[] = []) {
    useProjectStore.setState({
        isHydrated: true,
        project: {
            ...createProject('Guide film'), id: 'p-guide',
            canvasWiring: { version: 2, positions: {}, edges: [], extras: [{ id: 'chg', type: 'reframeNode', position: { x: 400, y: 0 },
                data: { toolKey: 'restyle', toolParams: { preferredProvider: RAY_FAL, prompt: 'night', guidePins }, sourceVideoUrl: 'https://host.test/take.mp4' /* a saved blob: is scrubbed on restore */, clipDuration: 5.1 } }] },
        } as never,
    });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(<MuybridgeNodeGraph {...props} />); });
    await tick(); await tick(); await tick();
    await click(host.querySelector('.react-flow__node[data-id="chg"] [data-testid="tool-expand-btn"]'));
    await until(() => q('[data-testid="guide-frames"]'), 'the Guide Frames strip in the Expand window');
    expect(q('[data-testid="guide-frames"]')!.dataset.kind).toBe('pinned');
}
const count = () => q('[data-testid="guide-frames"] .kf-timeline__count')?.textContent;
afterEach(() => {
    act(() => { root?.unmount(); });
    root = null; grabFails = false;
    document.body.innerHTML = '';
    useProjectStore.setState({ project: null } as never);
    usePipelineUIStore.setState({ showBin: false } as never);
});

describe('Guide Frames "+ Add" on the REAL Muybridge canvas', () => {
    it('click + Add → 1/64, a pin with its thumb + time, the frame saved in the Bin (MediaKey)', async () => {
        await openStrip();
        expect(count()).toBe('0/64');
        await click(q('[data-testid="guide-add"]'));
        await until(() => count() === '1/64', '1/64 after + Add');
        const pin = q('[data-testid="guide-frames"] [data-pin-id]')!;
        expect(pin.querySelector('.guide-strip__time')?.textContent).toBe('0.00 s');
        expect(pin.querySelector('.kf-timeline__pin-thumb, .kf-timeline__pin-empty')).not.toBeNull();
        const bin = useProjectStore.getState().project?.binAssets ?? [];
        expect(bin.some(a => a.mediaKey.startsWith('new-pic:p-guide:') && a.lineage?.modifier === 'guide-frame')).toBe(true);
        // a second + Add at another time = 2/64
        const v = q<HTMLVideoElement>('[data-testid="tool-expand"] video')!;
        Object.defineProperty(v, 'currentTime', { configurable: true, value: 2.5, writable: true });
        await act(async () => { v.dispatchEvent(new Event('timeupdate')); });
        await click(q('[data-testid="guide-add"]'));
        await until(() => count() === '2/64', '2/64 after a second + Add');
    });

    it('a failing grab says so on the strip and in the error log — never silent', async () => {
        await openStrip();
        grabFails = true;
        const before = useErrorLogStore.getState().entries.length;
        await click(q('[data-testid="guide-add"]'));
        await until(() => q('[data-testid="guide-frames"] [role="alert"]'), 'the failure message on the strip');
        expect(q('[data-testid="guide-frames"] [role="alert"]')!.textContent).toMatch(/Couldn't grab that frame/);
        expect(useErrorLogStore.getState().entries.length).toBeGreaterThan(before);
        expect(count()).toBe('0/64');
    });

    it('THE live cause: the open Bin (z 10001, above every overlay) never covers the window — it stops at the Bin\'s left edge', async () => {
        usePipelineUIStore.setState({ showBin: true } as never);
        await openStrip();
        expect(q('[data-testid="tool-expand"]')!.classList.contains('bin-open')).toBe(true);
        const css = readFileSync(resolve(__dirname, '../components/vpb/ToolExpandOverlay.css'), 'utf8');
        // the Bin's own box (BinDrawer.css): right = AD dock + floating AD, width = --bin-width → the window's right edge
        expect(css).toMatch(/\.tool-expand-backdrop\.bin-open\s*\{\s*right:\s*calc\(var\(--bin-width, 300px\) \+ var\(--ad-dock-w, 0px\) \+ var\(--ad-float-right, 0px\)\)/);
        const bin = readFileSync(resolve(__dirname, '../components/vpb/BinDrawer.css'), 'utf8');
        expect(bin).toMatch(/right:\s*calc\(var\(--ad-dock-w, 0px\) \+ var\(--ad-float-right, 0px\)\)/);
        expect(bin).toMatch(/width:\s*var\(--bin-width, 300px\)/);
        act(() => { usePipelineUIStore.setState({ showBin: false } as never); });
        expect(q('[data-testid="tool-expand"]')!.classList.contains('bin-open')).toBe(false);
    });

    it('max reached: + Add says so on the strip and in the error log (never a dead button)', async () => {
        await openStrip(Array.from({ length: 64 }, (_, i) => ({ id: `p${i}`, at: i * 0.05, frameKey: `new-pic:p-guide:f${i}` })));
        expect(count()).toBe('64/64');
        const before = useErrorLogStore.getState().entries.length;
        await click(q('[data-testid="guide-add"]'));
        await until(() => q('[data-testid="guide-frames"] [role="alert"]'), 'the max message');
        expect(q('[data-testid="guide-frames"] [role="alert"]')!.textContent).toMatch(/at most 64 guide frames/);
        expect(useErrorLogStore.getState().entries.length).toBeGreaterThan(before);
    });

    it('each pin action mounts its existing door: Paint over it / Make it with a picture model / Pick from the Bin / move / ✕', async () => {
        await openStrip();
        await click(q('[data-testid="guide-add"]'));
        await until(() => count() === '1/64', '1/64');
        const pinId = q('[data-testid="guide-frames"] [data-pin-id]')!.getAttribute('data-pin-id');
        const openMenu = async () => {
            const t = q('[data-testid="guide-pin-menu"]')!;
            await act(async () => { t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, ctrlKey: false })); });
            await until(() => document.querySelector('.st-ctx'), 'the pin menu');
        };
        const item = (name: string) => [...document.querySelectorAll('.st-ctx-item')].find(e => e.textContent === name) ?? null;
        for (const [name, mode] of [['Paint over it', 'paint'], ['Make it with a picture model', 'describe']] as const) {
            await openMenu();
            await click(item(name));
            await until(() => q('[data-testid="image-editor"]'), `${name} opens the image editor`);
            expect(q('[data-testid="image-editor"]')!.dataset.mode).toBe(mode);
            await click(q('[data-testid="image-editor-close"]'));
            await until(() => !q('[data-testid="image-editor"]'), 'the editor closed');
        }
        const pick = vi.spyOn(usePipelineUIStore.getState(), 'requestBinPick').mockResolvedValue([{ mediaKey: 'new-pic:p-guide:look' }] as never);
        usePipelineUIStore.setState({ requestBinPick: pick } as never);
        await openMenu();
        await click(item('Pick from the Bin'));
        await until(() => !q('[data-testid="guide-pin-bare"]'), 'the picked look clears "original frame"');
        expect(pick).toHaveBeenCalledWith({ role: 'image' });
        // move: drag the pin along the track (by id)
        const pinEl = q(`[data-pin-id="${pinId}"]`)!;
        const track = q('.guide-strip__track')!;
        track.getBoundingClientRect = () => ({ left: 0, width: 100, top: 0, height: 92, right: 100, bottom: 92, x: 0, y: 0, toJSON() {} });
        await act(async () => { pinEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 0 })); });
        await act(async () => { window.dispatchEvent(new PointerEvent('pointermove', { clientX: 50 })); window.dispatchEvent(new PointerEvent('pointerup', {})); });
        await until(() => q(`[data-pin-id="${pinId}"] .guide-strip__time`)?.textContent === '2.55 s', 'the pin moved to 2.55 s');
        // ✕ removes it
        await click(q(`[data-pin-id="${pinId}"] .kf-timeline__pin-remove`));
        await until(() => count() === '0/64', '0/64 after ✕');
    });
});
