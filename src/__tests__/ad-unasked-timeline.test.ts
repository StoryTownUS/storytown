/**
 * The AD may only change what was asked — three live timeline cases (2026-11-11).
 *  H-RUN-37 addShot: an EMPTY shot needs no words, lands on an existing free track (a new track only when every one
 *           is busy, and the reply says so), and "its id is seg-…" is not swapped for "Shot N" in the reply.
 *  H-RUN-45 redoEdit: an AD edit never folds into an open history gesture, so Ctrl+Z / Redo touch only that step.
 *  H-RUN-89 placing Shot 3 leaves Shots 1 and 2 exactly as they were (the report was the muybridgeCut mirror).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createEditorStore, type EditorActions } from '../vendor/ltx-editor/frontend/views/editor/editor-store';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import * as editorActions from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import type { TimelineClip } from '../vendor/ltx-editor/frontend/types/project-model';
import { makeTimelineEditDoor, readTimelineEdit } from '@/components/vpb/ltx/timeline-edit-door';
import {
    registerTimelineEditDoor, registerSegmentAdder, registerTrackAdder, registerMuybridgeReader, addSegmentAt,
} from '@/components/vpb/ltx/muybridge-handle';
import { duplicateClips, splitClip, undoEdit, redoEdit } from '@/lib/assistant-director/ad-timeline-edit-tools';
import { addShot } from '@/lib/assistant-director/ad-muybridge-tools';
import { plainShotNames } from '@/lib/assistant-director/ad-plain-names';
import { snapshotWorld, diffWorld, unasked, idsIn } from '@/lib/assistant-director/ad-world';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import type { Segment } from '@/lib/segments';

const clip = (id: string, trackIndex: number, startTime: number, duration: number, extra: Partial<TimelineClip> = {}) =>
    ({ id, assetId: null, type: 'video', startTime, duration, trimStart: 0, trimEnd: 0, speed: 1, trackIndex, ...extra }) as unknown as TimelineClip;

/* ── H-RUN-37 ───────────────────────────────────────────────────────────────────── */
describe('H-RUN-37 addShot = the bottom bar\'s "new shot here"', () => {
    type T = { id: string; name: string; kind: 'video' | 'audio' };
    let tracks: T[];
    let clips: Array<{ id: string; trackIndex: number; startTime: number; duration: number; type: string }>;
    let addedTracks: number;
    beforeEach(() => {
        useSegments.setState({ segments: [], projectId: '' } as never);
        addedTracks = 0;
        registerSegmentAdder((a) => {
            const trackIndex = a.trackId ? tracks.findIndex((t) => t.id === a.trackId) : undefined;
            return addSegmentAt({ timelineId: 'tl-1', tracks, clips: clips as never, ...a, trackIndex });
        });
        registerTrackAdder((kind) => {
            addedTracks++;
            const t = { id: `track-new-${addedTracks}`, name: `V${tracks.length + 1}`, kind };
            tracks.push(t);
            return { ok: true, trackId: t.id, trackName: t.name, kind };
        });
        registerMuybridgeReader((() => ({ tracks, clips: [], segments: [] })) as never);
    });
    afterEach(() => { registerSegmentAdder(null); registerTrackAdder(null); registerMuybridgeReader(null); });

    it('no words needed; lands on the existing FREE track at that time, no new track, reply names the real id', async () => {
        tracks = [{ id: 'track-v1', name: 'V1', kind: 'video' }, { id: 'track-v2', name: 'V2', kind: 'video' }];
        clips = [{ id: 'c1', trackIndex: 0, startTime: 4, duration: 5, type: 'video' }]; // V1 busy at 6 s
        const r = await addShot.run({ start: 6 });
        expect(r.ok, r.message).toBe(true);
        expect(addedTracks).toBe(0);
        const id = (r.data as { segmentId: string }).segmentId;
        const seg = useSegments.getState().segments.find((s) => s.id === id)!;
        expect(seg.trackId).toBe('track-v2');
        expect(seg.start).toBe(6);
        expect(r.message).toContain(id);
        expect(r.message).toContain('on V2');
        expect(r.message).not.toMatch(/NEW/);
    });

    it('every track busy there → adds ONE track and says so', async () => {
        tracks = [{ id: 'track-v1', name: 'V1', kind: 'video' }];
        clips = [{ id: 'c1', trackIndex: 0, startTime: 0, duration: 20, type: 'video' }];
        const r = await addShot.run({ start: 6 });
        expect(r.ok, r.message).toBe(true);
        expect(addedTracks).toBe(1);
        const id = (r.data as { segmentId: string }).segmentId;
        expect(useSegments.getState().segments.find((s) => s.id === id)!.trackId).toBe('track-new-1');
        expect(r.message).toMatch(/NEW video track \(V2\).*busy/);
    });

    it('the reply GIVING the id keeps it; other ids read the card name ("Shot A")', () => {
        const shots = [{ id: 'seg-mw5aaaa-abc123', timelineId: 'tl-1', start: 6 }];
        expect(plainShotNames('Its id is seg-mw5aaaa-abc123.', shots)).toBe('Its id is seg-mw5aaaa-abc123.');
        expect(plainShotNames('ID: `seg-mw5aaaa-abc123`', shots)).toBe('ID: `seg-mw5aaaa-abc123`');
        expect(plainShotNames('I added shot seg-mw5aaaa-abc123 (id seg-mw5aaaa-abc123).', shots)).toBe('I added Shot A (id Shot A).');
        expect(plainShotNames('Added seg-mw5aaaa-abc123 at 6 s.', shots)).toBe('Added Shot A at 6 s.');
    });
});

