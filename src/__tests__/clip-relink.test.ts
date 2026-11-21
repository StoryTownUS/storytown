/**
 * clip-relink (2026-11-10, Maya Test live repair): "Give this shot its clip back".
 * The old cut+paste bug left Shot 3's card empty ("not made", no lostClipId/takeAssetId) and the load heal adopted its
 * clip with a NEW duplicate card (empty prompt, no engine). `relinkShotClip` = ONE action, two doors (the empty
 * card's right-click "Give this shot a clip…" and the AD's relinkShotClip). Tested against the REAL segment store,
 * the REAL read door (buildTimelineSnapshot), the REAL timeline undo (undoTimelineEdit + the shot-undo stack).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const recorded: Array<[string | null, string, string]> = [];
vi.mock('@/lib/authorship/app/muybridge-steps', () => ({
    recordShotRelinked: async (pid: string | null, shotId: string, clipId: string) => { recorded.push([pid, shotId, clipId]); },
}));

import { useSegments } from '@/stores/segment-store';
import {
    registerMuybridgeReader, registerShotEditUndo, relinkShotClip, buildTimelineSnapshot, type EditorStateLike,
} from '@/components/vpb/ltx/muybridge-handle';
import { registerSegmentSelection, type SegmentSelectionHooks } from '@ltx-editor/views/editor/segment-selection-bridge';
import { pushShotUndo } from '@ltx-editor/views/editor/timeline-delete';
import { undoTimelineEdit } from '@ltx-editor/views/editor/timeline-undo';
import type { EditorState } from '@ltx-editor/views/editor/editor-state';
import { markUndoable } from '@/lib/undo/undo-order';
import { restoreSegmentSnapshots, type Segment } from '@/lib/segments';
import { cleanStepRow } from '@/lib/authorship/app/step-row';

const SHOT3 = 'seg-mw9pjave-t6isij';
const ORPHAN = 'seg-mw9x1fd9-y2sedp';
const CLIP = 'clip-1794267942950-zneaxannt';
const ASSET = 'seg-asset-1794267900000-abc';

const seg = (id: string, extra: Partial<Segment> = {}): Segment => ({
    id, timelineId: 'tl-1', trackId: 'track-v1', start: 0, duration: 2, job: 'text-to-video',
    source: { kind: 'video' }, prompt: '', status: 'empty', createdAt: 1, updatedAt: 1, ...extra,
} as Segment);

/** Maya Test as it is live: Shot 3 empty (i2v, MiniMax, its prompt); the orphan card holds its clip. */
const maya = (): Segment[] => [
    seg('seg-shot1-111', { start: 0, prompt: 'Shot 1 words', status: 'done', clipId: 'clip-1' }),
    seg(SHOT3, { job: 'image-to-video', prompt: 'Maya turns to the window', modelPick: 'fal|minimax-hailuo', status: 'empty', start: 8 }),
    seg(ORPHAN, { prompt: '', status: 'done', clipId: CLIP, start: 2, duration: 1, source: { kind: 'video', assetId: ASSET } }),
];

const tracks = [
    { id: 'track-v1', name: 'V1', kind: 'video', muted: false, locked: false },
    { id: 'track-v3', name: 'V3', kind: 'video', muted: false, locked: false },
    { id: 'track-a1', name: 'A1', kind: 'audio', muted: false, locked: false },
];
const editorState = (): EditorStateLike => ({
    editorModel: {
        timelines: [{
            id: 'tl-1', name: 'Timeline', tracks,
            clips: [
                { id: 'clip-1', assetId: 'seg-asset-1', type: 'video', trackIndex: 0, startTime: 0, duration: 2, trimStart: 0, trimEnd: 0, asset: null },
                { id: CLIP, assetId: ASSET, type: 'video', trackIndex: 1, startTime: 2, duration: 1, trimStart: 0, trimEnd: 0, asset: null },
                { id: 'clip-a9', assetId: 'music-1', type: 'audio', trackIndex: 2, startTime: 0, duration: 9, trimStart: 0, trimEnd: 0, asset: null },
            ],
        }],
    },
    session: { transport: { currentTime: 0, timelineInOutMap: {} } },
});

// The editor's own history depth (no editor step is pushed by a relink).
const fakeEditor = { history: { undoStack: [{}, {}] } } as unknown as EditorState;
const editorUndo = vi.fn();

beforeEach(() => {
    recorded.length = 0;
    editorUndo.mockReset();
    useSegments.setState({ projectId: 'proj-1', segments: maya(), openId: null, selectedIds: [] });
    registerMuybridgeReader(() => buildTimelineSnapshot(editorState(), useSegments.getState().segments, { activeTimelineId: 'tl-1' }));
    // The bridge's two registrations, as MuybridgeCanvasBridge wires them.
    registerShotEditUndo((snaps) => { pushShotUndo(snaps, fakeEditor.history.undoStack.length, false, true); markUndoable('timeline'); });
    registerSegmentSelection({
        restore: (snaps) => { const st = useSegments.getState(); st.setAll(restoreSegmentSnapshots(st.segments, snaps as unknown as Segment[])); return snaps.length; },
    } as unknown as SegmentSelectionHooks);
});

