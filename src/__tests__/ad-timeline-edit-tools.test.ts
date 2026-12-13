/**
 * AD-DOOR-2 — the AD's timeline editing doors (ad-timeline-edit-tools + components/vpb/ltx/timeline-edit-door).
 *
 * ONE action, TWO doors: these tests run every AD tool against the REAL editor store and the REAL editor actions,
 * wired exactly like useEditorActions (every action → setStateWithHistory; undo/redo → setStateWithoutHistory), so
 * an AD edit is one Ctrl+Z step like the director's. Also: door not registered → plain refusal; unknown ids refuse;
 * values validated against the real lists (the clip menu's Speed choices); locked tracks refused; paste/duplicate
 * never cover the director's clips; the destructive ones ask first (destroys).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createEditorStore, type EditorActions } from '../vendor/ltx-editor/frontend/views/editor/editor-store';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import * as editorActions from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import { clipAtSpeed, CLIP_SPEEDS } from '../vendor/ltx-editor/frontend/views/editor/premiere-edits';
import type { TimelineClip } from '../vendor/ltx-editor/frontend/types/project-model';
import { makeTimelineEditDoor, readTimelineEdit } from '@/components/vpb/ltx/timeline-edit-door';
import { registerTimelineEditDoor, getTimelineEditDoor } from '@/components/vpb/ltx/muybridge-handle';
import {
    AD_TIMELINE_EDIT_TOOLS, splitClip, trimClip, rippleDelete, setClipSpeed, undoEdit, redoEdit, addTrack, renameTrack,
    deleteTrack, setTrackMute, setTrackLock, setInOut, clearInOut, copyClips, cutClips, pasteClips, duplicateClips, clipsUnder,
} from '@/lib/assistant-director/ad-timeline-edit-tools';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';

function clip(id: string, trackIndex: number, startTime: number, duration: number, extra: Partial<TimelineClip> = {}): TimelineClip {
    return { id, assetId: null, type: 'video', startTime, duration, trimStart: 0, trimEnd: 0, speed: 1, trackIndex, ...extra } as unknown as TimelineClip;
}
function model(clips: TimelineClip[], lockedV2 = false) {
    return {
        assets: [], bins: {},
        timelines: [{
            id: 'tl-1', name: 'Timeline', createdAt: 0,
            tracks: [
                { id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' as const },
                { id: 'track-v2', name: 'V2', muted: false, locked: lockedV2, sourcePatched: true, kind: 'video' as const },
            ],
            clips, subtitles: [],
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
function setup(clips: TimelineClip[], lockedV2 = false) {
    store = createEditorStore(createInitialEditorState(model(clips, lockedV2), { ...DEFAULT_LAYOUT }));
    const getState = () => store.getState().state;
    registerTimelineEditDoor(makeTimelineEditDoor(getState, actionsFor(store)));
    return getState;
}
const view = () => readTimelineEdit(store.getState().state);
const clipById = (id: string) => view().clips.find((c) => c.id === id);
const undoDepth = () => store.getState().state.history.undoStack.length;

afterEach(() => registerTimelineEditDoor(null));

describe('registry + lists', () => {
    it('all 17 tools are appended at the END of AD_TOOLS, in order', () => {
        const keys = AD_TOOLS.map((t) => t.key);
        expect(keys.slice(-AD_TIMELINE_EDIT_TOOLS.length - 108, -108)).toEqual( // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); rehearsal-5 +1 2026-11-28 (setClipOn); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); write-page +4 2026-11-26 (setWriteFormat, setBeatAct, moveTreatmentSection, deleteTreatmentSection); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes deleteBinItem +1 (openSettings removed by owner); AD-DOOR-3 appended its 10 tools after these ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Training captionTrainingClips +1; Long trainings +continueTraining 2026-11-19; set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
            AD_TIMELINE_EDIT_TOOLS.map((t) => t.key));
        expect(AD_TIMELINE_EDIT_TOOLS).toHaveLength(17);
    });
    it('every tool has a CONFIRMS read-back and in the muybridge department', () => {
        for (const t of AD_TIMELINE_EDIT_TOOLS) { expect(CONFIRMS[t.key], t.key).toBeTruthy(); expect(t.area).toBe('muybridge'); }
    });
    it('the destructive ones ask first (destroys), the rest do not', () => {
        const asking = AD_TIMELINE_EDIT_TOOLS.filter((t) => t.destroys).map((t) => t.key).sort();
        expect(asking).toEqual(['cutClips', 'deleteTrack', 'rippleDelete']);
    });
});

describe('door not registered → plain refusal, nothing pretended', () => {
    beforeEach(() => registerTimelineEditDoor(null));
    it('every tool says Muybridge is not open', async () => {
        expect(getTimelineEditDoor()).toBeNull();
        for (const t of AD_TIMELINE_EDIT_TOOLS) {
            const r = await t.run({ clipIds: 'c1', clipId: 'c1', trackId: 'track-v1', time: 1, seconds: 1, edge: 'end', speed: 2, kind: 'video', name: 'X', muted: true, locked: true, inPoint: 1 });
            expect(r.ok, t.key).toBe(false);
            // undoEdit is the app-wide Ctrl+Z (one undo order): with no timeline open it undoes nothing and says so.
            expect(r.message, t.key).toMatch(t.key === 'undoEdit' ? /no change to undo|is not open here/ : /Muybridge is not open/);
        }
    });
});

describe('clip edits', () => {
    it('splitClip: one Ctrl+Z step through the editor\'s splitClipsAtTime; refuses an unknown id and a time outside the clip', async () => {
        setup([clip('c1', 0, 0, 4)]);
        expect((await splitClip.run({ clipIds: 'nope', time: 2 })).message).toMatch(/Not on the open timeline: nope/);
        expect((await splitClip.run({ clipIds: 'c1', time: 9 })).message).toMatch(/does not run through/);
        const d = undoDepth();
        const r = await splitClip.run({ clipIds: 'c1', time: 1.5 });
        expect(r.ok).toBe(true);
        expect(view().clips).toHaveLength(2);
        expect(undoDepth()).toBe(d + 1);
        expect((await undoEdit.run({})).ok).toBe(true);
        expect(view().clips).toHaveLength(1);
    });

    it('splitClip / trimClip / setClipSpeed refuse a clip on a locked track', async () => {
        setup([clip('c2', 1, 0, 4)], true);
        for (const [t, a] of [[splitClip, { clipIds: 'c2', time: 2 }], [trimClip, { clipId: 'c2', edge: 'end', seconds: -1 }], [setClipSpeed, { clipId: 'c2', speed: 2 }]] as const) {
            const r = await t.run(a);
            expect(r.ok, t.key).toBe(false);
            expect(r.message).toMatch(/locked track/);
        }
        expect(clipById('c2')).toMatchObject({ start: 0, end: 4, speed: 1 });
    });

    it('trimClip: the edge-drag math — shortens, never under half a second, reports what really happened', async () => {
        setup([clip('c1', 0, 2, 4)]);
        const r = await trimClip.run({ clipId: 'c1', edge: 'start', seconds: 1 });
        expect(r.ok).toBe(true);
        expect(clipById('c1')).toMatchObject({ start: 3, end: 6 });
        const r2 = await trimClip.run({ clipId: 'c1', edge: 'end', seconds: -10 });
        expect(r2.ok).toBe(true);
        expect(clipById('c1')!.duration).toBeCloseTo(0.5);
        expect(r2.message).toMatch(/only had room/);
        expect((await trimClip.run({ clipId: 'c1', edge: 'middle', seconds: 1 })).ok).toBe(false);
        expect((await trimClip.run({ clipId: 'c1', edge: 'end', seconds: 0 })).ok).toBe(false);
    });

    it('rippleDelete: the Ripple Delete key\'s function — the clip goes AND the next one slides left, one step', async () => {
        setup([clip('a', 0, 0, 2), clip('b', 0, 2, 3)]);
        expect(rippleDelete.destroys!({ clipIds: 'a' })).toMatch(/Ripple delete the video clip on V1/);
        const d = undoDepth();
        const r = await rippleDelete.run({ clipIds: 'a' });
        expect(r.ok).toBe(true);
        expect(clipById('a')).toBeUndefined();
        expect(clipById('b')).toMatchObject({ start: 0, end: 3 });
        expect(undoDepth()).toBe(d + 1);
        expect((await rippleDelete.run({ clipIds: 'zzz' })).message).toMatch(/Not on the open timeline/);
    });

    it('setClipSpeed: only the clip menu\'s Speed choices; the SAME clipAtSpeed rule the menu uses', async () => {
        setup([clip('c1', 0, 0, 4)]);
        const r0 = await setClipSpeed.run({ clipId: 'c1', speed: 3 });
        expect(r0.ok).toBe(false);
        expect(r0.message).toContain(CLIP_SPEEDS.join(', '));
        const before = store.getState().state.editorModel.timelines[0].clips[0];
        const want = clipAtSpeed(before, 2, Infinity);
        const r = await setClipSpeed.run({ clipId: 'c1', speed: 2 });
        expect(r.ok).toBe(true);
        expect(clipById('c1')).toMatchObject({ speed: 2, duration: want.duration });
    });
});

describe('history', () => {
    it('undoEdit with nothing to undo refuses plainly; redoEdit brings an undone edit back', async () => {
        setup([clip('c1', 0, 0, 4)]);
        expect((await undoEdit.run({})).ok).toBe(false);
        expect((await redoEdit.run({})).message).toMatch(/no undone/);
        await setClipSpeed.run({ clipId: 'c1', speed: 0.5 });
        await undoEdit.run({});
        expect(clipById('c1')!.speed).toBe(1);
        expect((await redoEdit.run({})).ok).toBe(true);
        expect(clipById('c1')!.speed).toBe(0.5);
    });
});

describe('tracks', () => {
    it('add → rename → mute → lock, all read back by id', async () => {
        setup([]);
        const a = await addTrack.run({ kind: 'audio' });
        expect(a.ok).toBe(true);
        const id = (a.data as { trackId: string }).trackId;
        expect((await renameTrack.run({ trackId: id, name: '  Music ' })).ok).toBe(true);
        expect(view().tracks.find((t) => t.id === id)!.name).toBe('Music');
        expect((await setTrackMute.run({ trackId: id, muted: true })).ok).toBe(true);
        expect(view().tracks.find((t) => t.id === id)!.muted).toBe(true);
        expect((await setTrackMute.run({ trackId: id, muted: true })).message).toMatch(/already muted/);
        expect((await setTrackLock.run({ trackId: id, locked: true })).ok).toBe(true);
        expect(view().tracks.find((t) => t.id === id)!.locked).toBe(true);
        expect((await addTrack.run({ kind: 'subtitle' })).ok).toBe(false);
        expect((await renameTrack.run({ trackId: 'ghost', name: 'X' })).message).toMatch(/not on the open timeline/);
    });

    it('deleteTrack asks first, refuses a locked track, deletes by id', async () => {
        setup([clip('c2', 1, 0, 2)], true);
        expect(deleteTrack.destroys!({ trackId: 'track-v2' })).toMatch(/Delete track V2 and its 1 clip\?/);
        expect((await deleteTrack.run({ trackId: 'track-v2' })).message).toMatch(/locked/);
        await setTrackLock.run({ trackId: 'track-v2', locked: false });
        const r = await deleteTrack.run({ trackId: 'track-v2' });
        expect(r.ok).toBe(true);
        expect(view().tracks.map((t) => t.id)).toEqual(['track-v1']);
        expect((await deleteTrack.run({ trackId: 'track-v1' })).message).toMatch(/only track/);
    });
});

describe('In / Out', () => {
    it('sets, validates order, and clears', async () => {
        setup([clip('c1', 0, 0, 10)]);
        expect((await setInOut.run({})).ok).toBe(false);
        expect((await setInOut.run({ inPoint: 5, outPoint: 2 })).message).toMatch(/must come before/);
        expect((await setInOut.run({ inPoint: 1, outPoint: 4 })).ok).toBe(true);
        expect(view()).toMatchObject({ inPoint: 1, outPoint: 4 });
        // moving BOTH past the old Out never gets nudged by the editor
        expect((await setInOut.run({ inPoint: 6, outPoint: 8 })).ok).toBe(true);
        expect(view()).toMatchObject({ inPoint: 6, outPoint: 8 });
        expect((await clearInOut.run({})).ok).toBe(true);
        expect(view()).toMatchObject({ inPoint: null, outPoint: null });
    });
});

describe('clipboard — add, never cover', () => {
    it('copy + paste at a free time; paste on top of the director\'s clip refuses', async () => {
        setup([clip('a', 0, 0, 2), clip('b', 0, 5, 2)]);
        expect((await pasteClips.run({ time: 10 })).message).toMatch(/Nothing is copied/);
        expect((await copyClips.run({ clipIds: 'a' })).ok).toBe(true);
        const busy = await pasteClips.run({ time: 4 });
        expect(busy.ok).toBe(false);
        expect(busy.message).toMatch(/never covers/);
        expect(view().clips).toHaveLength(2);
        const r = await pasteClips.run({ time: 10 });
        expect(r.ok).toBe(true);
        expect(view().clips.some((c) => c.start === 10 && c.end === 12)).toBe(true);
    });

    it('cut asks first, takes the clip out and puts it on the clipboard', async () => {
        setup([clip('a', 0, 0, 2)]);
        expect(cutClips.destroys!({ clipIds: 'a' })).toMatch(/Cut the video clip on V1/);
        const r = await cutClips.run({ clipIds: 'a' });
        expect(r.ok).toBe(true);
        expect(clipById('a')).toBeUndefined();
        expect(view().clipboard).toHaveLength(1);
    });

    it('duplicate lands right after the clip — refused when that space is the director\'s', async () => {
        setup([clip('a', 0, 0, 2), clip('b', 0, 2, 2), clip('c', 0, 10, 2)]);
        expect((await duplicateClips.run({ clipIds: 'a' })).message).toMatch(/would land on top of the video clip on V1 \(2 s–4 s\)/);
        const r = await duplicateClips.run({ clipIds: 'c' });
        expect(r.ok).toBe(true);
        expect(view().clips.some((x) => x.start === 12 && x.end === 14)).toBe(true);
    });

    it('clipsUnder (pure): same track + real overlap only', () => {
        const getState = setup([clip('a', 0, 0, 2), clip('v2', 1, 0, 2)]);
        const v = readTimelineEdit(getState());
        expect(clipsUnder(v, [{ trackId: 'track-v1', start: 2, end: 4 }])).toEqual([]);
        expect(clipsUnder(v, [{ trackId: 'track-v1', start: 1, end: 3 }]).map((c) => c.id)).toEqual(['a']);
    });
});

describe('the door calls the editor\'s own functions (no AD-only copy)', () => {
    it('makeTimelineEditDoor forwards to the named editor actions', () => {
        setup([clip('a', 0, 0, 4)]);
        const spy = actionsFor(store);
        const calls: string[] = [];
        for (const k of ['splitClipsAtTime', 'redo', 'renameTrack', 'deleteTrack', 'toggleTrackMute', 'toggleTrackLock', 'setTimelineInPoint', 'clearTimelineMarks', 'copySelection', 'pasteSelection', 'duplicateClips', 'updateClip', 'setTimelineClips'] as const) {
            const orig = spy[k] as (...a: unknown[]) => void;
            (spy as unknown as Record<string, unknown>)[k] = vi.fn((...a: unknown[]) => { calls.push(k); orig(...a); });
        }
        const door = makeTimelineEditDoor(() => store.getState().state, spy);
        door.split(['a'], 2); door.redo(); door.renameTrack('track-v1', 'Main'); door.toggleTrackMute('track-v1');
        door.toggleTrackLock('track-v1'); door.toggleTrackLock('track-v1'); door.setIn(1); door.clearInOut(); door.copy(['a']);
        door.paste(20); door.duplicate(['a']); door.setSpeed('a', 2); door.trim('a', 'end', -0.5); door.rippleDelete(['a']);
        door.deleteTrack('track-v2');
        expect(calls).toEqual(['splitClipsAtTime', 'redo', 'renameTrack', 'toggleTrackMute', 'toggleTrackLock', 'toggleTrackLock', 'setTimelineInPoint', 'clearTimelineMarks', 'copySelection', 'pasteSelection', 'duplicateClips', 'updateClip', 'setTimelineClips', 'setTimelineClips', 'deleteTrack']);
    });
});
