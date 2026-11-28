// @vitest-environment jsdom
/* LOCK — BIG FILM OPENS FAST (owner GO 2026-11-13, see LOCKS.md + docs/perf/canvas-speed.md "OPEN SPEED").
   A 1000-clip film took 3 min to open in dev (timeline drew every clip + grabbed a full-size frame per clip on the
   main thread; the hidden canvas re-measured every tool card per render; PostHog's recorder walked it all).
   A  the timeline draws only clips / cut points / gaps / shot boxes in the visible time range + overscan; everything
      else stays in STATE (the only DOM lookups by clip id are the two drag previews, of clips that are drawn).
   B  timeline thumbnails are asked for drawn clips only, by MediaKey + time from the durable `thumb:` cache —
      a cached one is never re-grabbed (no <video>, no full-file read).
   C  no canvas card reads layout (offsetTop / getBoundingClientRect) while 200 cards mount; they measure later,
      in ONE per-frame batch.
   D  PostHog's session recorder starts after the app is interactive (load → quiet → idle), never snapshots the
      canvas/timeline insides; error capture is untouched.
   E  hidden behind Preview (how a film opens) every canvas card is the light shell WITHOUT a picture — a 1000-shot
      film rendered 1350 full cards nobody could see (one 164 k-object layout); Arrange then reads last FULL sizes. */
import './helpers/rf-jsdom-shim';
import React from 'react';
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { ReactFlow, ReactFlowProvider, type Node } from '@xyflow/react';
import { windowFor, inWindow } from '@ltx-editor/views/editor/timeline-window';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = resolve(__dirname, '../..');
const src = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const PANEL = 'src/vendor/ltx-editor/frontend/views/editor/VideoEditorTimelineEditingPanel.tsx';

/* ── mocks: media store (durable thumbs) + the live key map + tool-card deps ── */
const media = vi.hoisted(() => ({ store: new Map<string, Blob>(), reads: [] as string[], writes: [] as string[] }));
vi.mock('@/lib/media-store', () => ({
    getMedia: vi.fn(async (k: string) => { media.reads.push(k); return media.store.get(k) ?? null; }),
    putMedia: vi.fn(async (k: string) => { media.writes.push(k); }),
    onMediaWritten: vi.fn(),
    getMediaUrl: vi.fn(async () => null),
}));
vi.mock('@/components/vpb/ltx/ltx-persist', () => ({
    liveMediaKeyFor: (path: string | undefined) => (path ? `vault:${path}` : null),
}));
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/studio-bridge/browser-truth', () => ({ browserTruthContext: () => ({}) }));
vi.mock('@/lib/studio-bridge/tool-engines', () => ({ toolEngines: () => [] }));

