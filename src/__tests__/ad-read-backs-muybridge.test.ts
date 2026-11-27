/**
 * MUYBRIDGE_READ_BACKS (ad-read-backs-muybridge.ts) — the independent read-backs for the timeline / canvas /
 * storyboard-take tools. Each test fakes the app's own reader (or runs the REAL editor store behind the real edit
 * door), runs the confirm directly with ctx.changes built by worldOf/diffWorld, and checks pass AND fail.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createEditorStore, type EditorActions } from '../vendor/ltx-editor/frontend/views/editor/editor-store';
import { createInitialEditorState, type EditorState } from '../vendor/ltx-editor/frontend/views/editor/editor-state';
import { DEFAULT_LAYOUT } from '../vendor/ltx-editor/frontend/views/editor/video-editor-utils';
import * as editorActions from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import type { TimelineClip } from '../vendor/ltx-editor/frontend/types/project-model';
import { makeTimelineEditDoor } from '@/components/vpb/ltx/timeline-edit-door';
import { registerTimelineEditDoor, getTimelineEditDoor, registerMuybridgeReader, registerSoundCardReader } from '@/components/vpb/ltx/muybridge-handle';
import { MUYBRIDGE_READ_BACKS as RB } from '@/lib/assistant-director/ad-read-backs-muybridge';
import { worldOf, diffWorld } from '@/lib/assistant-director/ad-world';
import type { ConfirmCtx } from '@/lib/assistant-director/ad-read-back-kit';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { undoEdit, setClipSpeed, splitClip, renameTrack, duplicateClips } from '@/lib/assistant-director/ad-timeline-edit-tools';
import { useProjectStore } from '@/stores/project-store';
import { syncVpbStates, registerVpbTakeShower } from '@/hooks/use-auto-save';
import { setCachedMediaUrl } from '@/lib/media-url-cache';
import type { ADToolResult } from '@/lib/assistant-director/ad-types';

/* ── the real editor behind the real door (same wiring as ad-timeline-edit-tools.test) ── */
function clip(id: string, trackIndex: number, startTime: number, duration: number, extra: Partial<TimelineClip> = {}): TimelineClip {
    return { id, assetId: null, type: 'video', startTime, duration, trimStart: 0, trimEnd: 0, speed: 1, trackIndex, ...extra } as unknown as TimelineClip;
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
function setup(clips: TimelineClip[]) {
    const model = {
        assets: [], bins: {},
        timelines: [{
            id: 'tl-1', name: 'Timeline', createdAt: 0,
            tracks: [
                { id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' as const },
                { id: 'track-v2', name: 'V2', muted: false, locked: false, sourcePatched: true, kind: 'video' as const },
            ],
            clips, subtitles: [],
        }],
        activeTimelineId: 'tl-1',
    } as unknown as EditorState['editorModel'];
    store = createEditorStore(createInitialEditorState(model, { ...DEFAULT_LAYOUT }));
    registerTimelineEditDoor(makeTimelineEditDoor(() => store.getState().state, actionsFor(store)));
}
const look = () => { const t = getTimelineEditDoor()!.read(); return worldOf({ timeline: { clips: t.clips, tracks: t.tracks, inPoint: t.inPoint, outPoint: t.outPoint, clipboard: t.clipboard } }); };
/** Run a tool and give back its result + the by-id diff of the step (what the executor hands a confirm). */
async function step(run: () => ADToolResult | Promise<ADToolResult>): Promise<{ r: ADToolResult; ctx: ConfirmCtx }> {
    const before = look();
    const r = await run();
    return { r, ctx: { changes: diffWorld(before, look()) } };
}
const NONE: ConfirmCtx = { changes: [] };
const OK: ADToolResult = { ok: true, message: 'x' };

afterEach(() => {
    registerTimelineEditDoor(null); registerMuybridgeReader(null); registerSoundCardReader(null);
    registerVpbTakeShower(null); syncVpbStates([], []);
});

describe('every key is a real AD tool', () => {
    it('no invented keys', () => {
        const keys = new Set(AD_TOOLS.map((t) => t.key));
        for (const k of Object.keys(RB)) expect(keys.has(k), k).toBe(true);
    });
});

describe('setShotTake — the storyboard CARD, not just the saved row', () => {
    const rowFor = (current: string) => ({
        id: 'row-2', order: 2, sceneId: 's1', beatLabel: 'Shot 2', characterIds: [], propIds: [],
        media: { imageRef: current, imageVersions: ['ref-a', 'ref-b'], imageVersionMeta: [{ ref: 'ref-a', label: 'Take A' }, { ref: 'ref-b', label: 'Take B' }] },
    });
    const put = (current: string) => useProjectStore.setState({ project: { id: 'p1', shotRows: [rowFor(current)], binAssets: [] } as never });
    const card = (activeVersion: number) => syncVpbStates([{ shotIndex: 0, shotRowId: 'row-2', image: { url: 'u-b' }, imageHistory: [{ url: 'u-a' }], activeVersion }], []);
    const result: ADToolResult = { ok: true, message: 'Storyboard Shot 2: Take A is now the current take.', data: { shotId: 'row-2', takeRef: 'ref-a' } };
    const rowChanged: ConfirmCtx = { changes: [{ key: 'project.shotRows[row-2]', before: JSON.stringify(rowFor('ref-b')), after: JSON.stringify(rowFor('ref-a')) }] };
    setCachedMediaUrl('ref-a', 'u-a'); setCachedMediaUrl('ref-b', 'u-b');

    it('FAILS when the saved row says Take A but the card still draws Take B (the live bug)', async () => {
        put('ref-a'); card(-1); registerVpbTakeShower(() => true);
        const v = await RB.setShotTake({ shotId: 'row-2', take: 'A' }, result, rowChanged);
        expect(v).toMatchObject({ ok: false });
        expect((v as { problem: string }).problem).toMatch(/still shows Take B/);
    });
    it('passes when the card shows Take A', async () => {
        put('ref-a'); card(0); registerVpbTakeShower(() => true);
        expect(await RB.setShotTake({ shotId: 'row-2', take: 'A' }, result, rowChanged)).toMatchObject({ ok: true, checked: 'the storyboard card shows Take A' });
    });
    it('FAILS a claimed switch when the take was already current (nothing changed)', async () => {
        put('ref-a'); card(0); registerVpbTakeShower(() => true);
        expect(await RB.setShotTake({ shotId: 'row-2', take: 'A' }, result, NONE)).toMatchObject({ ok: false });
    });
    it('storyboard not open → falls back to the saved row, and says so', async () => {
        put('ref-a');
        const v = await RB.setShotTake({ shotId: 'row-2', take: 'A' }, result, rowChanged);
        expect(v).toMatchObject({ ok: true });
        expect((v as { checked: string }).checked).toMatch(/storyboard isn't open; the saved shot holds Take A/);
    });
});

describe('sendShotsToTimeline — which shot, where', () => {
    const placed = { shotId: 'seg-6', clipId: 'clip-x', kind: 'video', start: 6, end: 9, label: 'Shot 6' };
    const r: ADToolResult = { ok: true, message: 'x', data: { placed: [placed] } };
    const reader = (assetId: string) => registerMuybridgeReader(() => ({ clips: [{ id: 'clip-x', trackId: 't1', trackName: 'V1', kind: 'video', start: 6, end: 9, duration: 3, name: 'Shot 6', assetId }] }) as never);

    it('FAILS when the clip holds another shot\'s media (two things both called "Shot 6")', async () => {
        reader('send-video-seg-OTHER-123-abc');
        expect(await RB.sendShotsToTimeline({}, r, NONE)).toMatchObject({ ok: false });
    });
    it('passes with the REAL range read from the timeline', async () => {
        reader('send-video-seg-6-123-abc');
        expect(await RB.sendShotsToTimeline({}, r, NONE)).toEqual({ ok: true, checked: 'Shot 6 on V1 at 6–9 s' });
    });
    it('Muybridge closed → honest no', async () => {
        expect(await RB.sendShotsToTimeline({}, r, NONE)).toMatchObject({ ok: false, problem: expect.stringMatching(/Muybridge is closed/) });
    });
});

describe('sendSoundToCanvas — waits for the card\'s next render', () => {
    it('passes when the card lands a moment late', async () => {
        let calls = 0;
        registerSoundCardReader(() => (++calls < 3 ? null : { label: 'Rain', mediaKey: 'k', duration: 2, sourceClipId: 'a1' }));
        expect(await RB.sendSoundToCanvas({ clipId: 'a1' }, { ok: true, message: 'x', data: { nodeId: 'n1' } }, NONE)).toMatchObject({ ok: true });
        expect(calls).toBeGreaterThanOrEqual(3);
    });
    it('fails when it never lands', async () => {
        registerSoundCardReader(() => null);
        expect(await RB.sendSoundToCanvas({}, { ok: true, message: 'x', data: { nodeId: 'n1' } }, NONE)).toMatchObject({ ok: false });
    });
});

describe('undoEdit / redoEdit — proven by the editor history', () => {
    it('a real undo of a change the old fingerprint missed (media swap) is a pass, never "changed nothing"', async () => {
        setup([clip('c1', 0, 0, 4)]);
        store.getState().setStateWithHistory((prev: EditorState) => ({
            ...prev,
            editorModel: { ...prev.editorModel, timelines: prev.editorModel.timelines.map((t) => ({ ...t, clips: t.clips.map((c) => ({ ...c, assetId: 'asset-new' })) })) },
        }) as EditorState);
        const { r, ctx } = await step(() => undoEdit.run({}));
        expect(r.ok).toBe(true);
        expect(r.message).not.toMatch(/changed nothing/);
        expect(await RB.undoEdit({}, r, ctx)).toMatchObject({ ok: true });
    });
    it('fails when nothing went back and there is no redo', async () => {
        setup([clip('c1', 0, 0, 4)]);
        expect(await RB.undoEdit({}, OK, NONE)).toMatchObject({ ok: false });
        expect(await RB.redoEdit({}, OK, NONE)).toMatchObject({ ok: false });
    });
});

describe('timeline edits — read back by id from the door', () => {
    it('setClipSpeed: pass, and a fail when the clip plays at another speed', async () => {
        setup([clip('c1', 0, 0, 4)]);
        const { r, ctx } = await step(() => setClipSpeed.run({ clipId: 'c1', speed: 2 }));
        expect(await RB.setClipSpeed({ clipId: 'c1', speed: 2 }, r, ctx)).toMatchObject({ ok: true });
        expect(await RB.setClipSpeed({ clipId: 'c1', speed: 0.5 }, r, ctx)).toMatchObject({ ok: false });
    });
    it('splitClip: the diff must add a piece and there must be a cut at the time', async () => {
        setup([clip('c1', 0, 0, 4)]);
        const { r, ctx } = await step(() => splitClip.run({ clipIds: 'c1', time: 1.5 }));
        expect(await RB.splitClip({ clipIds: 'c1', time: 1.5 }, r, ctx)).toMatchObject({ ok: true });
        expect(await RB.splitClip({ clipIds: 'c1', time: 3 }, { ok: true, message: 'x', data: { time: 3, splitClipIds: ['c1'] } }, ctx)).toMatchObject({ ok: false });
        expect(await RB.splitClip({ clipIds: 'c1', time: 1.5 }, r, NONE)).toMatchObject({ ok: false });   // nothing added
    });
    it('renameTrack: the name on the track, by id', async () => {
        setup([]);
        const { r, ctx } = await step(() => renameTrack.run({ trackId: 'track-v2', name: 'QA' }));
        expect(await RB.renameTrack({ trackId: 'track-v2', name: 'QA' }, r, ctx)).toMatchObject({ ok: true });
        expect(await RB.renameTrack({ trackId: 'track-v1', name: 'QA' }, r, ctx)).toMatchObject({ ok: false });
    });
    it('duplicateClips: one new clip right after each named clip', async () => {
        setup([clip('c1', 0, 0, 2)]);
        const { r, ctx } = await step(() => duplicateClips.run({ clipIds: 'c1' }));
        expect(r.ok).toBe(true);
        expect(await RB.duplicateClips({ clipIds: 'c1' }, r, ctx)).toMatchObject({ ok: true });
        expect(await RB.duplicateClips({ clipIds: 'c1' }, r, NONE)).toMatchObject({ ok: false });
    });
    it('door closed → honest no', async () => {
        expect(await RB.trimClip({ clipId: 'c1', edge: 'end', seconds: 1 }, OK, NONE)).toMatchObject({ ok: false, problem: expect.stringMatching(/Muybridge is closed/) });
    });
});
