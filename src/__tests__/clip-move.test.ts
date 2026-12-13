/**
 * clip-move (2026-11-10, Maya Test live bug): a MOVED clip keeps its shot card.
 * The AD moved Shot 3 with cutClips + pasteClips; the paste gave the clip a NEW id, Shot 3's card said
 * "not made", and the load heal made a SECOND card. Fixed in three places, tested here against the REAL
 * editor store + actions (wired like useEditorActions) and the REAL segment functions:
 *   1. cut + paste = a move: the first paste of a cut keeps each clip's id (+ links); later pastes / copies get new ids.
 *   2. a copy / duplicate of a made shot is a second use of the same take → the heal makes NO card for it.
 *   3. the AD's moveClips = the timeline drag's own commit (commitClipMove), by clip id.
 *   + the heal re-points a card that lost its clip (by its own id, or the ONE clip of its take) instead of adding one.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createEditorStore, type EditorActions } from '../vendor/ltx-editor/frontend/views/editor/editor-store';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT, commitClipMove } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import { selectActiveTimeline } from '../vendor/ltx-editor/frontend/views/editor/editor-selectors';
import * as editorActions from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import type { TimelineClip } from '../vendor/ltx-editor/frontend/types/project-model';
import { makeTimelineEditDoor, readTimelineEdit } from '@/components/vpb/ltx/timeline-edit-door';
import { registerTimelineEditDoor } from '@/components/vpb/ltx/muybridge-handle';
import { moveClips } from '@/lib/assistant-director/ad-timeline-edit-tools';
import { SELF_CHECKED, CONFIRMS, NOT_CHECKED_YET } from '@/lib/assistant-director/ad-change-check';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { reconcileWithClips, relinkLostCards, cardsMissingForClips, type Segment } from '@/lib/segments';

const TAKE = 'seg-asset-3';
function clip(id: string, trackIndex: number, startTime: number, duration: number, extra: Partial<TimelineClip> = {}): TimelineClip {
    return { id, assetId: null, type: 'video', startTime, duration, trimStart: 0, trimEnd: 0, speed: 1, trackIndex, ...extra } as unknown as TimelineClip;
}
const shot3 = (extra: Partial<TimelineClip> = {}) => clip('c3', 0, 4, 2, { assetId: TAKE, ...extra });
function model(clips: TimelineClip[], lockedV2 = false) {
    return {
        assets: [{ id: TAKE, type: 'video', path: 'vault:x', takes: [{ path: 'vault:x', createdAt: 1 }], activeTakeIndex: 0 }],
        bins: {},
        timelines: [{
            id: 'tl-1', name: 'Timeline', createdAt: 0,
            tracks: [
                { id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' as const },
                { id: 'track-v2', name: 'V2', muted: false, locked: lockedV2, sourcePatched: true, kind: 'video' as const },
                { id: 'track-a1', name: 'A1', muted: false, locked: false, sourcePatched: true, kind: 'audio' as const },
            ],
            clips, subtitles: [],
        }],
        activeTimelineId: 'tl-1',
    } as unknown as EditorState['editorModel'];
}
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
    const actions = actionsFor(store);
    const door = makeTimelineEditDoor(getState, actions);
    registerTimelineEditDoor(door);
    return { getState, actions, door };
}
const tl = () => selectActiveTimeline(store.getState().state)!;
const card = (o: Partial<Segment> = {}): Segment => ({
    id: 's3', timelineId: 'tl-1', trackId: 'track-v1', start: 4, duration: 2, job: 'text-to-video',
    source: { kind: 'words' }, prompt: 'Shot 3', clipId: 'c3', status: 'done', createdAt: 1, updatedAt: 1, ...o,
});
/** What the app does with the cards: the save's reconcile, then the bridge's heal (re-point, then add missing). */
function save(segs: Segment[]): Segment[] { const t = tl(); return reconcileWithClips(segs, t.clips, t.tracks); }
function heal(segs: Segment[], byTake = true): { segs: Segment[]; added: Segment[] } {
    const t = tl();
    const relinks = relinkLostCards(t.clips, segs, t.id, { byTake });
    const next = segs.map((s) => { const r = relinks.find((x) => x.segmentId === s.id); return r ? { ...s, clipId: r.clipId, lostClipId: undefined, status: 'done' as const } : s; });
    const added = cardsMissingForClips(t.clips, next, { timelineId: t.id, tracks: t.tracks });
    return { segs: [...next, ...added], added };
}

afterEach(() => registerTimelineEditDoor(null));

