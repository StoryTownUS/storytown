// @vitest-environment jsdom
/**
 * AD-DOOR-3 — export, the live picture tools, media import (ad-media-export-tools + components/vpb/ltx/media-export-door).
 *
 * ONE action, TWO doors: the export runs through the REAL Export window (ExportModal rendered in a real editor store):
 * the AD sets the window's own pickers and presses its own Export button, so the SAME render + save functions run as
 * when the director clicks. Insert / Overwrite go through the REAL editor actions (insertSourceEdit / overwriteSourceEdit).
 * Also: door not registered → plain refusal; values validated against the window's own lists; not-live tools refused.
 */
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

const web = vi.hoisted(() => ({
    render: vi.fn(async (input: { codec?: string }) => new Blob([`video:${input.codec}`], { type: 'video/mp4' })),
    save: vi.fn(async (_b: Blob, name: string) => ({ fileName: name, result: {} })),
}));
vi.mock('@/components/vpb/ltx/web-export', () => ({
    renderTimelineWeb: (input: { codec?: string }, opts: { onProgress?: (p: number, l: string) => void }) => { opts.onProgress?.(0.5, 'Rendering'); return web.render(input); },
    WebExportAbortedError: class extends Error {},
}));
vi.mock('@/components/vpb/ltx/web-export-input', () => ({
    toWebExportInput: (_m: unknown, s: { codec: string; width: number; fps: number; quality: number }) => ({ clips: [{ mediaKey: 'k1' }], ...s }),
}));
vi.mock('@/components/vpb/ltx/prores-render', () => ({ renderTimelineProRes: vi.fn() }));
vi.mock('@/components/vpb/ltx/electron-runtime-shim', () => ({ isElectronShim: () => true }));
vi.mock('@/lib/authorship/app/export-door', () => ({ saveExport: web.save, digitalSourceForFilmKeys: () => null }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }) }));

