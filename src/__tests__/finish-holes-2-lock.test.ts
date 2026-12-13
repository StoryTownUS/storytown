// @vitest-environment jsdom
/* F-9 / F-11 lock (Axon paid run 2026-11-23, ~/StoryTown/handoffs/klotho-run1-holes.md "Paid live run: Topaz trio +
   Finish the Film"). No paid call anywhere: the bridge job + the keys are mocked.
   F-9  the AD opens another timeline by name through the SAME editor switch as the tab click; the state report names
        the open timeline and the others; Finish the film on a Finished timeline offers the plain choice.
   F-11a generateVideo for an EXISTING shot (prompt only on its card) = the card's own Make (no "missing prompt").
   F-11b LTX (direct) at 2.39:1 is snapped to a shape LTX makes BEFORE the pay card, from the manifest's own list. */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';

vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(['ltxDirectKey', 'falKey']), gpuReachable: false, today: '2026-11-24' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
vi.mock('@/lib/providerStore', async (orig) => ({ ...(await orig<object>()), getProviderConfig: () => ({ ltxDirectKey: 'ltx-test-key-000000000', falKey: 'fal-test-key-0000000000' }) }));
vi.mock('@/lib/studio-bridge/run-bridge-job', async (orig) => ({ ...(await orig<object>()), runBridgeJob: vi.fn(async () => { throw new Error('no paid call in tests'); }) }));

import { createEditorStore, type EditorActions } from '../vendor/ltx-editor/frontend/views/editor/editor-store';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import * as editorActions from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import { makeTimelineEditDoor, readTimelineEdit } from '@/components/vpb/ltx/timeline-edit-door';
import { registerTimelineEditDoor, registerSegmentMaker, registerSegmentAdder } from '@/components/vpb/ltx/muybridge-handle';
import { switchTimeline, findTimeline } from '@/lib/assistant-director/ad-timeline-edit-tools';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { buildStateReport } from '@/lib/assistant-director/ad-state-report';
import { runFinishFilm, registerFinishFilmDoor, onFinishedWords, type FinishFilmDeps, type FinishLists } from '@/components/vpb/ltx/finish-film';
import { finishPlanFor } from '@/lib/assistant-director/ad-finish-film-tool';
import { videoCell, doorAspects, type VideoCell } from '@/components/vpb/ltx/video-cell';
import { estimateADJobAsync } from '@/lib/assistant-director/ad-budget';
import { useSegments } from '@/stores/segment-store';
import type { Segment } from '@/lib/segments';

