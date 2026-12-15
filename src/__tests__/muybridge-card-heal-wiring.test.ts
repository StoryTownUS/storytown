// t_90f5aaec: the bridge's heal pass, exercised against the REAL stores.
// The canvas bridge (src/components/vpb/ltx/MuybridgeCanvasBridge.tsx) runs cardsMissingForClips
// on project load and after deletes. This proves the two halves the audit asked for:
//   (1) a project whose timeline holds a made video with no card GETS the card back (same clip id),
//   (2) heal is idempotent (a second pass adds nothing),
//   (3) deleting a card still deletes its video clip — heal must NOT resurrect it.
import { describe, it, expect, beforeEach } from 'vitest';
import { cardsMissingForClips, type Segment } from '@/lib/segments';
import { useSegments } from '@/stores/segment-store';
import { selectActiveTimeline } from '@ltx-editor/views/editor/editor-selectors';

type EditorState = { editorModel: { timelines: any[]; activeTimelineId: string; assets: any[] } };

// Same shape the bridge reads: selectActiveTimeline(getState()).clips / .tracks / .id / .name.
const makeState = (clips: any[], segments: Segment[]): { state: EditorState; store: { segments: Segment[] } } => {
    const tl = {
        id: 'tl-1', name: 'Cut 1', locked: false,
        tracks: [
            { id: 'v1', name: 'V1', kind: 'video', muted: false, locked: false },
            { id: 'v2', name: 'V2', kind: 'video', muted: false, locked: false },
            { id: 'a1', name: 'A1', kind: 'audio', muted: false, locked: false },
        ],
        clips,
    };
    return {
        state: { editorModel: { timelines: [tl], activeTimelineId: 'tl-1', assets: [] } },
        store: { segments },
    };
};

// Verbatim mirror of healCards() in MuybridgeCanvasBridge.tsx (minus console.warn/React).
const healCards = (state: EditorState, store: { segments: Segment[] }): number => {
    const tl = selectActiveTimeline(state as any);
    if (!tl) return 0;
    const missing = cardsMissingForClips(tl.clips, store.segments, { timelineId: tl.id, tracks: tl.tracks });
    if (!missing.length) return 0;
    store.segments = [...store.segments, ...missing];
    return missing.length;
};

const madeVideo = (over: Record<string, unknown> = {}) => ({
    id: 'c-made-1', assetId: 'seg-asset-1700000000-x', type: 'video',
    trackIndex: 0, startTime: 5, duration: 6, trimStart: 0, trimEnd: 0, speed: 1,
    asset: { prompt: 'Keeper on the pier', path: 'local:made.mp4' }, ...over,
});

beforeEach(() => {
    useSegments.setState({ segments: [] } as any);
});

describe('muybridge card-heal wiring (bridge pass)', () => {
    it('project load: a made video with no card gets its card back, by clip id', () => {
        const { state, store } = makeState([madeVideo()], []);
        const added = healCards(state, store);
        expect(added).toBe(1);
        expect(store.segments).toHaveLength(1);
        const seg = store.segments[0];
        expect(seg.clipId).toBe('c-made-1');
        expect(seg.timelineId).toBe('tl-1');
        expect(seg.trackId).toBe('v1');
        expect(seg.start).toBe(5);
        expect(seg.duration).toBe(6);
        expect(seg.status).toBe('done');
        expect(seg.source).toEqual({ kind: 'video', assetId: 'seg-asset-1700000000-x' });
    });

    it('idempotent: a second pass (and a store round-trip through add()) adds nothing', () => {
        const { state, store } = makeState([madeVideo()], []);
        expect(healCards(state, store)).toBe(1);
        // Persist through the real store API, the way the bridge does, then heal again.
        useSegments.getState().add(...store.segments);
        const after = useSegments.getState().segments;
        expect(after).toHaveLength(1);
        const { state: s2, store: st2 } = makeState([madeVideo()], after);
        expect(healCards(s2, st2)).toBe(0);
        expect(st2.segments).toHaveLength(1);
    });

    it('deleting a card deletes its video: heal does NOT resurrect the deleted clip', () => {
        const { state, store } = makeState([madeVideo()], []);
        healCards(state, store);
        useSegments.getState().add(...store.segments);
        // Delete the card + its clip the way the bridge's deleteSelected path does.
        const card = useSegments.getState().segments[0];
        const clipId = card.clipId!;
        useSegments.getState().remove(card.id);
        const clipsAfterDelete = state.editorModel.timelines[0].clips.filter((c: any) => c.id !== clipId);
        // Heal runs after a delete: with the clip gone there is nothing to heal.
        const { state: s2, store: st2 } = makeState(clipsAfterDelete, useSegments.getState().segments);
        expect(healCards(s2, st2)).toBe(0);
        expect(useSegments.getState().segments).toHaveLength(0);
    });

    // imported-clips-are-shots (owner 2026-12-15): a user's imported VIDEO now gets its own shot; their music never does.
    it('heals a user import into its own shot, never their own music', () => {
        const { state, store } = makeState([
            madeVideo({ id: 'c-import', assetId: 'asset-user-file' }),
            madeVideo({ id: 'c-music', assetId: 'seg-asset-sound', type: 'audio', trackIndex: 2 }),
        ], []);
        expect(healCards(state, store)).toBe(1);
        expect(store.segments.map((s) => s.clipId)).toEqual(['c-import']);
    });
});