/* ── H-RUN-45 ───────────────────────────────────────────────────────────────────── */
describe('H-RUN-45 an AD edit is its own Ctrl+Z step, even with a history gesture open', () => {
    let store: ReturnType<typeof createEditorStore>;
    const actionsFor = (s: typeof store): EditorActions => {
        const out = {} as Record<string, (...a: unknown[]) => void>;
        for (const [key, fn] of Object.entries(editorActions as unknown as Record<string, (...a: unknown[]) => unknown>)) {
            out[key] = (...args) => {
                const apply = key === 'undo' || key === 'redo' ? s.getState().setStateWithoutHistory : s.getState().setStateWithHistory;
                apply((prev: EditorState) => fn(prev, ...args) as EditorState);
            };
        }
        return out as unknown as EditorActions;
    };
    beforeEach(() => {
        const model = {
            assets: [], bins: {}, activeTimelineId: 'tl-1',
            timelines: [{
                id: 'tl-1', name: 'Timeline', createdAt: 0, subtitles: [],
                tracks: [
                    { id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' },
                    { id: 'track-v4', name: 'V4', muted: false, locked: false, sourcePatched: true, kind: 'video' },
                ],
                clips: [clip('x', 1, 3.18, 2), clip('y', 0, 0, 4)],
            }],
        } as unknown as EditorState['editorModel'];
        store = createEditorStore(createInitialEditorState(model, { ...DEFAULT_LAYOUT }));
        registerTimelineEditDoor(makeTimelineEditDoor(() => store.getState().state, actionsFor(store),
            { end: () => store.getState().endHistoryGesture() }));
    });
    afterEach(() => registerTimelineEditDoor(null));

    it('a gesture left open (X dragged V4 3.18 → V1 16.18) never swallows duplicate + split; undo/redo touch only the split', async () => {
        const st = () => store.getState();
        const xAt = () => readTimelineEdit(st().state).clips.find((c) => c.id === 'x')!;
        st().beginHistoryGesture();
        st().setStateWithHistory((prev) => editorActions.setTimelineClips(prev, (cs) => cs.map((c) => (c.id === 'x' ? { ...c, trackIndex: 0, startTime: 16.18 } : c))));
        expect((await duplicateClips.run({ clipIds: 'y' })).ok).toBe(true);
        const dup = readTimelineEdit(st().state).clips.find((c) => c.id !== 'x' && c.id !== 'y')!;
        expect((await splitClip.run({ clipIds: dup.id, time: dup.start + 1 })).ok).toBe(true);
        const afterSplit = readTimelineEdit(st().state).clips.length;

        expect((await undoEdit.run({})).ok).toBe(true);
        expect(readTimelineEdit(st().state).clips.length).toBe(afterSplit - 1); // only the split came back out
        expect(xAt()).toMatchObject({ trackName: 'V1', start: 16.18 });         // X untouched

        expect((await redoEdit.run({})).ok).toBe(true);
        expect(readTimelineEdit(st().state).clips.length).toBe(afterSplit);
        expect(xAt()).toMatchObject({ trackName: 'V1', start: 16.18 });         // redo did not move X
    });
});

/* ── H-RUN-89 ───────────────────────────────────────────────────────────────────── */
describe('H-RUN-89 placing Shot 3 leaves Shots 1 and 2 as they were', () => {
    const seg = (id: string, start: number): Segment => ({
        id, timelineId: 'tl-1', trackId: 'track-v1', start, duration: 5, job: 'text-to-video', source: { kind: 'words' },
        prompt: id, status: 'done', clipId: `clip-${id}`, createdAt: 1, updatedAt: 1,
    }) as Segment;
    beforeEach(() => {
        useProjectStore.getState().newProject('H89');
        const pid = useProjectStore.getState().project!.id;
        useSegments.setState({ projectId: pid, segments: [seg('seg-one-aaa111', 0), seg('seg-two-bbb222', 5)] } as never);
        // A STALE mirror (the cloud copy from before this session) — the live report's "Shots 1 and 2 changed".
        const p = useProjectStore.getState().project!;
        useProjectStore.setState({ project: { ...p, muybridgeCut: { savedAt: 1, cut: { savedAt: 1 }, segments: [{ ...seg('seg-one-aaa111', 0), status: 'generating' }, { ...seg('seg-two-bbb222', 5), prompt: 'old' }] } } as never });
        const tracks = [{ id: 'track-v1', name: 'V1', kind: 'video' }];
        const clips = [clip('clip-seg-one-aaa111', 0, 0, 5), clip('clip-seg-two-bbb222', 0, 5, 5)];
        registerSegmentAdder((a) => addSegmentAt({ timelineId: 'tl-1', tracks, clips: clips as never, ...a, trackIndex: a.trackId ? 0 : undefined }));
        registerMuybridgeReader((() => ({ tracks, clips: [], segments: [] })) as never);
    });
    afterEach(() => { registerSegmentAdder(null); registerMuybridgeReader(null); });

    it('the real Shots 1 and 2 are the same objects; the look reports nothing unasked', async () => {
        const [one, two] = useSegments.getState().segments;
        const before = await snapshotWorld();
        const r = await addShot.run({ start: 10 });
        expect(r.ok, r.message).toBe(true);
        const now = useSegments.getState().segments;
        expect(now.find((s) => s.id === one.id)).toBe(one);
        expect(now.find((s) => s.id === two.id)).toBe(two);
        const changes = diffWorld(before, await snapshotWorld());
        expect(unasked(changes, idsIn({ start: 10 }, r.data))).toEqual([]);
        expect(changes.map((c) => c.key).filter((k) => /aaa111|bbb222/.test(k))).toEqual([]);
    });
});