describe('1 · cut + paste is a MOVE (the card stays "made")', () => {
    it('the first paste of a cut keeps the clip id; the card re-points and NO second card is made', () => {
        const { door } = setup([clip('c1', 0, 0, 2), clip('c2', 0, 2, 2), shot3()]);
        let segs = save([card()]);
        door.cut(['c3']);
        segs = save(segs); // autosave between the AD's two tool calls → the card is a placeholder that remembers c3
        expect(segs[0]).toMatchObject({ clipId: undefined, status: 'empty', lostClipId: 'c3', takeAssetId: TAKE });
        door.paste(10);
        expect(tl().clips.map((c) => c.id)).toContain('c3');
        expect(tl().clips.find((c) => c.id === 'c3')!.startTime).toBe(10);
        const h = heal(segs, false); // the live re-point (by id only)
        expect(h.added).toEqual([]);
        expect(h.segs).toHaveLength(1);
        expect(h.segs[0]).toMatchObject({ id: 's3', clipId: 'c3', status: 'done' });
        expect(save(h.segs)[0]).toMatchObject({ clipId: 'c3', start: 10, lostClipId: undefined });
    });

    it('a quick Ctrl+X Ctrl+V (no save between) never loses the card at all', () => {
        const { door } = setup([shot3()]);
        door.cut(['c3']); door.paste(8);
        const segs = save([card()]);
        expect(segs[0]).toMatchObject({ clipId: 'c3', start: 8, status: 'done' });
        expect(heal(segs).added).toEqual([]);
    });

    it('a SECOND paste of the same cut gets new ids (and no card: same take)', () => {
        const { door } = setup([shot3()]);
        door.cut(['c3']); door.paste(10); door.paste(20);
        const ids = tl().clips.map((c) => c.id);
        expect(ids.filter((id) => id === 'c3')).toHaveLength(1);
        expect(ids).toHaveLength(2);
        expect(heal(save([card()])).added).toEqual([]);
    });

    it('video + its linked sound pasted together keep their ids AND their link', () => {
        const { door } = setup([shot3({ linkedClipIds: ['c3a'] }), clip('c3a', 2, 4, 2, { type: 'audio', assetId: TAKE, linkedClipIds: ['c3'] } as Partial<TimelineClip>)]);
        door.cut(['c3', 'c3a']); door.paste(12);
        const byId = new Map(tl().clips.map((c) => [c.id, c]));
        expect(byId.get('c3')?.linkedClipIds).toEqual(['c3a']);
        expect(byId.get('c3a')?.linkedClipIds).toEqual(['c3']);
    });

    it('Ctrl+Z after cut + paste: one step takes the paste back, the next restores the EXACT before state', () => {
        const { door } = setup([clip('c1', 0, 0, 2), shot3({ linkedClipIds: ['c3a'] }), clip('c3a', 2, 4, 2, { type: 'audio', assetId: TAKE, linkedClipIds: ['c3'] } as Partial<TimelineClip>)]);
        const before = structuredClone(tl().clips);
        door.cut(['c3', 'c3a']); door.paste(10);
        expect(door.undo()).toBe('undone');
        expect(tl().clips.map((c) => c.id)).toEqual(['c1']);
        expect(door.undo()).toBe('undone');
        expect(tl().clips).toEqual(before);
    });
});

describe('2 · copy / duplicate of a made shot = a second use of the same take → no second card', () => {
    it('copy + paste, and duplicate, add NO card on heal; a plain imported clip is untouched by the rule', () => {
        const { door } = setup([shot3()]);
        door.copy(['c3']); door.paste(10); door.duplicate(['c3']);
        expect(tl().clips).toHaveLength(3);
        expect(tl().clips.filter((c) => c.id !== 'c3').every((c) => c.assetId === TAKE)).toBe(true);
        const h = heal(save([card()]));
        expect(h.added).toEqual([]);
        expect(h.segs).toHaveLength(1);
        // A copy keeps a new id: Copy is never a move.
        expect(tl().clips.filter((c) => c.id === 'c3')).toHaveLength(1);
    });
});