/* ── A: windowing ─────────────────────────────────────────────────────────── */
describe('A — the timeline draws only what is on screen', () => {
    const PPS = 50, W = 1200;                         // 2 s clips = 100 px each; a 1200 px timeline shows 12–13
    const clips = Array.from({ length: 1000 }, (_, i) => ({ id: `c${i}`, startTime: i * 2, duration: 2 }));
    const span = (c: { startTime: number; duration: number }): [number, number] => [c.startTime, c.startTime + c.duration];

    it('1000 clips → at most visible + overscan clip elements, every visible clip among them, at any scroll', () => {
        for (const scrollLeft of [0, 777, 30_000, 99_000, 1000 * 100 - W]) {
            const win = windowFor(scrollLeft, W, PPS);
            const shown = inWindow(clips, win, span);
            const visible = clips.filter(c => c.startTime * PPS < scrollLeft + W && (c.startTime + c.duration) * PPS > scrollLeft);
            expect(visible.length).toBeGreaterThan(0);
            for (const v of visible) expect(shown).toContain(v);
            // overscan is at most one viewport each side (3 viewports drawn) + the two clips cut by the edges
            expect(shown.length).toBeLessThanOrEqual(visible.length + Math.ceil((2 * W) / (2 * PPS)) + 2);
            expect(shown.length).toBeLessThan(60);
        }
    });

    it('the window moves in half-screen steps (scrolling re-renders twice per screen, not per frame)', () => {
        expect(windowFor(0, W, PPS)).toEqual(windowFor(599, W, PPS));
        expect(windowFor(600, W, PPS)).not.toEqual(windowFor(599, W, PPS));
    });

    it('a selected / dragged clip far off screen is still drawn (its drag preview writes to its node)', () => {
        const shown = inWindow(clips, windowFor(0, W, PPS), span, c => c.id === 'c999');
        expect(shown.map(c => c.id)).toContain('c999');
    });

    it('the panel renders the windowed lists — clips, cut points, gaps, shot boxes — never the whole film', () => {
        const s = src(PANEL);
        expect(s).toMatch(/\{shownClips\.map\(clip =>/);
        expect(s).toMatch(/\{shownCutPoints\.map\(/);
        expect(s).toMatch(/\{shownGaps\.map\(/);
        expect(s).not.toMatch(/\{clips\.map\(clip =>/);
        expect(s).not.toMatch(/\{cutPoints\.map\(/);
        expect(s).not.toMatch(/\{timelineGaps\.map\(/);
        expect(s).toMatch(/<SegmentLayer[\s\S]{0,900}timeWin=\{timeWin\}/);
        // selected / dragged / trimmed / slipped clips are kept
        expect(s).toMatch(/selectedClipIds\.has\(c\.id\) \|\| draggingClip\?\.clipId === c\.id \|\| resizingClip\?\.clipId === c\.id \|\| slipSlideClip\?\.clipId === c\.id/);
        // no layout read in render for the playhead (was `trackContainerRef.current?.scrollLeft` in JSX)
        expect(s).not.toMatch(/style=\{\{ left: `\$\{currentTime \* pixelsPerSecond - \(trackContainerRef/);
    });

    it('off-screen clips stay in state: only the two drag previews look a clip up in the DOM', () => {
        const hits: string[] = [];
        const walk = (d: string) => {
            for (const f of readdirSync(d)) {
                const p = join(d, f);
                if (statSync(p).isDirectory()) { if (f !== '__tests__' && f !== 'node_modules') walk(p); continue; }
                if (!/\.(ts|tsx)$/.test(f)) continue;
                if (/querySelector(All)?(<[^>]*>)?\(\s*`\[data-clip-id=/.test(readFileSync(p, 'utf8'))) hits.push(p.slice(ROOT.length + 1));
            }
        };
        walk(resolve(ROOT, 'src'));
        expect(hits.sort()).toEqual([
            'src/vendor/ltx-editor/frontend/views/editor/SegmentLayer.tsx',      // shot-drag ride preview
            'src/vendor/ltx-editor/frontend/views/editor/useTimelineDrag.ts',    // clip drag / trim preview
        ]);
    });
});

/* ── B: thumbnails ────────────────────────────────────────────────────────── */
describe('B — thumbnails: drawn clips only, by MediaKey + time, durable', () => {
    let root: Root | null = null;
    afterEach(() => { act(() => root?.unmount()); root = null; media.reads.length = 0; media.writes.length = 0; media.store.clear(); });

    it('the panel mounts TimelineThumb only inside the windowed clip list', () => {
        const s = src(PANEL);
        expect(s.match(/<TimelineThumb\b/g)?.length).toBe(1);
        const at = s.indexOf('<TimelineThumb');
        expect(at).toBeGreaterThan(s.indexOf('{shownClips.map(clip =>'));
        expect(at).toBeLessThan(s.indexOf('<SegmentLayer'));
    });

    it('a cached frame is shown from the durable thumb cache — no <video>, no full-file read, no re-grab', async () => {
        const { TimelineThumb } = await import('@/components/vpb/ltx/timeline-thumb');
        const urls = Array.from({ length: 30 }, (_, i) => `blob:clip-${i}`);
        for (const u of urls) media.store.set(`thumb:vault:${u}@1.5`, new Blob(['jpg'], { type: 'image/jpeg' }));
        (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => 'blob:thumb';
        const mkVideo = vi.spyOn(document, 'createElement');
        const host = document.createElement('div'); document.body.appendChild(host);
        root = createRoot(host);
        await act(async () => {
            root!.render(<>{urls.map(u => <TimelineThumb key={u} videoUrl={u} trimStart={1.5} height={40} />)}</>);
            await new Promise(r => setTimeout(r, 20));
        });
        expect(mkVideo.mock.calls.filter(([t]) => t === 'video')).toHaveLength(0);
        mkVideo.mockRestore();
        expect(media.reads.sort()).toEqual(urls.map(u => `thumb:vault:${u}@1.5`).sort());   // one per drawn clip, durable key
        expect(media.writes).toEqual([]);
        expect(host.querySelectorAll('img')).toHaveLength(30);
    });

    it('trim-in at 0 is the poster (`thumb:{key}`, shared with the canvas cards)', async () => {
        const { resolveFrameThumbUrl } = await import('@/lib/media-url-cache');
        media.store.set('thumb:k0', new Blob(['jpg'], { type: 'image/jpeg' }));
        await resolveFrameThumbUrl('k0', 0.04);
        expect(media.reads).toEqual(['thumb:k0']);
    });
});

/* ── C: no per-card layout read on mount ──────────────────────────────────── */
describe('C — 200 tool cards mount without one layout read; they measure in ONE later batch', () => {
    const proto = HTMLElement.prototype;
    const saved = { offsetTop: Object.getOwnPropertyDescriptor(proto, 'offsetTop')!, gbcr: proto.getBoundingClientRect };
    let reads = 0;
    const inCard = (el: Element) => !!el.closest('[data-st-card], .tool-card');
    beforeAll(() => {
        Object.defineProperty(proto, 'offsetTop', { configurable: true, get(this: HTMLElement) { if (inCard(this)) reads++; return 0; } });
        proto.getBoundingClientRect = function (this: HTMLElement) { if (inCard(this)) reads++; return saved.gbcr.call(this); };
    });
    afterAll(() => { Object.defineProperty(proto, 'offsetTop', saved.offsetTop); proto.getBoundingClientRect = saved.gbcr; });

    it('mount: 0 reads; next frame: the measure runs', async () => {
        const { default: MuybridgeMergeNode } = await import('@/components/vpb/MuybridgeMergeNode');
        const nodes: Node[] = Array.from({ length: 200 }, (_, i) => ({ id: `m${i}`, type: 'mergeNode', position: { x: (i % 20) * 320, y: Math.floor(i / 20) * 400 }, data: {} }));
        const host = document.createElement('div'); document.body.appendChild(host);
        const root = createRoot(host);
        reads = 0;
        act(() => {
            root.render(<ReactFlowProvider><div style={{ width: 1200, height: 800 }}>
                <ReactFlow nodeTypes={{ mergeNode: MuybridgeMergeNode }} defaultNodes={nodes} /></div></ReactFlowProvider>);
        });
        expect(host.querySelectorAll('.tool-card').length).toBe(200);
        expect(reads, 'a card read layout while mounting').toBe(0);
        await act(async () => { await new Promise(r => setTimeout(r, 40)); });
        expect(reads, 'the cards measure in the next frame').toBeGreaterThan(0);
        act(() => root.unmount());
    }, 60_000);

    it('ToolCardShell never measures after every render (the per-render layout effect is gone)', () => {
        const s = src('src/components/vpb/ToolCardShell.tsx');
        expect(s).not.toMatch(/useLayoutEffect\(\(\) => \{ measure\(\); \}\);/);
        expect(s).toMatch(/measureNextFrame\(measure\)/);
        expect(s).toMatch(/observeSize\(card, measure\)/);
    });
});

/* ── D: PostHog recorder after interactive ────────────────────────────────── */
describe('D — the session recorder starts after the app is interactive', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('load → 2 s with no long task → idle callback → start (never before)', async () => {
        vi.useFakeTimers();
        const { startRecorderWhenIdle, RECORDER_QUIET_MS } = await import('@/lib/posthog');
        let loadCb: (() => void) | null = null;
        let poCb: ((l: { getEntries: () => { startTime: number; duration: number }[] }) => void) | null = null;
        const base = Date.now();
        const now = () => Date.now() - base;               // vitest fakes Date with the timers
        class PO { static supportedEntryTypes = ['longtask']; constructor(cb: typeof poCb) { poCb = cb; } observe() {} disconnect() {} }
        const fakeWin = {
            document: { readyState: 'loading' },
            addEventListener: (_: string, cb: () => void) => { loadCb = cb; },
            performance: { now },
            PerformanceObserver: PO,
            setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
            requestIdleCallback: (cb: () => void) => setTimeout(cb, 1),
        } as unknown as Window;
        const start = vi.fn();
        startRecorderWhenIdle(start, fakeWin);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(start, 'not before the page has loaded').not.toHaveBeenCalled();
        loadCb!();
        await vi.advanceTimersByTimeAsync(1_000);
        poCb!({ getEntries: () => [{ startTime: now(), duration: 300 }] });   // the film is still opening
        await vi.advanceTimersByTimeAsync(RECORDER_QUIET_MS);
        expect(start, 'not while long tasks are still running').not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(RECORDER_QUIET_MS);
        expect(start).toHaveBeenCalledTimes(1);
    });

    it('init: recording off until then, canvas + timeline blocked from snapshots, error capture untouched', async () => {
        const s = src('src/lib/posthog.tsx');
        const { RECORDER_BLOCK } = await import('@/lib/posthog');
        expect(s).toMatch(/disable_session_recording: true/);
        expect(s).toMatch(/blockSelector: RECORDER_BLOCK/);
        expect(s.match(/startSessionRecording\(/g)?.length).toBe(1);
        expect(s).toMatch(/startRecorderWhenIdle\(\(\) => \{ try \{ ph\.startSessionRecording\(\)/);
        expect(RECORDER_BLOCK).toContain('.react-flow');
        expect(RECORDER_BLOCK).toContain('[data-st-timeline-tracks]');
        // BYOK: a shown key (type=text) must never reach a session recording.
        expect(RECORDER_BLOCK).toContain('.provider-card__key-input');
        expect(src(PANEL)).toMatch(/data-st-timeline-tracks=""/);
        expect(s).not.toMatch(/capture_exceptions:\s*false|disable_exception|autocapture:\s*false/);
    });
});

/* ── E: the hidden canvas draws light shells, no pictures ─────────────────── */
describe('E — behind Preview the canvas is light shells with no pictures', () => {
    it('withCanvasSpeed: hidden → light, and the light card gets no still', () => {
        const s = src('src/components/vpb/canvas-speed.tsx');
        expect(s).toMatch(/const hidden = useCanvasHidden\(\);\s*const light = useStore\(lightSel\) \|\| hidden;/);
        expect(s).toMatch(/<LightCard id=\{id\} type=\{type\} data=\{props\.data as Record<string, unknown>\} still=\{!hidden\} lightBox=\{lightBox\} \/>/);
        expect(src('src/components/vpb/MuybridgeNodeGraph.tsx')).toMatch(/< LOD_ZOOM \|\| canvasHiddenRef\.current\)/);
    });
    it('a light card with still=false loads no picture (no <img>, no thumb asked)', async () => {
        const { LightCard } = await import('@/components/vpb/canvas-speed');
        const host = document.createElement('div'); document.body.appendChild(host);
        const root = createRoot(host);
        media.reads.length = 0;
        act(() => { root.render(<ReactFlowProvider><LightCard id="n1" type="importNode" data={{ mediaType: 'image', imageUrl: 'data:image/png;base64,x', mediaKey: 'k1' }} still={false} /></ReactFlowProvider>); });
        expect(host.querySelector('[data-lite]')).not.toBeNull();
        expect(host.querySelector('img, video')).toBeNull();
        expect(media.reads).toEqual([]);
        act(() => root.unmount());
    });
});