/* ── a REAL editor store with two timelines, its actions wired like useEditorActions ── */
function model() {
    const tl = (id: string, name: string) => ({ id, name, createdAt: 0, tracks: [{ id: `${id}-v1`, name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' as const }], clips: [], subtitles: [] });
    return { assets: [], bins: {}, timelines: [tl('tl-cut', 'Timeline'), tl('tl-fin', 'Timeline — Finished')], activeTimelineId: 'tl-fin' } as unknown as EditorState['editorModel'];
}
function actionsFor(store: ReturnType<typeof createEditorStore>): EditorActions {
    const out = {} as Record<string, (...a: unknown[]) => void>;
    for (const [key, fn] of Object.entries(editorActions as unknown as Record<string, (...a: unknown[]) => unknown>)) {
        out[key] = (...args) => store.getState().setStateWithHistory((prev: EditorState) => fn(prev, ...args) as EditorState);
    }
    return out as unknown as EditorActions;
}
let store: ReturnType<typeof createEditorStore>;
const active = () => store.getState().state.editorModel.activeTimelineId;

describe('F-9 — the AD opens a timeline by name, the same switch as its tab', () => {
    beforeEach(() => {
        store = createEditorStore(createInitialEditorState(model(), { ...DEFAULT_LAYOUT }));
        registerTimelineEditDoor(makeTimelineEditDoor(() => store.getState().state, actionsFor(store)));
    });
    afterEach(() => registerTimelineEditDoor(null));

    it('the door view says the open timeline and every timeline, by id', () => {
        const v = readTimelineEdit(store.getState().state);
        expect(v.timeline).toEqual({ id: 'tl-fin', name: 'Timeline — Finished' });
        expect(v.timelines.map((t) => t.id)).toEqual(['tl-cut', 'tl-fin']);
    });
    it('switchTimeline "Timeline" opens the cut (the editor\'s own switchActiveTimeline) and its read-back holds', async () => {
        const r = await switchTimeline.run({ timeline: 'timeline' });
        expect(r.ok).toBe(true);
        expect(r.message).not.toMatch(/tl-cut|tl-fin|\bid\b/); // G-5 (2026-11-24): names only, never a timeline id
        expect(active()).toBe('tl-cut');
        expect(store.getState().state.session.ui.openTimelineIds.has('tl-cut')).toBe(true); // its tab shows
        expect((await CONFIRMS.switchTimeline({ timeline: 'Timeline' }, r, { changes: [] })).ok).toBe(true);
        // a plain hyphen finds the em-dash name
        expect((await switchTimeline.run({ timeline: 'Timeline - Finished' })).ok).toBe(true);
        expect(active()).toBe('tl-fin');
    });
    it('an unknown name is refused with the real names; nothing changes', async () => {
        const r = await switchTimeline.run({ timeline: 'Director\'s cut' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/no timeline "Director's cut".*Nothing was changed.*"Timeline", "Timeline — Finished"/);
        expect(active()).toBe('tl-fin');
    });
    it('two timelines with the same name → asks for the id (never the first by position)', () => {
        const r = findTimeline({ timelines: [{ id: 'a', name: 'Cut' }, { id: 'b', name: 'Cut' }] }, 'cut');
        expect('ok' in r && r.ok === false && r.message).toMatch(/pass its id/);
        expect(findTimeline({ timelines: [{ id: 'a', name: 'Cut' }, { id: 'b', name: 'Cut' }] }, 'b')).toEqual({ id: 'b', name: 'Cut' });
    });
    it('is appended at the END of AD_TOOLS and is a timeline tool with a read-back', () => {
        expect(AD_TOOLS[AD_TOOLS.length - 42].key).toBe('switchTimeline'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(switchTimeline.area).toBe('muybridge');
        expect(CONFIRMS.switchTimeline).toBeTruthy();
    });
    it('the state report names the open timeline and the others', () => {
        const report = buildStateReport({
            timeline: { shots: [], timeline: { id: 'tl-fin', name: 'Timeline — Finished' }, otherTimelines: [{ id: 'tl-cut', name: 'Timeline' }], tracks: [], clips: [], segments: [], pictures: [], drafts: 0, playhead: 0, inPoint: null, outPoint: null, selectedClipIds: [], length: 0 },
            selectedShotIds: [], openShotId: null, projectName: 'Leo test', path: '/muybridge', scenes: 0, storyboardShots: 0, storyboardShotsWithPicture: 0, askedAboutShot: null,
        });
        expect(report).toMatch(/Open timeline: "Timeline — Finished"\. Other timelines \(not open\): "Timeline" — switchTimeline/);
    });
});

describe('F-9 — Finish the film on a Finished timeline offers the plain choice (the one runner)', () => {
    afterEach(() => registerFinishFilmDoor(null));
    it('the runner names the cut and both choices', async () => {
        const deps = {
            editor: { activeTimeline: () => ({ id: 'tl-fin', name: 'Timeline — Finished', clips: [] }), timelineById: (id: string) => (id === 'tl-cut' ? { id, name: 'Timeline', clips: [] } : null), duplicate: () => null, switchTo: () => {} },
            records: { get: () => null, put: () => {}, sourceOf: (id: string) => (id === 'tl-fin' ? 'tl-cut' : null) },
        } as unknown as FinishFilmDeps;
        const s = await runFinishFilm({ plan: { sourceTimelineId: 'tl-fin', sourceTimelineName: 'Timeline — Finished', shots: [], totalUsd: 0, unpriced: 0, runs: 0 } }, deps);
        expect(s.refused).toBe(onFinishedWords('Timeline — Finished', 'Timeline'));
        expect(s.refused).toMatch(/update "Timeline — Finished" from "Timeline".*or just switch to "Timeline"/);
    });
    it('the AD\'s finishFilm tells it how: switchTimeline then timeline "update", or switch only', async () => {
        const lists = { timeline: { id: 'tl-fin', name: 'Timeline — Finished' }, shots: [], engines: { decompress: [], refine: [], upscale: [], grade: [] }, existing: null, cutOff: false, isFinished: true, finishedFrom: { id: 'tl-cut', name: 'Timeline' }, canvasOpen: true } as FinishLists;
        registerFinishFilmDoor({ read: async () => lists, plan: () => { throw new Error('not planned on a Finished timeline'); }, run: async () => { throw new Error('no run'); }, open: () => {} });
        const r = await finishPlanFor({});
        expect('error' in r && r.error).toMatch(/switchTimeline "Timeline", then finishFilm with timeline "update".*switchTimeline "Timeline" only/);
    });
});

describe('F-11a — "Make a video" of an existing shot whose words are only on its card = the card\'s Make it', () => {
    let made: string[] = [];
    beforeEach(() => {
        made = [];
        useSegments.setState({ segments: [{ id: 'seg-card', trackId: 'V1', start: 0, duration: 5, job: 'text-to-video', prompt: 'Maya pours coffee, slow push in', source: {}, status: 'idle' } as unknown as Segment] } as never);
        registerSegmentAdder(() => ({ ok: false, error: 'no new shot in this test' }) as never);
        registerSegmentMaker(async (id: string) => { made.push(id); return { ok: false, segmentId: id, error: 'stopped by the test' } as never; });
    });
    afterEach(() => { registerSegmentMaker(null); registerSegmentAdder(null); });

    it('no prompt + segmentId passes the param check (prompt is not required for an existing shot)', () => {
        const p = getADTool('generateVideo')!.params.find((x) => x.id === 'prompt')!;
        expect(p.required).toBeFalsy();
        expect(getADTool('generateVideo')!.params.some((x) => x.id === 'segmentId')).toBe(true);
    });
    it('runs the SAME maker the card\'s Make it calls, for that shot (the runner reads the card\'s words)', async () => {
        const r = await getADTool('generateVideo')!.run({ segmentId: 'seg-card' });
        expect(made).toEqual(['seg-card']);
        expect(r.message).not.toMatch(/missing|description of the video/i);
    });
    it('the pay card prices that shot (its own job/length), never a new 5 s text shot', async () => {
        useSegments.getState().update('seg-card', { duration: 8 } as never);
        const est = await estimateADJobAsync(getADTool('generateVideo')!, { segmentId: 'seg-card' });
        const viaSegment = await estimateADJobAsync(getADTool('makeSegment')!, { segmentId: 'seg-card' });
        expect(est.cellId).toBe(viaSegment.cellId);
        expect(est.quote?.seconds).toBe(viaSegment.quote?.seconds);
    });
    it('no prompt and no shot → a plain ask for words (or the shot), nothing made', async () => {
        const r = await getADTool('generateVideo')!.run({});
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/segmentId/);
        expect(made).toEqual([]);
    });
});

describe('F-11b — LTX at 2.39:1 is checked against LTX\'s own shape list BEFORE the pay card', () => {
    const noQuote = { quote: async () => ({ usd: 1, sizeText: null }) } as never;
    it('the LTX manifest declares the shapes its request builder makes (one list)', () => {
        expect(doorAspects('ltx-direct', 'ltx-2-5-fast')).toEqual(['16:9', '9:16', '1:1', '3:2', '2:3']);
    });
    it('a 2.39:1 ask on LTX is sent at 16:9 and the card says so', async () => {
        const c = await videoCell({ job: 'text-to-video', want: 'ltx-direct|ltx-2-5-fast', seconds: 6, aspect: '2.39:1' }, noQuote) as VideoCell;
        expect('error' in c ? c : null).toBeNull();
        expect(c.run.manifestId).toBe('ltx-direct');
        expect(c.send.aspect).toBe('16:9');
        expect(c.notes.join(' ')).toMatch(/16:9 — the closest shape .* makes \(it doesn't make 2\.39:1\)/);
    });
});