import { ExportModal } from '../vendor/ltx-editor/frontend/components/ExportModal';
import { EditorStoreProvider, createEditorStore, useEditorStore, type EditorActions } from '../vendor/ltx-editor/frontend/views/editor/editor-store';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import * as editorActions from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import { selectShowExportModal } from '../vendor/ltx-editor/frontend/views/editor/editor-selectors';
import { makeMediaExportDoor, mediaCardType, planPlaceAsset } from '@/components/vpb/ltx/media-export-door';
import { makeTimelineEditDoor } from '@/components/vpb/ltx/timeline-edit-door';
import {
    registerMediaExportDoor, registerTimelineEditDoor, registerPictureToolDoor, getExportRunner, setExportStatus, type PictureToolDoor,
} from '@/components/vpb/ltx/muybridge-handle';
import {
    AD_MEDIA_EXPORT_TOOLS, exportTimeline, readExport, exportPickFrom, cropRectFrom, addPictureToolCard, runPictureToolCard,
    readMediaAssets, importMediaFromDisk, replaceClipFromDisk, placeMediaOnTimeline, NOT_A_CARD_DOOR,
} from '@/lib/assistant-director/ad-media-export-tools';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { SELF_CHECKED, CONFIRMS, MEDIA_CHECKED } from '@/lib/assistant-director/ad-change-check';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { CROP_ASPECTS } from '@/lib/image-local-ops';
import { TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { toast } from 'sonner';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const asset = (id: string, type: 'video' | 'audio' | 'image', duration: number) =>
    ({ id, type, path: `/m/${id}.mp4`, prompt: `Imported: ${id}.mp4`, duration, createdAt: 0, resolution: '1920x1080' });
function model() {
    return {
        assets: [asset('a-vid', 'video', 4), asset('a-snd', 'audio', 3)], bins: {},
        timelines: [{
            id: 'tl-1', name: 'Cut One', createdAt: 0,
            tracks: [
                { id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' as const },
                { id: 'track-a1', name: 'A1', muted: false, locked: false, sourcePatched: true, kind: 'audio' as const },
            ],
            clips: [{ id: 'c1', assetId: 'a-vid', asset: asset('a-vid', 'video', 4), type: 'video', startTime: 0, duration: 4, trimStart: 0, trimEnd: 0, speed: 1, trackIndex: 0 }],
            subtitles: [],
        }],
        activeTimelineId: 'tl-1',
    } as unknown as EditorState['editorModel'];
}
/** The editor's actions wired EXACTLY like useEditorActions (editor-store.tsx). */
function actionsFor(store: ReturnType<typeof createEditorStore>): EditorActions {
    const out = {} as Record<string, (...a: unknown[]) => void>;
    for (const [key, fn] of Object.entries(editorActions as unknown as Record<string, (...a: unknown[]) => unknown>)) {
        out[key] = (...args) => {
            const apply = key === 'undo' || key === 'redo' ? store.getState().setStateWithoutHistory : store.getState().setStateWithHistory;
            apply((prev: EditorState) => fn(prev, ...args) as EditorState);
        };
    }
    return out as unknown as EditorActions;
}

let store: ReturnType<typeof createEditorStore>;
let root: Root | null = null;
let host: HTMLElement;
const hooks = { exportEditPackage: vi.fn(async (o?: { fps?: number }) => ({ fileName: 'StoryTown_Cut_One.zip', savedTo: "the browser's Downloads folder (StoryTown_Cut_One.zip)", files: ['Cut_One.xml', 'Cut_One.fcpxml', 'media/S01_a.mp4'], mediaCount: 1, fps: o?.fps ?? 24 })), openImport: vi.fn(), replaceFromDisk: vi.fn(async () => {}) };
const state = () => store.getState().state;

/** Run with React on its real scheduler (the AD's loop is not inside act), then let the export settle. */
async function outsideAct<T>(fn: () => Promise<T>): Promise<T> {
    const g = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    g.IS_REACT_ACT_ENVIRONMENT = false;
    try { const out = await fn(); await new Promise((res) => setTimeout(res, 50)); return out; } finally { g.IS_REACT_ACT_ENVIRONMENT = true; }
}
function Host() {
    const show = useEditorStore(selectShowExportModal);
    return show ? <ExportModal projectName="Film" /> : null;
}
function setup(render = false) {
    store = createEditorStore(createInitialEditorState(model(), { ...DEFAULT_LAYOUT }));
    const actions = actionsFor(store);
    registerMediaExportDoor(makeMediaExportDoor(state, actions, hooks));
    registerTimelineEditDoor(makeTimelineEditDoor(state, actions));
    if (render) {
        host = document.createElement('div'); document.body.appendChild(host);
        root = createRoot(host);
        act(() => { root!.render(<EditorStoreProvider store={store}><Host /></EditorStoreProvider>); });
    }
    return actions;
}
beforeEach(() => { vi.clearAllMocks(); setExportStatus(null); });
afterEach(() => {
    if (root) { act(() => root!.unmount()); root = null; host.remove(); }
    registerMediaExportDoor(null); registerTimelineEditDoor(null); registerPictureToolDoor(null);
});

describe('registry + lists', () => {
    it('the 10 tools are appended at the END of AD_TOOLS, in order, area muybridge', () => {
        expect(AD_TOOLS.slice(-108, -98).map((t) => t.key)).toEqual(AD_MEDIA_EXPORT_TOOLS.map((t) => t.key)); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes deleteBinItem +1 (openSettings removed by owner); Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1 ; Project LoRAs +3; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(AD_MEDIA_EXPORT_TOOLS.map((t) => t.key)).toEqual(['exportTimeline', 'readExport', 'cropPicture', 'recreatePicture', 'addPictureToolCard',
            'runPictureToolCard', 'readMediaAssets', 'importMediaFromDisk', 'replaceClipFromDisk', 'placeMediaOnTimeline']);
        for (const t of AD_MEDIA_EXPORT_TOOLS) expect(t.area).toBe('muybridge');
    });
    it('paid steps are costly (ask card with the price); only Overwrite asks as a destroy', () => {
        expect(AD_MEDIA_EXPORT_TOOLS.filter((t) => t.classification === 'costly').map((t) => t.key)).toEqual(['recreatePicture', 'runPictureToolCard']);
        expect(AD_MEDIA_EXPORT_TOOLS.filter((t) => t.destroys).map((t) => t.key)).toEqual(['placeMediaOnTimeline']);
    });
    it('each tool sits in its check list', () => {
        for (const k of ['exportTimeline', 'addPictureToolCard', 'placeMediaOnTimeline']) expect(CONFIRMS[k], k).toBeTruthy(); // truth checks: real read-backs
        expect(SELF_CHECKED.runPictureToolCard).toBeTruthy(); // allow-list: the card's own Run saves via putMediaToBin
        for (const k of ['cropPicture', 'recreatePicture']) expect(MEDIA_CHECKED.has(k), k).toBe(true);
        for (const k of ['readExport', 'readMediaAssets', 'importMediaFromDisk', 'replaceClipFromDisk']) expect(LOOK_ONLY_TOOLS.has(k), k).toBe(true);
    });
});

describe('door not registered → plain refusal', () => {
    it('every door tool says Muybridge / the canvas is not open, never a fake success', async () => {
        for (const [tool, args] of [
            [exportTimeline, { kind: 'video' }], [readMediaAssets, {}], [importMediaFromDisk, {}],
            [replaceClipFromDisk, { clipId: 'c1' }], [placeMediaOnTimeline, { assetId: 'a-vid', time: 0 }],
        ] as const) {
            const r = await tool.run(args as Record<string, unknown>);
            expect(r.ok, tool.key).toBe(false);
            expect(r.message).toMatch(/Muybridge is not open/);
        }
        for (const [tool, args] of [[addPictureToolCard, { cardId: 'card-1', tool: 'step-inside' }], [runPictureToolCard, { cardId: 'mod-1' }]] as const) {
            const r = await tool.run(args as Record<string, unknown>);
            expect(r.ok, tool.key).toBe(false);
            expect(r.message).toMatch(/canvas is not open/);
        }
    });
});

describe('export — the Export window\'s OWN pickers and button', () => {
    it('the window registers its runner while open (with its own lists) and drops it when closed', () => {
        const actions = setup(true);
        expect(getExportRunner()).toBeNull();
        act(() => actions.openExportModal());
        const c = getExportRunner()!.choices();
        expect(c.codecs.map((x) => x.id)).toEqual(['h264', 'prores', 'vp9']);
        expect(c.resolutions.map((r) => `${r.width}x${r.height}`)).toEqual(['3840x2160', '1920x1080', '1280x720']);
        expect(c.frameRates).toEqual([24, 25, 30, 60]);
        expect(c.proresProfiles.map((p) => p.name)).toContain('4444 XQ');
        expect(c.clipCount).toBe(1);
        act(() => actions.closeExportModal());
        expect(getExportRunner()).toBeNull();
    });
    it('values are checked against the window\'s lists — a wrong one refuses with the real choices', () => {
        const c = { codecs: [{ id: 'h264', label: 'H.264 / MP4', ext: 'mp4' }, { id: 'vp9', label: 'VP9 / WebM', ext: 'webm' }, { id: 'prores', label: 'ProRes / MOV', ext: 'mov' }],
            resolutions: [{ label: '1080p (1920 x 1080)', width: 1920, height: 1080 }], frameRates: [24, 30],
            quality: { h264: { min: 15, max: 28, default: 18 }, vp9: { min: 2, max: 20, default: 8 }, prores: null },
            proresProfiles: [{ profile: 3, name: 'HQ' }], proresRanges: [{ id: 'whole', label: 'Whole cut' }, { id: 'section', label: 'Selected section' }],
            hasSubtitles: false, hasSection: false, clipCount: 1 };
        expect(exportPickFrom({ kind: 'video', codec: 'mkv' }, c)).toMatch(/no "mkv" format.*h264/);
        expect(exportPickFrom({ kind: 'video', fps: 60 }, c)).toMatch(/24, 30 frames/);
        expect(exportPickFrom({ kind: 'video', quality: 40 }, c)).toMatch(/15–28/);
        expect(exportPickFrom({ kind: 'video', codec: 'prores', quality: 3 }, c)).toMatch(/ProRes profile/);
        expect(exportPickFrom({ kind: 'video', codec: 'prores', range: 'section' }, c)).toMatch(/no In\/Out section/);
        expect(exportPickFrom({ kind: 'video', burnSubtitles: true }, c)).toMatch(/no subtitles/);
        expect(exportPickFrom({ kind: 'video', codec: 'vp9', resolution: '1080p', fps: 30, quality: 10 }, c))
            .toEqual({ kind: 'video', codec: 'vp9', width: 1920, height: 1080, fps: 30, quality: 10 });
        expect(exportPickFrom({ kind: 'video', codec: 'prores', proresProfile: 'hq' }, c)).toEqual({ kind: 'video', codec: 'prores', proresProfile: 3 });
    });
    it('exportTimeline opens the window, presses ITS Export with the picks, the same render + save run, readExport reports the saved file', async () => {
        setup(true);
        const r = await outsideAct(() => exportTimeline.run({ kind: 'video', codec: 'vp9', resolution: '1280x720', fps: 30 }));
        expect(r.ok).toBe(true);
        expect(web.render).toHaveBeenCalledTimes(1);
        expect(web.render.mock.calls[0][0]).toMatchObject({ codec: 'vp9', width: 1280, height: 720, fps: 30, quality: 8 });
        expect(web.save).toHaveBeenCalledWith(expect.any(Blob), 'Film_Cut One.webm', expect.anything());
        const s = await readExport.run({});
        expect(s.message).toMatch(/finished and handed to the browser as Film_Cut One\.webm \(ask the director to check it arrived\)/); // never 'saved' (skill-page review 2026-11-09)
        expect(JSON.stringify(s.data)).not.toMatch(/blob:/);
    });
    it('the director\'s own Export button calls the SAME render (one action, two doors)', async () => {
        const actions = setup(true);
        act(() => actions.openExportModal());
        const btn = [...host.querySelectorAll('button')].find((b) => /Export/.test(b.textContent ?? '') && !/Package/.test(b.textContent ?? ''))!;
        await act(async () => { btn.click(); await new Promise((res) => setTimeout(res, 30)); });
        expect(web.render).toHaveBeenCalledTimes(1);
        expect(web.save).toHaveBeenCalledWith(expect.any(Blob), 'Film_Cut One.mp4', expect.anything());
    });
    it('a failed render is a loud failure, never a green success', async () => {
        setup(true);
        web.render.mockRejectedValueOnce(new Error('the browser ran out of memory'));
        const r = await outsideAct(() => exportTimeline.run({ kind: 'video' }));
        const s = await readExport.run({});
        if (!r.ok) expect(r.message).toMatch(/failed: the browser ran out of memory/);
        expect(s.message).toMatch(/failed: the browser ran out of memory\. Nothing was saved/);
    });
    it('fcp7-xml / package run THE package (the button\'s function) and say the file + where; an empty timeline refuses', async () => {
        setup();
        const r = await exportTimeline.run({ kind: 'fcp7-xml' });
        expect(r.ok).toBe(true);
        expect(hooks.exportEditPackage).toHaveBeenCalledTimes(1);
        expect(r.message).toMatch(/StoryTown_Cut_One\.zip.*Downloads folder/);
        expect((await exportTimeline.run({ kind: 'package', fps: 25 })).message).toMatch(/at 25 fps/);
        hooks.exportEditPackage.mockRejectedValueOnce(new Error('Couldn\'t read the media for clip "x"'));
        const bad = await exportTimeline.run({ kind: 'package' });
        expect(bad.ok).toBe(false);
        expect(bad.message).toMatch(/NOT made: Couldn't read the media/);
        store.getState().setStateWithHistory((p: EditorState) => editorActions.setTimelineClips(p, []));
        expect((await exportTimeline.run({ kind: 'fcp7-xml' })).message).toMatch(/has no clips/);
    });
});

describe('media — the editor\'s own Import / Replace / Insert / Overwrite', () => {
    it('readMediaAssets lists the Assets panel by id', async () => {
        setup();
        const r = await readMediaAssets.run({});
        expect(r.message).toMatch(/\[id a-vid\] a-vid\.mp4 — video, 4 s/);
    });
    it('import / replace put the director\'s own button up; its click runs the SAME function', async () => {
        setup();
        const r = await importMediaFromDisk.run({});
        expect(r.ok).toBe(true);
        expect(hooks.openImport).not.toHaveBeenCalled(); // never from the AD's loop — the browser needs the director's click
        const opts = (toast as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as { action: { onClick: () => void } };
        opts.action.onClick();
        expect(hooks.openImport).toHaveBeenCalledTimes(1);
        expect((await replaceClipFromDisk.run({ clipId: 'nope' })).message).toMatch(/not on the open timeline/);
        await replaceClipFromDisk.run({ clipId: 'c1' });
        ((toast as unknown as ReturnType<typeof vi.fn>).mock.calls[1][1] as { action: { onClick: () => void } }).action.onClick();
        expect(hooks.replaceFromDisk).toHaveBeenCalledWith('c1');
    });
    it('Insert Edit at a time pushes later clips; one Ctrl+Z step', async () => {
        setup();
        const depth = state().history.undoStack.length;
        const r = await placeMediaOnTimeline.run({ assetId: 'a-snd', time: 1, mode: 'insert' });
        expect(r.ok).toBe(true);
        const clips = state().editorModel.timelines[0].clips;
        const added = clips.find((c) => c.assetId === 'a-snd')!;
        expect(added).toMatchObject({ startTime: 1, duration: 3, trackIndex: 1 });
        expect(state().history.undoStack.length).toBe(depth + 1);
    });
    it('Overwrite asks first when it would cover a clip (plan = the editor\'s own buildSourceRequestClips)', () => {
        setup();
        expect(planPlaceAsset(state(), 'a-vid', 2)?.map((l) => l.trackId)).toEqual(['track-v1', 'track-a1']);
        expect(placeMediaOnTimeline.destroys!({ assetId: 'a-vid', time: 2, mode: 'overwrite' })).toMatch(/Overwrite the video clip on V1 \(0 s–4 s\)/);
        expect(placeMediaOnTimeline.destroys!({ assetId: 'a-vid', time: 10, mode: 'overwrite' })).toBeNull();
        expect(placeMediaOnTimeline.destroys!({ assetId: 'a-vid', time: 2, mode: 'insert' })).toBeNull();
    });
    it('unknown asset / bad mode / bad time refuse plainly, nothing changes', async () => {
        setup();
        const before = JSON.stringify(state().editorModel);
        expect((await placeMediaOnTimeline.run({ assetId: 'zzz', time: 0 })).message).toMatch(/not in the Assets panel/);
        expect((await placeMediaOnTimeline.run({ assetId: 'a-vid', time: 0, mode: 'replace' })).message).toMatch(/insert.*overwrite/);
        expect((await placeMediaOnTimeline.run({ assetId: 'a-vid', time: -1 })).message).toMatch(/seconds/);
        expect(JSON.stringify(state().editorModel)).toBe(before);
    });
});

describe('picture tools', () => {
    it('crop uses the editor\'s own Crop shapes (CROP_ASPECTS) and centred box', () => {
        expect(cropRectFrom({ aspect: '1:1' }, 200, 100)).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
        expect(cropRectFrom({ aspect: 'free' }, 200, 100)).toMatch(/needs a box/);
        expect(cropRectFrom({ aspect: '5:7' }, 200, 100)).toMatch(new RegExp(CROP_ASPECTS.map((a) => a.id).join(', ')));
        expect(cropRectFrom({ box: { x: 0.5, y: 0, w: 0.6, h: 1 } }, 200, 100)).toMatch(/past the edge/);
    });
    it('folded / parked tools refuse plainly (Variation → Recreate, 3D Blocking parked); crop / recreate point at their editor tools', async () => {
        for (const tool of ['variation', 'blocking', '3d-blocking', 'crop', 'recreate']) {
            const r = await addPictureToolCard.run({ cardId: 'card-1', tool });
            expect(r.ok, tool).toBe(false);
            expect(r.message).toMatch(/Nothing was added/);
        }
        // Owner 2026-11-08: Variation folded into Recreate; 3D Blocking parked; camera angles = Coverage.
        expect(NOT_A_CARD_DOOR.variation).toMatch(/part of Recreate/);
        expect(NOT_A_CARD_DOOR.blocking).toMatch(/parked/);
        expect(NOT_A_CARD_DOOR.blocking).toMatch(/Coverage/);
    });
    function fakeCanvas(): PictureToolDoor & { cards: Record<string, { id: string; type: string; data: Record<string, unknown> }> } {
        const cards: Record<string, { id: string; type: string; data: Record<string, unknown> }> = {};
        return {
            cards,
            addToolCard: vi.fn((cardId: string, toolKey: string) => { const id = `reframe-${toolKey}`; cards[id] = { id, type: 'reframeNode', data: { toolKey } }; return { ok: true as const, cardId: id, reused: false }; }),
            run: vi.fn(async () => ({ ok: true })),
            setParams: vi.fn((id: string, p: Record<string, unknown>) => { cards[id].data.toolParams = p; }),
            read: (id: string) => cards[id] ?? null,
        };
    }
    it('Step Inside / Replace Character call the card menu\'s own adder; Replace Character runs through the card\'s own Run with its own params', async () => {
        const door = fakeCanvas(); registerPictureToolDoor(door);
        const a = await addPictureToolCard.run({ cardId: 'card-1', tool: 'Step Inside' });
        expect(a.ok).toBe(true);
        expect(door.addToolCard).toHaveBeenCalledWith('card-1', 'step-inside');
        await addPictureToolCard.run({ cardId: 'card-2', tool: 'replace character' });
        expect((await runPictureToolCard.run({ cardId: 'reframe-step-inside' })).message).toMatch(/not a Replace Character card/);
        expect((await runPictureToolCard.run({ cardId: 'reframe-replace-char' })).message).toMatch(/Say who replaces/);
        expect((await runPictureToolCard.run({ cardId: 'reframe-replace-char', prompt: 'x', resolution: '4K' })).message).toMatch(/480p, 720p, 1080p/);
        const r = await runPictureToolCard.run({ cardId: 'reframe-replace-char', prompt: 'an old sailor' });
        expect(r.ok).toBe(true);
        const ids = (TOOL_BY_KEY['replace-char'].params ?? []).map((p) => p.id).sort();
        expect(Object.keys((door.run as ReturnType<typeof vi.fn>).mock.calls[0][1]).sort()).toEqual(ids);
        expect(door.run).toHaveBeenCalledWith('reframe-replace-char', expect.objectContaining({ prompt: 'an old sailor', resolution: '720p' }));
    });
    it('a failed card run is a loud failure; the canvas adder\'s refusal is passed on', async () => {
        const door = fakeCanvas(); registerPictureToolDoor(door);
        await addPictureToolCard.run({ cardId: 'card-2', tool: 'replace-char' });
        (door.run as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, needsKey: { provider: 'fal.ai', url: '' } });
        expect((await runPictureToolCard.run({ cardId: 'reframe-replace-char', prompt: 'x' })).message).toMatch(/needs your fal\.ai key/);
        (door.addToolCard as ReturnType<typeof vi.fn>).mockReturnValueOnce({ ok: false, error: 'Replace Character works on a clip card; card card-1 holds a picture.' });
        expect((await addPictureToolCard.run({ cardId: 'card-1', tool: 'replace-char' })).message).toMatch(/holds a picture\. Nothing was added/);
    });
    it('mediaCardType = the card tool menu\'s own rule', () => {
        expect(mediaCardType({ type: 'importNode', data: { mediaType: 'video' } })).toBe('clip');
        expect(mediaCardType({ type: 'importNode', data: {} })).toBe('still');
        expect(mediaCardType({ type: 'cardNode', data: { motionState: { videoUrl: 'x' } } })).toBe('clip');
        expect(mediaCardType({ type: 'cardNode', data: {} })).toBe('still');
        expect(mediaCardType({ type: 'segmentNode', data: {} })).toBeNull();
    });
});
