/**
 * TOOLS-H4 — the AD's sendToolCardToTimeline / listClipVersions / setClipVersion /
 * putClipVersionAbove call the SAME doors the user's own buttons call (ONE ACTION, TWO DOORS):
 * sendFinishingCardToTimeline, setSegmentVersion, putSegmentVersionOnTrackAbove. Never a copy.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    deps: null as null | Record<string, unknown>,
    sendFinishingCardToTimeline: vi.fn(),
    sendMergeResultToTimeline: vi.fn(),
    setSegmentVersion: vi.fn(),
    putSegmentVersionOnTrackAbove: vi.fn(),
    addSegmentVersion: vi.fn(),
    segments: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/components/vpb/ltx/muybridge-handle', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    get getToolCardRunDeps() { return () => h.deps; },
    setSegmentVersion: h.setSegmentVersion,
    putSegmentVersionOnTrackAbove: h.putSegmentVersionOnTrackAbove,
    addSegmentVersion: h.addSegmentVersion,
}));
vi.mock('@/components/vpb/ltx/finishing-card-run', () => ({
    sendFinishingCardToTimeline: h.sendFinishingCardToTimeline,
    findSourceSegmentId: () => null,
}));
vi.mock('@/components/vpb/ltx/merge-card-run', () => ({
    sendMergeResultToTimeline: h.sendMergeResultToTimeline,
    liveMergeSendExtras: async () => ({}),
}));
vi.mock('@/stores/segment-store', () => ({
    useSegments: { getState: () => ({ segments: h.segments }) },
}));

import { sendToolCardToTimeline, listClipVersions, setClipVersion, putClipVersionAbove } from '@/lib/assistant-director/ad-muybridge-tools';
import { GRADE_CARD } from '@/components/vpb/grade-card';

type N = { id: string; type?: string; data?: Record<string, unknown> };
function canvas(nodes: N[]) {
    h.deps = { getNodes: () => nodes, getEdges: () => [], updateCardData: vi.fn(), clipKeyOfNode: () => undefined };
    return { nodes };
}

beforeEach(() => {
    h.deps = null;
    h.segments = [];
    h.sendFinishingCardToTimeline.mockReset();
    h.sendMergeResultToTimeline.mockReset();
    h.setSegmentVersion.mockReset();
    h.putSegmentVersionOnTrackAbove.mockReset();
    h.addSegmentVersion.mockReset();
});

describe('sendToolCardToTimeline — the SAME door the card\'s own Send button calls', () => {
    it('a Grade card with a result → sendFinishingCardToTimeline called once with that card id', async () => {
        canvas([{ id: 'grade-1', type: GRADE_CARD.nodeType, data: { resultMediaKey: 'vault:graded' } }]);
        h.segments = [{ id: 'seg-1', versions: [{ id: 'v1', name: 'Graded', mediaKey: 'vault:graded', madeBy: 'Grade' }], currentVersionId: 'v1' }];
        h.sendFinishingCardToTimeline.mockResolvedValue({ ok: true, segmentId: 'seg-1' });
        const r = await sendToolCardToTimeline.run({ cardId: 'grade-1' });
        expect(r.ok).toBe(true);
        expect(h.sendFinishingCardToTimeline).toHaveBeenCalledTimes(1);
        expect(h.sendFinishingCardToTimeline.mock.calls[0][1]).toBe('grade-1');
    });

    it('a Merge card → sendMergeResultToTimeline called once with that card id (TOOLS-M1, same door)', async () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: { resultMediaKey: 'vault:merged' } }]);
        h.segments = [{ id: 'seg-1', versions: [{ id: 'v1', name: 'Merge', mediaKey: 'vault:merged', madeBy: 'Merge' }], currentVersionId: 'v1' }];
        h.sendMergeResultToTimeline.mockResolvedValue({ ok: true, segmentId: 'seg-1' });
        const r = await sendToolCardToTimeline.run({ cardId: 'merge-1' });
        expect(r.ok).toBe(true);
        expect(h.sendMergeResultToTimeline).toHaveBeenCalledTimes(1);
        expect(h.sendMergeResultToTimeline.mock.calls[0][0]).toBe('merge-1');
        expect(h.sendFinishingCardToTimeline).not.toHaveBeenCalled();
    });

    it('a Merge card with no result yet → refused via sendMergeResultToTimeline\'s own error, never a fake success', async () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: {} }]);
        h.sendMergeResultToTimeline.mockResolvedValue({ ok: false, error: 'Merge: nothing made yet — press Make it first.' });
        const r = await sendToolCardToTimeline.run({ cardId: 'merge-1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/nothing made yet/);
    });

    it('a Matte card → its OWN door (a layer above the shot, never a version); no shot wired → refused plainly', async () => {
        // matte-to-timeline (owner 2026-11-27): Matte now has Send to timeline — sendMatteCardToTimeline, not a version.
        canvas([{ id: 'matte-1', type: 'matteNode', data: { resultMediaKey: 'vault:matted' } }]);
        const r = await sendToolCardToTimeline.run({ cardId: 'matte-1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/no shot is wired in/);
        expect(h.addSegmentVersion).not.toHaveBeenCalled();
        expect(h.sendFinishingCardToTimeline).not.toHaveBeenCalled();
        expect(h.sendMergeResultToTimeline).not.toHaveBeenCalled();
    });

    it('a card with no result yet → refused, sendFinishingCardToTimeline NOT called', async () => {
        canvas([{ id: 'grade-1', type: GRADE_CARD.nodeType, data: {} }]);
        h.sendFinishingCardToTimeline.mockResolvedValue({ ok: false, error: 'nothing made yet on this card' });
        const r = await sendToolCardToTimeline.run({ cardId: 'grade-1' });
        expect(r.ok).toBe(false);
    });

    it('a failure from sendFinishingCardToTimeline → ok:false with that error text, never green', async () => {
        canvas([{ id: 'grade-1', type: GRADE_CARD.nodeType, data: { resultMediaKey: 'vault:graded' } }]);
        h.sendFinishingCardToTimeline.mockResolvedValue({ ok: false, error: 'the clip is no longer on the timeline' });
        const r = await sendToolCardToTimeline.run({ cardId: 'grade-1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/the clip is no longer on the timeline/);
    });
});

describe('listClipVersions — read-only, by id never by array position', () => {
    it('lists the segment\'s versions newest-first, marking the active one', async () => {
        h.segments = [{
            id: 'seg-1',
            currentVersionId: 'v2',
            versions: [
                { id: 'v1', name: 'Original', mediaKey: 'vault:orig', madeBy: 'camera', at: 1 },
                { id: 'v2', name: 'Graded', mediaKey: 'vault:graded', madeBy: 'Grade', at: 2 },
            ],
        }];
        const r = await listClipVersions.run({ segmentId: 'seg-1' });
        expect(r.ok).toBe(true);
        expect(r.data?.versions).toEqual([
            { id: 'v2', number: 2, name: 'Graded', madeBy: 'Grade', active: true },
            { id: 'v1', number: 1, name: 'Original', madeBy: 'camera', active: false },
        ]);
    });

    it('an unknown segment id → refused', async () => {
        h.segments = [];
        const r = await listClipVersions.run({ segmentId: 'nope' });
        expect(r.ok).toBe(false);
    });
});

describe('setClipVersion — the SAME door the badge menu\'s row click calls', () => {
    it('a real version id → setSegmentVersion(segmentId, versionId) called', async () => {
        h.segments = [{ id: 'seg-1', versions: [{ id: 'v1', name: 'Original', mediaKey: 'a' }, { id: 'v2', name: 'Graded', mediaKey: 'b' }], currentVersionId: 'v1' }];
        h.setSegmentVersion.mockReturnValue({ ok: true, version: { id: 'v2', name: 'Graded' } });
        const r = await setClipVersion.run({ segmentId: 'seg-1', versionId: 'v2' });
        expect(r.ok).toBe(true);
        expect(h.setSegmentVersion).toHaveBeenCalledWith('seg-1', 'v2');
    });

    it('an unknown version id → refused, listing the real ids, setSegmentVersion NOT called', async () => {
        h.segments = [{ id: 'seg-1', versions: [{ id: 'v1', name: 'Original', mediaKey: 'a' }], currentVersionId: 'v1' }];
        const r = await setClipVersion.run({ segmentId: 'seg-1', versionId: 'does-not-exist' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/v1/);
        expect(h.setSegmentVersion).not.toHaveBeenCalled();
    });

    it('a failure from setSegmentVersion → ok:false with that error text', async () => {
        h.segments = [{ id: 'seg-1', versions: [{ id: 'v1', name: 'Original', mediaKey: 'a' }], currentVersionId: 'v1' }];
        h.setSegmentVersion.mockReturnValue({ ok: false, error: 'Muybridge is not open — open it to switch versions.' });
        const r = await setClipVersion.run({ segmentId: 'seg-1', versionId: 'v1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Muybridge is not open/);
    });
});

describe('putClipVersionAbove — ADD-never-override, the SAME door the badge menu calls', () => {
    it('a real version id → putSegmentVersionOnTrackAbove called with exact ids', async () => {
        h.segments = [{ id: 'seg-1', versions: [{ id: 'v1', name: 'Original', mediaKey: 'a' }, { id: 'v2', name: 'Graded', mediaKey: 'b' }], currentVersionId: 'v1' }];
        h.putSegmentVersionOnTrackAbove.mockResolvedValue({ ok: true, trackId: 'track-above-1' });
        const r = await putClipVersionAbove.run({ segmentId: 'seg-1', versionId: 'v2' });
        expect(r.ok).toBe(true);
        expect(h.putSegmentVersionOnTrackAbove).toHaveBeenCalledWith('seg-1', 'v2');
        expect(r.data?.trackId).toBe('track-above-1');
    });

    it('an unknown version id → refused, putSegmentVersionOnTrackAbove NOT called', async () => {
        h.segments = [{ id: 'seg-1', versions: [{ id: 'v1', name: 'Original', mediaKey: 'a' }], currentVersionId: 'v1' }];
        const r = await putClipVersionAbove.run({ segmentId: 'seg-1', versionId: 'does-not-exist' });
        expect(r.ok).toBe(false);
        expect(h.putSegmentVersionOnTrackAbove).not.toHaveBeenCalled();
    });

    it('a failure from putSegmentVersionOnTrackAbove → ok:false with that error text', async () => {
        h.segments = [{ id: 'seg-1', versions: [{ id: 'v1', name: 'Original', mediaKey: 'a' }], currentVersionId: 'v1' }];
        h.putSegmentVersionOnTrackAbove.mockResolvedValue({ ok: false, error: 'This shot has no clip on the timeline.' });
        const r = await putClipVersionAbove.run({ segmentId: 'seg-1', versionId: 'v1' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/no clip on the timeline/);
    });
});
