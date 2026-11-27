/* MAKE BOX locks (owner 2026-11-12, phase 1 — WORK_ORDER_ad_make_box.md). One file, six locks (LOCKS.md rows):
   a) Generate calls the SAME run as the shot card (getSegmentMaker = use-segment-runner `run`) / the SAME picture send as
      the Generate sheet (the generateImage executor with the sheet's own args) — spied, runners stubbed (no paid call).
   b) No price text in the Make box (the NO-PRICES lock's own matcher, read from its file).
   c) Picked engine = engine run: the pin the box showed is passed; no pin = refused (never "best available");
      the runner's own mismatch stop is still there ($0).
   d) Target by id; a stale id is refused before anything runs (also between takes).
   e) Muybridge opens on Preview + timeline, and the canvas stays mounted with its doors registered in that view.
   f) The engine chip lists every grid cell, unreachable ones grayed with the unlock line (GRAYED-MENUS list extended).
   Plus: TAKES run one after another; a refusal on take 2 stops 3..N and says how many landed. */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import { runVideoTakes, runPictureTakes, stoppedLine, removeFromTimeline, putBackOnTimeline, type MakeRunDeps, type MakeResult } from '@/lib/make-box/make-run';
import { resolutionChoices, durationChoices, madeLength } from '@/components/vpb/SegmentSettings';
import { followSelection, targetRefusal, NEW_CARD } from '@/lib/make-box/make-target';
import { drawerGroups, MAKE_MODES } from '@/lib/make-box/make-modes';
import { videoEngineRows, videoQualityChoices, pictureEngineRows } from '@/lib/make-box/make-engines';
import { getADMenuGroups } from '@/lib/assistant-director/ad-tools';
import { rankModels } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/menu-models';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { engineMenu } from '@/lib/studio-bridge/tool-engines';
import { DFR_PICK } from '@/lib/dfr-engine';
import { useMuybridgeView, arrivalView } from '@/stores/muybridge-view-store';
import CanvasHost from '@/components/vpb/ltx/CanvasHost';
import { registerMuybridgeReader, getMuybridgeReader, registerSegmentMaker, getSegmentMaker, registerCanvasCardDoors, getCanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import type { SegmentRunResult } from '@/components/vpb/ltx/use-segment-runner';
import { liftShotClip, placeShotTake } from '@/components/vpb/ltx/muybridge-handle';
import { useSegments } from '@/stores/segment-store';
import { createInitialEditorState, type EditorState } from '@/vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '@/vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import { insertGeneratedGapAsset, deleteClips } from '@/vendor/ltx-editor/frontend/views/editor/editor-actions';
import type { Asset } from '@/vendor/ltx-editor/frontend/types/project-model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

/** Stub deps: shots by id, a card run that records each call (and whether two overlapped). */
function stubDeps(over: Partial<MakeRunDeps> = {}, opts: { refuseOn?: number; shots?: string[] } = {}) {
    let shots = (opts.shots ?? ['shot-F']).map((id) => ({ id, prompt: 'Maya walks in' }));
    const calls: Array<{ id: string; pin?: string }> = [];
    let inFlight = 0, overlapped = false, take = 0;
    const make = vi.fn(async (id: string, pin?: string): Promise<SegmentRunResult> => {
        calls.push({ id, pin });
        inFlight++; if (inFlight > 1) overlapped = true;
        await new Promise((r) => setTimeout(r, 1));
        inFlight--;
        take++;
        if (opts.refuseOn === calls.length) return { ok: false, segmentId: id, error: 'The engine refused this one.' };
        return { ok: true, segmentId: id, clipId: `clip-${take}`, take, engine: 'Kling 4.0 Flash · fal.ai', seconds: 5, newTake: take > 1 };
    });
    const deps: MakeRunDeps = {
        maker: () => make,
        adder: () => (a) => { const id = `new-${shots.length}`; shots = [...shots, { id, prompt: a.prompt ?? '' }]; return { ok: true, segment: { id } }; },
        timelineEnd: () => 12,
        segments: () => shots,
        update: vi.fn(),
        clipKey: (clipId) => `media:${clipId}`,
        probe: async () => ({ opens: true, width: 1280, height: 704, durationS: 5 }),
        hasSound: async () => true,
        execute: vi.fn(async () => ({ status: 'done' as const, result: { ok: true, message: 'Made an image with Nano Banana 2 · via fal.ai.',
            data: { image: { mediaKey: 'media:pic-1', label: 'Rosie\'s diner at night' }, cardId: 'pic-card-1' } } })),
        ...over,
    };
    return { deps, make, calls, get overlapped() { return overlapped; }, drop: (id: string) => { shots = shots.filter((s) => s.id !== id); } };
}

describe('a) Generate = the card\'s run / the Generate sheet\'s send (one action, three doors)', () => {
    it('video: each take calls the registered card run with the shot id and the pin the box showed', async () => {
        const s = stubDeps();
        const out: MakeResult[] = [];
        await runVideoTakes({ target: 'shot-F', pin: 'fal-kling-v4-flash|kling-v4-flash', takes: 2 }, s.deps, (r) => out.push(r));
        expect(s.calls).toEqual([{ id: 'shot-F', pin: 'fal-kling-v4-flash|kling-v4-flash' }, { id: 'shot-F', pin: 'fal-kling-v4-flash|kling-v4-flash' }]);
        expect(out.map((r) => [r.ok, r.take, r.measured])).toEqual([[true, 1, '1280×704 · 5 s · with sound'], [true, 2, '1280×704 · 5 s · with sound']]);
    });

    it('"a new card": made through the canvas\'s own adder first (with the shown engine), then the same run', async () => {
        const s = stubDeps();
        const out: MakeResult[] = [];
        const r = await runVideoTakes({ target: NEW_CARD, pin: 'fal-ltx|ltx-2-5-fast', takes: 1, draft: { prompt: 'A diner at dawn', modelPick: 'fal-ltx|ltx-2-5-fast', duration: 6 } }, s.deps, (x) => out.push(x));
        expect(r.shotId).toBe('new-1');
        expect(s.deps.update).toHaveBeenCalledWith('new-1', { duration: 6 });
        expect(s.calls).toEqual([{ id: 'new-1', pin: 'fal-ltx|ltx-2-5-fast' }]);
    });

    it('picture: the generateImage executor with the Generate sheet\'s own args, approved by the click', async () => {
        const s = stubDeps();
        const out: MakeResult[] = [];
        const args = { prompt: 'Rosie\'s diner at night', providerId: 'fal-nano-banana|nano-banana-2', aspectRatio: '16:9', quality: 'hd' as const };
        await runPictureTakes(args, 1, s.deps, (r) => out.push(r));
        expect(s.deps.execute).toHaveBeenCalledWith({ tool: 'generateImage', args }, { approved: true });
        expect(out[0]).toMatchObject({ ok: true, mediaKey: 'media:pic-1', cardId: 'pic-card-1', checked: true, measured: '1280×704' });
    });

    it('the live doors are the existing functions (no copy): card run + generateImage executor', () => {
        const box = src('src/lib/make-box/make-fill.ts');
        expect(box).toMatch(/maker: getSegmentMaker/);
        expect(box).toMatch(/\.executeADTool\(call, opts\)/);
        // The Generate sheet's onGenerate reaches the same executor (runToolApproved → executeADTool) with the same args.
        expect(src('src/components/assistant-director/AssistantDirectorOverlay.tsx')).toMatch(/runToolApproved\(\s*'generateImage',\s*\{ prompt, providerId, aspectRatio, quality[ ,]/); // model-names-1: + windowChangedFrom when the director changed it
        expect(src('src/lib/assistant-director/use-assistant-director.ts')).toMatch(/const runToolApproved[\s\S]{0,900}executeADTool\(\{ tool, args \}, \{ approved: true \}\)/);
        // The card's Make it IS the registered maker (use-segment-runner `run` + the card's cables).
        expect(src('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/registerSegmentMaker\(\(id, pin\) => \{[\s\S]{0,200}return run\(id,/);
        // No AD tool was added for the Make box (phase 2 is the AD's Make card).
        expect(getADMenuGroups().flatMap((g) => g.items).some((i) => i.toolKey.startsWith('make:'))).toBe(false);
    });
});

describe('TAKES: serial, and a refusal stops the rest', () => {
    it('never two runs at once', async () => {
        const s = stubDeps();
        await runVideoTakes({ target: 'shot-F', pin: 'p', takes: 3 }, s.deps, () => {});
        expect(s.calls).toHaveLength(3);
        expect(s.overlapped).toBe(false);
    });
    it('a refusal on take 2 stops takes 3–4 and says how many landed', async () => {
        const s = stubDeps({}, { refuseOn: 2 });
        const out: MakeResult[] = [];
        const r = await runVideoTakes({ target: 'shot-F', pin: 'p', takes: 4 }, s.deps, (x) => out.push(x));
        expect(s.calls).toHaveLength(2);
        expect(r.landed).toBe(1);
        expect(out[1]).toMatchObject({ ok: false, checked: false });
        expect(out[1].line).toBe('The engine refused this one. Takes 3–4 were not started. 1 of 4 landed.');
        expect(stoppedLine(3, 4, 2)).toBe('Take 4 was not started. 2 of 4 landed.');
    });
    it('pictures too', async () => {
        const s = stubDeps({ execute: vi.fn().mockResolvedValueOnce({ status: 'done', result: { ok: true, message: 'ok', data: { image: { mediaKey: 'k' } } } })
            .mockResolvedValueOnce({ status: 'done', result: { ok: false, message: 'Nano Banana 2 can\'t run: add a fal.ai key.' } }) });
        const out: MakeResult[] = [];
        await runPictureTakes({ prompt: 'x y z', providerId: 'a|b', aspectRatio: '16:9', quality: 'hd' }, 3, s.deps, (x) => out.push(x));
        expect(s.deps.execute).toHaveBeenCalledTimes(2);
        expect(out[1].line).toMatch(/Take 3 was not started\. 1 of 3 landed\.$/);
    });
    it('a saved file that does not open is a loud failure, never green', async () => {
        const s = stubDeps({ probe: async () => ({ opens: false, why: 'it does not play' }) });
        const out: MakeResult[] = [];
        await runVideoTakes({ target: 'shot-F', pin: 'p', takes: 2 }, s.deps, (x) => out.push(x));
        expect(out).toHaveLength(1);
        expect(out[0]).toMatchObject({ ok: false, checked: false });
        expect(s.calls).toHaveLength(1);
    });
});

describe('b) NO prices in the Make box', () => {
    // The NO-PRICES lock's own matcher, read from its file (one rule, never a second copy that drifts).
    const lock = src('src/__tests__/no-prices-lock.test.ts');
    const MONEY = new RegExp(/const MONEY = \/(.+)\/;/.exec(lock)![1]);
    it('the box, its logic and its result card carry no price text or price formatter', () => {
        for (const f of ['src/components/assistant-director/MakeBox.tsx', 'src/lib/make-box/make-run.ts', 'src/lib/make-box/make-engines.ts', 'src/lib/make-box/make-modes.ts', 'src/lib/make-box/make-target.ts', 'src/lib/make-box/make-fill.ts', 'src/lib/assistant-director/ad-make-box-tools.ts']) {
            const text = src(f);
            expect(text, f).not.toMatch(MONEY);
            expect(text, f).not.toMatch(/pictureUsd|videoCellLine|pricedQuoteLine|priceWords|\.usd\b|formatUsd/);
        }
    });
    it('every result line built from a real run has no price', async () => {
        const s = stubDeps();
        const out: MakeResult[] = [];
        await runVideoTakes({ target: 'shot-F', pin: 'p', takes: 1 }, s.deps, (x) => out.push(x));
        await runPictureTakes({ prompt: 'abc', providerId: 'a|b', aspectRatio: '1:1', quality: '4k' }, 1, s.deps, (x) => out.push(x));
        for (const r of out) expect(JSON.stringify(r)).not.toMatch(MONEY);
    });
});

describe('c) picked engine = engine run', () => {
    it('no pin = refused, nothing run (Generate never falls back to "best available")', async () => {
        const s = stubDeps();
        const out: MakeResult[] = [];
        await runVideoTakes({ target: 'shot-F', pin: '', takes: 1 }, s.deps, (x) => out.push(x));
        expect(s.make).not.toHaveBeenCalled();
        expect(out[0].line).toMatch(/Nothing was spent/);
    });
    it('the card run still stops loudly, $0, when the grid would now run another cell than the pin', () => {
        expect(src('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/if \(pin && pin !== cell\.pick\) return stop\(`The card you approved showed \$\{pin\}[^`]*Nothing was spent/);
        // The box passes exactly the pick its own videoCell answer showed.
        expect(src('src/components/assistant-director/MakeBox.tsx')).toMatch(/pin: c\.pick/);
        expect(src('src/components/assistant-director/MakeBox.tsx')).toMatch(/runVideoTakes\(\{ target, pin: cell\.pin/);
    });
});

describe('d) target by id; stale refused', () => {
    const segs = [{ id: 'a', clipId: 'c1' }, { id: 'b', clipId: 'c2' }];
    it('follows exactly one selected card, or one selected clip that is a shot\'s; never a guess', () => {
        expect(followSelection(['b'], [], segs)).toBe('b');
        expect(followSelection(['a', 'b'], [], segs)).toBeNull();
        expect(followSelection([], ['c2'], segs)).toBe('b');
        expect(followSelection([], ['c9'], segs)).toBeNull();
        expect(followSelection([], ['c1', 'c2'], segs)).toBeNull();
        expect(followSelection([], [], segs)).toBeNull();
    });
    it('nothing picked / a gone id = refused; "a new card" and pictures go', () => {
        expect(targetRefusal(null, segs, 'video')).toMatch(/Pick what this video is for/);
        expect(targetRefusal('gone', segs, 'video')).toMatch(/no longer in the film/);
        expect(targetRefusal(NEW_CARD, segs, 'video')).toBeNull();
        expect(targetRefusal('a', segs, 'video')).toBeNull();
        expect(targetRefusal(null, segs, 'picture')).toBeNull();
    });
    it('a stale id never runs — and a shot deleted between takes stops the rest', async () => {
        const s = stubDeps();
        const out: MakeResult[] = [];
        await runVideoTakes({ target: 'gone', pin: 'p', takes: 2 }, s.deps, (x) => out.push(x));
        expect(s.make).not.toHaveBeenCalled();
        expect(out[0].ok).toBe(false);
        const s2 = stubDeps();
        const out2: MakeResult[] = [];
        await runVideoTakes({ target: 'shot-F', pin: 'p', takes: 3 }, s2.deps, (x) => { out2.push(x); s2.drop('shot-F'); });
        expect(s2.calls).toHaveLength(1);
        expect(out2[1].line).toMatch(/no longer in the film\. Takes 2–3 were not started\. 1 of 3 landed\./);
    });
});

describe('e) Muybridge opens on Preview + timeline; the canvas stays mounted with its doors', () => {
    let host: HTMLDivElement; let root: Root;
    beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
    afterEach(() => { act(() => root.unmount()); host.remove(); });

    it('the default view is Preview, from EVERY page (owner 2026-11-13: always Preview + timeline on arrival)', () => {
        expect(useMuybridgeView.getState().view).toBe('preview');
        expect(arrivalView(null)).toBe('preview');
        expect(arrivalView('/bible')).toBe('preview');
        expect(arrivalView('/storyboard')).toBe('preview');
        expect(arrivalView('/develop')).toBe('preview');
        useMuybridgeView.getState().setView((v) => (v === 'canvas' ? 'preview' : 'canvas'));
        expect(useMuybridgeView.getState().view).toBe('canvas');
        useMuybridgeView.getState().setView('preview');
    });

    it('first mount straight into Preview (hidden): readTimeline, makeSegment and canvasCardDoors are registered', () => {
        function FakeCanvas() {
            useEffect(() => {
                registerMuybridgeReader(() => ({ ok: true }) as never);
                registerSegmentMaker(async (id) => ({ ok: false, segmentId: id, error: 'stub' }));
                registerCanvasCardDoors({} as never);
                return () => { registerMuybridgeReader(null); registerSegmentMaker(null); registerCanvasCardDoors(null); };
            }, []);
            return <div />;
        }
        act(() => root.render(<CanvasHost hidden={useMuybridgeView.getState().view !== 'canvas'}><FakeCanvas /></CanvasHost>));
        expect((host.querySelector('[data-canvas-host]') as HTMLElement).hasAttribute('inert')).toBe(true);
        expect(getMuybridgeReader()).not.toBeNull();
        expect(getSegmentMaker()).not.toBeNull();
        expect(getCanvasCardDoors()).not.toBeNull();
    });

    it('one state: VideoEditor reads the store; NO top-bar switch (owner 2026-11-13: it duplicated the bottom-left icons); the door registrations never wait for the canvas view', () => {
        const ve = src('src/vendor/ltx-editor/frontend/views/VideoEditor.tsx');
        expect(ve).toMatch(/const storeView = useMuybridgeView\(s => s\.view\)/);
        expect(ve).toMatch(/const setCenterView = useMuybridgeView\(s => s\.setView\)/);
        expect(ve).not.toMatch(/useState<'preview' \| 'canvas'>/);
        expect(ve).toContain('{centerContent && <CanvasHost hidden={canvasHidden}>{centerContent}</CanvasHost>}');
        expect(ve).toMatch(/storytown:open-segment[\s\S]{0,40}/);
        expect(src('src/components/AppHeader.tsx')).not.toMatch(/MuybridgeViewSwitch|Canvas \(advanced\)/);
        expect(src('src/components/AppHeader.tsx')).toMatch(/useMuybridgeArrival\(\)/);
        for (const f of ['src/components/vpb/ltx/use-segment-runner.ts', 'src/components/vpb/ltx/MuybridgeCanvasBridge.tsx']) expect(src(f), f).not.toMatch(/useCanvasHidden/);
    });
});

describe('f) every engine visible; unreachable grayed with the unlock line', () => {
    const FAL_ONLY = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-11-12' };
    it('video ENGINE = every grid row for the job (as videoCell sees it), locked ones grayed with their unlock words', () => {
        for (const job of ['text-to-video', 'image-to-video', 'first-last-frame'] as const) {
            const ranked = rankModels(CAPABILITY_MAP, job, FAL_ONLY as never);
            const rows = videoEngineRows(ranked);
            expect(rows.length, job).toBe(ranked.filter((r) => !gridCellByMenuId(`${r.model.manifestId}|${r.model.modelId}`)?.wireOwner).length);
            const locked = rows.filter((r) => r.disabled);
            expect(locked.length, job).toBeGreaterThan(0);
            for (const r of locked) expect(r.unlock, r.id).toBeTruthy();
            expect(rows.some((r) => !r.disabled), job).toBe(true);
            expect(JSON.stringify(rows)).not.toMatch(/\$\s?\d/);
        }
    });
    it('LTX on your GPU has a QUALITY choice: Standard | Fidelity (DFR) = the DFR engine row', () => {
        const rows = [{ id: 'comfyui|ltx-2.5-text-image-to-video-v2', label: 'LTX-2.5 · your GPU', disabled: false }, { id: DFR_PICK, label: 'LTX 2.5 · Fidelity (DFR) · your GPU', disabled: true, unlock: 'StoryTown has not asked your GPU’s Fidelity (DFR) door yet' },
            { id: 'fal-ltx|ltx-2-5-fast', label: 'LTX 2.5 Fast · fal.ai', disabled: false }];
        const q = videoQualityChoices(rows, 'gpu:local|comfyui|ltx-2.5-text-image-to-video-v2');
        expect(q.map((c) => [c.label, c.pick, c.disabled])).toEqual([['Standard', 'comfyui|ltx-2.5-text-image-to-video-v2', false], ['Fidelity (DFR)', DFR_PICK, true]]);
        expect(q[1].unlock).toMatch(/Fidelity/);
        expect(videoQualityChoices(rows, DFR_PICK).map((c) => c.pick)).toEqual(['comfyui|ltx-2.5-text-image-to-video-v2', DFR_PICK]);
        expect(videoQualityChoices(rows, 'fal-ltx|ltx-2-5-fast')).toEqual([]);   // a cloud engine: no quality chip
    });
    it('picture ENGINE = the runnable list + every other text-to-image grid cell, grayed', () => {
        const menu = engineMenu('text-to-image', FAL_ONLY);
        const runnable = menu.filter((e) => !e.disabled).map((e) => ({ id: e.id, label: e.label }));
        const rows = pictureEngineRows(runnable, menu);
        expect(rows.length).toBe(menu.length);
        for (const r of rows.filter((x) => x.disabled)) expect(r.unlock, r.id).toBeTruthy();
    });
    it('the Make box reads the grid helpers (no hand list)', () => {
        const box = src('src/components/assistant-director/MakeBox.tsx');
        expect(box).toMatch(/\bengineMenu\(/);
        expect(box).toMatch(/videoEngineRows\(plan\.ranked\)/);
    });
});

describe('ONE "+" menu: the Make modes are the drawer\'s first group', () => {
    it('Make · Picture and Make · Video come first; the AD tool groups and the file entry follow unchanged', () => {
        const tools = getADMenuGroups();
        const g = drawerGroups(tools);
        expect(g[0].heading).toBe('Make');
        expect(g[0].items.map((i) => [i.label, i.action, i.mode])).toEqual(MAKE_MODES.map((m) => [`Make · ${m.label}`, 'make', m.id]));
        // Owner 2026-11-13: the modes are the ONE way in — the old "Make an image" / "Make a video" rows are gone from the
        // drawer (the AD tools themselves stay); every other tool row follows unchanged.
        const rows = g.flatMap((x) => x.items);
        expect(rows.filter((i) => /^make (an? )?(image|picture|video)|^make · /i.test(i.label)).map((i) => i.label)).toEqual(['Make · Picture', 'Make · Video']);
        expect(rows.some((i) => i.toolKey === 'generateImage' || i.toolKey === 'generateVideo')).toBe(false);
        expect(tools.flatMap((x) => x.items).some((i) => i.toolKey === 'generateImage')).toBe(true);   // the tool still lives
        expect(g.slice(1).flatMap((x) => x.items)).toEqual(tools.flatMap((x) => x.items).filter((i) => !['generateImage', 'generateVideo'].includes(i.toolKey)));
        expect(g.flatMap((x) => x.items).some((i) => i.action === 'file')).toBe(true);
        const overlay = src('src/components/assistant-director/AssistantDirectorOverlay.tsx');
        expect(overlay).toMatch(/drawerGroups\(getADMenuGroups\(\)\)/);
        // Chat stays exactly as today: the input, the "+", Brain, Approval, mic and send are still the plain box —
        // H-RT-21 (owner 2026-11-13): and they stay UNDER an open Make box (it no longer replaces them).
        expect(overlay).toMatch(/\{makeMode && \(\s*<MakeBox[\s\S]*?\)\}[\s\S]*?ref=\{composerInputRef\}[\s\S]*?<BrainPicker compact className="ad-opt-brain" \/>[\s\S]*?<ApprovalPicker \/>[\s\S]*?className="ad-send"/);
    });
});

describe('the box draws (jsdom): Video on the selected shot, Picture on a new card, no price on screen', () => {
    let host: HTMLDivElement; let root: Root;
    beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
    afterEach(() => { act(() => root.unmount()); host.remove(); });
    const MONEY = new RegExp(/const MONEY = \/(.+)\/;/.exec(src('src/__tests__/no-prices-lock.test.ts'))![1]);

    it('follows the one selected shot by id; ✕ back to chat; Picture says where it lands', async () => {
        const { useSegments } = await import('@/stores/segment-store');
        const { default: MakeBox } = await import('@/components/assistant-director/MakeBox');
        const seg = { id: 'shot-F', timelineId: 't', trackId: 'v1', start: 0, duration: 5, job: 'text-to-video', source: { kind: 'words' }, prompt: 'Maya walks into the diner',
            status: 'empty', createdAt: 0, updatedAt: 0 };
        act(() => { useSegments.setState({ segments: [seg] as never, selectedIds: ['shot-F'] }); });
        const back = vi.fn();
        await act(async () => { root.render(<MakeBox mode="video" onBack={back} />); });
        expect(host.querySelector('[data-testid="mk-mode-chip"]')!.textContent).toBe('Make · Video');
        expect(host.querySelector('[data-testid="mk-target"]')!.textContent).toMatch(/Making for: .*Maya walks into the diner.*\(selected\)/);
        expect((host.querySelector('[data-testid="mk-prompt"]') as HTMLTextAreaElement).value).toBe('Maya walks into the diner');   // the shot's own words
        expect(host.querySelector('[data-testid="mk-chip-engine"]')).not.toBeNull();
        expect(host.textContent).not.toMatch(MONEY);
        act(() => { (host.querySelector('[data-testid="mk-back"]') as HTMLButtonElement).click(); });
        expect(back).toHaveBeenCalled();
        // The shot deleted while the box is open → the plain refusal, Generate off.
        act(() => { useSegments.setState({ segments: [], selectedIds: [] }); });
        expect(host.querySelector('[data-testid="mk-target"]')!.textContent).toMatch(/nothing selected/);
        expect((host.querySelector('[data-testid="mk-generate"]') as HTMLButtonElement).disabled).toBe(true);
        await act(async () => { root.render(<MakeBox mode="picture" onBack={back} />); });
        expect(host.querySelector('[data-testid="mk-target"]')!.textContent).toMatch(/a new picture card/);
        expect(host.textContent).not.toMatch(MONEY);
    });
});

/* Owner 2026-11-13: the result card = Keep · Retake · Remove from timeline (video) / Keep · Retake (picture). The take is
   ALREADY on its shot's spot (the card's run put it there) — no "Send to timeline". Remove never deletes (TAKES RULE). */
describe('the result card: Keep · Retake · Remove from timeline; Remove never deletes', () => {
    /** A clip with takes by vault key (the asset's takes[]) + which one shows — the version switcher's own rule (by key). */
    function fakeClip(keys: string[], showing: string) {
        const clip = { takes: [...keys], showing };
        return { clip, doors: {
            clipKey: (id: string) => (id === 'clip-1' ? clip.showing : null),
            switcher: (id: string, key: string) => (id === 'clip-1' && clip.takes.includes(key) ? (clip.showing = key, { ok: true as const }) : { ok: false as const, error: 'That version\'s media is no longer on this clip.' }),
        } };
    }
    it('the run records the take that showed BEFORE it (by key) — what Remove puts back; a first take has none', async () => {
        let clipId: string | undefined;
        const s = stubDeps({ segments: () => [{ id: 'shot-F', ...(clipId ? { clipId } : {}) }] });
        s.make.mockImplementation(async (id: string) => { const take = clipId ? 2 : 1; clipId = 'clip-1'; return { ok: true, segmentId: id, clipId: 'clip-1', take, engine: 'LTX', seconds: 6, newTake: take > 1 }; });
        const out: MakeResult[] = [];
        await runVideoTakes({ target: 'shot-F', pin: 'p', takes: 2 }, { ...s.deps, maker: () => s.make }, (r) => out.push(r));
        expect(out[0].prevKey).toBeUndefined();
        expect(out[1].prevKey).toBe('media:clip-1');
    });
    it('Remove: the previous take returns through the version switcher; the removed take is STILL in the shot\'s takes; Put back brings it back', () => {
        const { clip, doors } = fakeClip(['media:take-1', 'media:take-2'], 'media:take-2');
        const r = { id: 'x', mode: 'video', ok: true, take: 2, run: 1, runs: 1, line: '', checked: true, clipId: 'clip-1', shotId: 'shot-F', mediaKey: 'media:take-2', prevKey: 'media:take-1',
            again: { mode: 'video', shotId: 'shot-F', pin: 'p' } } as MakeResult;
        const m = removeFromTimeline(r, doors);
        expect(m).toMatchObject({ ok: true });
        expect(clip.showing).toBe('media:take-1');
        expect(clip.takes).toContain('media:take-2');   // never deleted
        expect(removeFromTimeline(r, doors)).toMatchObject({ ok: false, line: expect.stringMatching(/not on the timeline now/) });
        expect(putBackOnTimeline(r, doors)).toMatchObject({ ok: true });
        expect(clip.showing).toBe('media:take-2');
    });
    it('a first take: Remove takes the clip off through the shot-take doors (by shot id), says so, Put back brings it back', () => {
        let onTl: string | null = 'clip-1';
        const calls: string[] = [];
        const doors = {
            clipKey: (id: string) => (id === onTl ? 'media:take-1' : null),
            switcher: null,
            shotClip: (id: string) => (id === 'shot-F' ? onTl : null),
            takes: {
                lift: (id: string) => { calls.push(`lift ${id}`); onTl = null; return { ok: true as const, clipId: 'clip-1' }; },
                place: (id: string, snd: boolean) => { calls.push(`place ${id} ${snd}`); onTl = 'clip-2'; return { ok: true as const, clipId: 'clip-2' }; },
            },
        };
        const r = { id: 'x', mode: 'video', ok: true, take: 1, run: 1, runs: 1, line: '', checked: true, clipId: 'clip-1', shotId: 'shot-F', mediaKey: 'media:take-1', sound: true,
            again: { mode: 'video', shotId: 'shot-F', pin: 'p' } } as MakeResult;
        expect(removeFromTimeline(r, doors)).toEqual({ ok: true, line: 'Take 1 is off the timeline — it stays in the Bin and on the shot. Put back on timeline brings it back.' });
        expect(removeFromTimeline(r, doors)).toMatchObject({ ok: false, line: expect.stringMatching(/not on the timeline now/) });
        expect(putBackOnTimeline(r, doors)).toEqual({ ok: true, line: 'Take 1 is back on the timeline.' });
        expect(calls).toEqual(['lift shot-F', 'place shot-F true']);
        // a second Remove after Put back works on the NEW clip (by shot id, never the stale clip id)
        expect(removeFromTimeline(r, doors).ok).toBe(true);
        expect(removeFromTimeline(r, { ...doors, takes: null }).ok).toBe(false);
    });
    it('a first take, real editor + shot store: the clip (and its sound) leave the timeline; the asset stays in the Bin with its take; the shot keeps it; Put back = same asset, same range', () => {
        const asset = { id: 'seg-asset-1', type: 'video', path: 'blob:x', takes: [{ path: 'blob:x', createdAt: 1 }], activeTakeIndex: 0 } as unknown as Asset;
        let st = createInitialEditorState({
            assets: [asset], bins: {}, activeTimelineId: 'tl-1',
            timelines: [{ id: 'tl-1', name: 'T', createdAt: 0, subtitles: [],
                tracks: [{ id: 'tv', name: 'V1', kind: 'video', locked: false, muted: false, sourcePatched: true }, { id: 'ta', name: 'A1', kind: 'audio', locked: false, muted: false, sourcePatched: true }],
                clips: [] }],
        } as unknown as EditorState['editorModel'], { ...DEFAULT_LAYOUT });
        st = insertGeneratedGapAsset(st, { gap: { trackIndex: 0, startTime: 4, endTime: 10 }, asset, createAudio: true });
        const clips = () => st.editorModel.timelines[0].clips;
        const v1 = clips().find((c) => c.type === 'video')!;
        useSegments.setState({ segments: [{ id: 'shot-F', timelineId: 'tl-1', trackId: 'tv', start: 4, duration: 6, clipId: v1.id, status: 'done' } as never] });
        const ed = { getState: () => st, deleteClips: (ids: string[]) => { st = deleteClips(st, ids); },
            insertGeneratedGapAsset: (p: Parameters<typeof insertGeneratedGapAsset>[1]) => { st = insertGeneratedGapAsset(st, p); } };
        const shot = () => useSegments.getState().segments.find((s) => s.id === 'shot-F')!;

        expect(liftShotClip('shot-F', ed)).toEqual({ ok: true, clipId: v1.id });
        expect(clips()).toEqual([]);                                             // picture AND its linked sound off the timeline
        expect(st.editorModel.assets).toEqual([asset]);                          // still in the Bin, untouched (path, takes)
        expect(shot()).toMatchObject({ clipId: undefined, status: 'empty', takeAssetId: 'seg-asset-1' });   // the shot stays, its take remembered

        const back = placeShotTake('shot-F', true, ed);
        expect(back.ok).toBe(true);
        const v2 = clips().find((c) => c.type === 'video')!;
        expect(v2).toMatchObject({ assetId: 'seg-asset-1', startTime: 4, duration: 6, trackIndex: 0 });
        expect(clips().some((c) => c.type === 'audio' && c.linkedClipIds?.includes(v2.id))).toBe(true);
        expect(st.editorModel.assets).toHaveLength(1);                           // never a copy of the media
        expect(shot()).toMatchObject({ clipId: v2.id, status: 'done' });
        expect(placeShotTake('shot-F', true, ed).ok).toBe(false);                // already on the timeline → refused
    });
    it('the card: no "Send to timeline", no delete; Remove goes through the version switcher; Keep says Kept', () => {
        const box = src('src/components/assistant-director/MakeBox.tsx');
        // ad-drawer-5: the take doors + the card (the doors are shared with the drawer's AssetActions, above the card).
        const card = box.slice(box.indexOf('const takeDoors = '), box.indexOf('export async function retakeAsking')) + box.slice(box.indexOf('export function MakeResultCard'));
        expect(card).not.toMatch(/Send to timeline|getShotTimelineSender|deleteClips|deleteShots|removeShot|getTimelineDeleter/);
        expect(card).toMatch(/>Keep</);
        expect(card).toMatch(/Remove from timeline/);
        expect(card).toMatch(/getSegmentVersionSwitcher\(\)/);
        expect(card).toMatch(/Kept/);
        // Remove only on a video take (pictures have no timeline): a picture's timeline button is never live (greyed in the drawer, hidden in the chat).
        expect(card).toMatch(/r\.mode !== 'video' \? 'A picture can\\'t go on the timeline by itself/);
        const run = src('src/lib/make-box/make-run.ts');
        expect(run).not.toMatch(/deleteClips|deleteShots|removeShot|getTimelineDeleter/);
    });
});

describe('RESOLUTION and LENGTH: one source for the card and the Make box chip', () => {
    it('a cloud engine\'s size rows are real pixels (LTX 2.5 Fast on fal: 1280×720), never "720p"', () => {
        const rows = resolutionChoices({ job: 'text-to-video', inputs: ['text'], resolutions: ['1080p', '1440p', '2160p'] } as never, 'fal-ltx', '720p', false, 'ltx-2-5-fast', '16:9');
        expect(rows.find((r) => r.value === '1080p')?.label).toBe('1920×1080');
        expect(rows.every((r) => !/^\d+p$|^4K$/i.test(r.label))).toBe(true);
        // Both doors read these rows: the Properties picker (the shared ResolutionPicker — since owner GO 2026-11-14 the
        // card's back is read-only, every setting is in the panel) and the Make box chip.
        expect(src('src/components/vpb/SegmentSettings.tsx')).toContain('<ResolutionPicker seg={seg} plan={plan}');
        // FIX P1 (KC11-2): the picker shows plan.resolutionRows, or — with a take on this engine — the SAME shotPlanRows rows
        expect(src('src/components/vpb/SegmentSettings.tsx')).toMatch(/const rows = madePx \? shotPlanRows\([^)]*\)\.resolutionRows : plan\.resolutionRows;/);
        expect(src('src/components/vpb/SegmentSettings.tsx')).toMatch(/<CardPicker value=\{value\} rows=\{rows\}/);
        expect(src('src/components/assistant-director/MakeBox.tsx')).toMatch(/plan\.resolutionRows\.map/);
    });
    it('the length shown is the length REALLY made: an engine minimum of 6 s wins over the shot\'s 5 s', () => {
        const rows = durationChoices({ job: 'text-to-video', inputs: ['text'], durationsSec: [6, 8, 10] } as never, 5);
        expect(madeLength(rows, 5)).toBe(6);
        expect(madeLength(rows, 8)).toBe(8);
        expect(madeLength(rows, 30)).toBe(10);
        expect(madeLength([], 5)).toBe(5);
        expect(src('src/components/vpb/SegmentSettings.tsx')).toContain('<DurationPicker seg={seg} plan={plan}');
        expect(src('src/components/vpb/SegmentSettings.tsx')).toMatch(/value=\{plan\.lengthMade\}/);
        expect(src('src/components/assistant-director/MakeBox.tsx')).toMatch(/setting="length" value=\{String\(plan\.lengthMade\)\}/);
    });
});