const byId = (id: string) => useSegments.getState().segments.find((s) => s.id === id);

describe('relinkShotClip — the Maya case', () => {
    it('Shot 3 takes its clip, the orphan card goes, the clip stays; ONE undo puts both back', async () => {
        const before = useSegments.getState().segments;
        const r = relinkShotClip(SHOT3, CLIP);
        expect(r).toEqual({ ok: true, shotId: SHOT3, clipId: CLIP, droppedId: ORPHAN });
        const s3 = byId(SHOT3)!;
        expect(s3).toMatchObject({ clipId: CLIP, status: 'done', takeAssetId: ASSET, trackId: 'track-v3', start: 2, duration: 1 });
        expect(s3.lostClipId).toBeUndefined();
        expect(s3.prompt).toBe('Maya turns to the window');         // its own work kept
        expect(s3.modelPick).toBe('fal|minimax-hailuo');
        expect(byId(ORPHAN)).toBeUndefined();
        // the clip is still on the timeline (relink never touches clips)
        expect(editorState().editorModel.timelines[0].clips.some((c) => c.id === CLIP)).toBe(true);
        // authorship: the decision is recorded, shot + clip by id
        await vi.waitFor(() => expect(recorded).toEqual([['proj-1', SHOT3, CLIP]]));

        expect(undoTimelineEdit(() => fakeEditor, { undo: editorUndo })).toBe('undone');
        expect(editorUndo).not.toHaveBeenCalled();                    // no editor step to pop
        const after = useSegments.getState().segments;
        expect(new Set(after.map((s) => s.id))).toEqual(new Set(before.map((s) => s.id)));
        expect(byId(SHOT3)).toEqual(before.find((s) => s.id === SHOT3));
        expect(byId(ORPHAN)).toEqual(before.find((s) => s.id === ORPHAN));
    });

    it('a free clip (no card holds it) — nothing dropped', () => {
        useSegments.setState({ segments: maya().filter((s) => s.id !== ORPHAN) });
        expect(relinkShotClip(SHOT3, CLIP)).toMatchObject({ ok: true, droppedId: null });
        expect(byId(SHOT3)?.clipId).toBe(CLIP);
    });
});

describe('relinkShotClip — loud refusals, nothing changed', () => {
    const unchanged = (fn: () => { ok: boolean; error?: string }, words: RegExp) => {
        const before = useSegments.getState().segments;
        const r = fn();
        expect(r.ok).toBe(false);
        expect(r.error).toMatch(words);
        expect(useSegments.getState().segments).toBe(before);
        expect(recorded).toEqual([]);
    };
    it('the card holding the clip has its own prompt → refused, never thrown away', () => {
        useSegments.setState({ segments: maya().map((s) => (s.id === ORPHAN ? { ...s, prompt: 'Wide of the street' } : s)) });
        unchanged(() => relinkShotClip(SHOT3, CLIP), /Shot [A-Z0-9]+ has its own prompt — move or delete it first/);
    });
    it('…or its own model pick, or its own versions', () => {
        useSegments.setState({ segments: maya().map((s) => (s.id === ORPHAN ? { ...s, modelPick: 'fal|kling' } : s)) });
        unchanged(() => relinkShotClip(SHOT3, CLIP), /its own model pick/);
        useSegments.setState({ segments: maya().map((s) => (s.id === ORPHAN ? { ...s, versions: [{ id: 'ver-1', takeIndex: 0, mediaKey: 'k', name: 'Original', madeBy: 'original', at: 1 }] } : s)) });
        unchanged(() => relinkShotClip(SHOT3, CLIP), /its own versions/);
    });
    it('an audio clip is refused', () => unchanged(() => relinkShotClip(SHOT3, 'clip-a9'), /sound, not a video/));
    it('unknown shot / unknown clip are refused', () => {
        unchanged(() => relinkShotClip('seg-nope-1', CLIP), /There is no shot "seg-nope-1"/);
        unchanged(() => relinkShotClip(SHOT3, 'clip-nope-1'), /There is no clip "clip-nope-1" on the open timeline/);
    });
    it('a shot that already has its own clip is refused', () => unchanged(() => relinkShotClip('seg-shot1-111', CLIP), /already has its own clip/));
    it('Muybridge closed → says so', () => {
        registerMuybridgeReader(null);
        unchanged(() => relinkShotClip(SHOT3, CLIP), /Open Muybridge first/);
    });
});

describe('authorship: the step can leave the device', () => {
    it('muybridge.shot_relinked with shot + clip ids passes the one gate', () => {
        expect(cleanStepRow({ step: 'muybridge.shot_relinked', by_actor: 'you', step_refs: [{ role: 'shot', id: SHOT3 }, { role: 'clip', id: CLIP }] }))
            .toMatchObject({ step: 'muybridge.shot_relinked', by_actor: 'you', step_refs: [{ role: 'shot', id: SHOT3 }, { role: 'clip', id: CLIP }] });
    });
});