describe('3 · the AD moveClips = the timeline drag\'s own commit', () => {
    it('the drag and the door both commit through commitClipMove (one function, two doors)', () => {
        const drag = readFileSync(join(__dirname, '..', 'vendor/ltx-editor/frontend/views/editor/useTimelineDrag.ts'), 'utf8');
        expect(drag).toMatch(/setClips\(prev => commitClipMove\(prev, preview, movedIds\)\)/);
        const door = readFileSync(join(__dirname, '..', 'components/vpb/ltx/timeline-edit-door.ts'), 'utf8');
        expect(door).toMatch(/actions\.setTimelineClips\(commitClipMove\(clips, targets, group\)\)/);
    });

    it('door.move hands the drag commit the clip id (+ its linked piece), one setTimelineClips = one Ctrl+Z', () => {
        const { getState, actions } = setup([shot3({ linkedClipIds: ['c3a'] }), clip('c3a', 2, 4, 2, { type: 'audio', linkedClipIds: ['c3'] } as Partial<TimelineClip>)]);
        const clipsBefore = tl().clips;
        const spy = vi.fn(actions.setTimelineClips);
        const door = makeTimelineEditDoor(getState, { ...actions, setTimelineClips: spy });
        door.move('c3', 9);
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy.mock.calls[0][0]).toEqual(commitClipMove(clipsBefore, { c3: { startTime: 9, trackIndex: 0 }, c3a: { startTime: 9, trackIndex: 2 } }, new Set(['c3', 'c3a'])));
        expect(store.getState().state.history.undoStack).toHaveLength(1);
    });

    it('moveClips by id: real new start reported, linked sound moves along, the card follows the SAME clip id', async () => {
        setup([clip('c1', 0, 0, 2), clip('c2', 0, 2, 2), shot3({ linkedClipIds: ['c3a'] }), clip('c3a', 2, 4, 2, { type: 'audio', linkedClipIds: ['c3'] } as Partial<TimelineClip>)]);
        // The AD names the clip by id and a time; the reply is read back from the editor, never assumed.
        const r = await moveClips.run({ clipId: 'c3', time: 8 });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/now starts at 8 s on V1 \(its 1 linked piece moved with it\)/);
        expect(readTimelineEdit(store.getState().state).clips.find((c) => c.id === 'c3a')?.start).toBe(8);
        const segs = save([card()]);
        expect(segs[0]).toMatchObject({ clipId: 'c3', start: 8, status: 'done' });
        expect(heal(segs).added).toEqual([]);
        expect((await moveClips.run({ clipId: 'c3', time: 4, trackId: 'track-v2' })).ok).toBe(true);
        expect(readTimelineEdit(store.getState().state).clips.find((c) => c.id === 'c3')).toMatchObject({ start: 4, trackId: 'track-v2' });
    });

    it('refuses plainly: locked track, unknown id, landing on the director\'s clip, a track of the wrong kind', async () => {
        setup([shot3(), clip('c1', 0, 0, 2), clip('v2', 1, 10, 2)], true);
        const before = structuredClone(tl().clips);
        const locked = await moveClips.run({ clipId: 'c3', time: 20, trackId: 'track-v2' });
        expect(locked).toMatchObject({ ok: false });
        expect(locked.message).toMatch(/track V2 is locked\. Nothing was moved/);
        expect((await moveClips.run({ clipId: 'v2', time: 20 })).message).toMatch(/is on a locked track\. Nothing was changed/);
        expect((await moveClips.run({ clipId: 'nope', time: 1 })).message).toMatch(/Not on the open timeline: nope/);
        expect((await moveClips.run({ clipId: 'c3', time: 1 })).message).toMatch(/would land on top of the video clip on V1 \(0 s–2 s\)/);
        expect((await moveClips.run({ clipId: 'c3', time: 1, trackId: 'track-a1' })).message).toMatch(/only to a track of its own kind/);
        expect(tl().clips).toEqual(before);
    });

    it('is registered (2nd to last since clip-relink), area muybridge, in exactly one change-check list (CONFIRMS)', () => {
        expect(AD_TOOLS.at(-92)?.key).toBe('moveClips'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes deleteBinItem +1 (openSettings removed by owner); clip-relink appended relinkShotClip after it // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(moveClips.area).toBe('muybridge');
        expect([SELF_CHECKED, CONFIRMS, NOT_CHECKED_YET].filter((l) => 'moveClips' in (l as object))).toHaveLength(1);
        expect(CONFIRMS.moveClips).toBeTruthy();
    });
});

describe('heal re-points an orphaned card instead of adding one', () => {
    it('on load: a card whose clip id is gone + exactly one clip of its take with no card → re-pointed, 0 cards added', () => {
        setup([clip('c9', 0, 10, 2, { assetId: TAKE })]); // the clip came back with a NEW id (an old copy-paste)
        const h = heal([card({ clipId: 'gone', takeAssetId: TAKE })]);
        expect(h.added).toEqual([]);
        expect(h.segs).toEqual([expect.objectContaining({ id: 's3', clipId: 'c9', status: 'done' })]);
    });

    it('two clips of that take → ambiguous → no re-point (never a guess)', () => {
        setup([clip('c9', 0, 10, 2, { assetId: TAKE }), clip('c10', 0, 20, 2, { assetId: TAKE })]);
        const t = tl();
        expect(relinkLostCards(t.clips, [card({ clipId: undefined, status: 'empty', takeAssetId: TAKE })], t.id)).toEqual([]);
    });

    it('the live re-point is by id only — a lost card never jumps to a copy of its take', () => {
        setup([clip('copy', 0, 10, 2, { assetId: TAKE })]);
        const t = tl();
        const lost = card({ clipId: undefined, status: 'empty', lostClipId: 'c3', takeAssetId: TAKE });
        expect(relinkLostCards(t.clips, [lost], t.id, { byTake: false })).toEqual([]);
        expect(relinkLostCards(t.clips, [lost], t.id)).toEqual([{ segmentId: 's3', clipId: 'copy' }]);
    });
});
