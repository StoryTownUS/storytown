/**
 * TOOLS-AD3 — Send to timeline / switch a clip's version / put a version on a track above.
 * The AD's tools call the SAME functions the buttons call (spied here), pick a card RESULT by id
 * through the card's own version-picker write, refuse unknown ids loudly BEFORE any door runs,
 * and say plainly what changed on the timeline ("Shot N", "version N of M", the version's name).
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
vi.mock('@/components/vpb/ltx/finishing-card-run', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    sendFinishingCardToTimeline: h.sendFinishingCardToTimeline,
}));
vi.mock('@/components/vpb/ltx/merge-card-run', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    sendMergeResultToTimeline: h.sendMergeResultToTimeline,
}));
vi.mock('@/stores/segment-store', () => ({
    useSegments: { getState: () => ({ segments: h.segments }) },
}));

import { sendToolCardToTimeline, listClipVersions, setClipVersion, putClipVersionAbove } from '@/lib/assistant-director/ad-muybridge-tools';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { GRADE_CARD } from '@/components/vpb/grade-card';
import { FINISHING_CARDS } from '@/components/vpb/finishing-cards';

type N = { id: string; type?: string; data?: Record<string, unknown> };
let updateCardData: ReturnType<typeof vi.fn>;
function canvas(nodes: N[]) {
    updateCardData = vi.fn((id: string, patch: Record<string, unknown>) => {
        const n = nodes.find((x) => x.id === id);
        if (n) n.data = { ...(n.data ?? {}), ...patch };
    });
    h.deps = { getNodes: () => nodes, getEdges: () => [], updateCardData, clipKeyOfNode: () => undefined };
}
const seg = (versions: Array<{ id: string; name: string; at: number; mediaKey?: string }>, current: string) =>
    ({ id: 'seg-1', timelineId: 't1', start: 0, duration: 5, trackIndex: 0, currentVersionId: current, versions: versions.map((v) => ({ mediaKey: `vault:${v.id}`, madeBy: 'x', takeIndex: 0, ...v })) });

beforeEach(() => {
    h.deps = null;
    h.segments = [];
    for (const f of [h.sendFinishingCardToTimeline, h.sendMergeResultToTimeline, h.setSegmentVersion, h.putSegmentVersionOnTrackAbove, h.addSegmentVersion]) f.mockReset();
});

describe('the four tools are in the registry, reversible (the buttons never ask)', () => {
    it.each(['sendToolCardToTimeline', 'listClipVersions', 'setClipVersion', 'putClipVersionAbove'])('%s is reversible', (key) => {
        const tool = getADTool(key);
        expect(tool).toBeDefined();
        expect(tool!.classification).toBe('reversible');
        // leftovers-ad 4 (owner autopilot 2026-11-26, live: the AD sent an upscale onto Shot 1A as version 3 unasked): the AD's
        // sendToolCardToTimeline asks first — a new version changes what the shot plays. The button itself still never asks.
        if (key === 'sendToolCardToTimeline') expect(tool!.destroys).toBeTypeOf('function');
        else expect(tool!.destroys).toBeUndefined();
    });
});

describe('sendToolCardToTimeline — card id / result id', () => {
    const upscale = FINISHING_CARDS.upscale;
    const twoResults = () => ({
        resultMediaKey: 'vault:r2',
        versions: [
            { id: 'finish-v-a', mediaKey: 'vault:r1', at: 1 },
            { id: 'finish-v-b', mediaKey: 'vault:r2', at: 2 },
        ],
    });

    it('unknown card id → refused loudly, no door called', async () => {
        canvas([]);
        const r = await sendToolCardToTimeline.run({ cardId: 'ghost' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/no card "ghost"/);
        expect(h.sendFinishingCardToTimeline).not.toHaveBeenCalled();
        expect(h.sendMergeResultToTimeline).not.toHaveBeenCalled();
    });

    it('a resultId picks that result with the card\'s OWN picker write, then calls the SAME send door', async () => {
        canvas([{ id: 'up-1', type: upscale.nodeType, data: twoResults() }]);
        h.segments = [seg([{ id: 'o', name: 'Original', at: 1 }, { id: 'n', name: 'Upscale v1', at: 5, mediaKey: 'vault:r1' }], 'n')];
        h.sendFinishingCardToTimeline.mockImplementation(async (_spec, cardId: string, deps: { getNodes: () => N[] }) => {
            // the door reads the card's CURRENT result — it must already be the picked one
            expect(deps.getNodes().find((n) => n.id === cardId)?.data?.resultMediaKey).toBe('vault:r1');
            return { ok: true, segmentId: 'seg-1' };
        });
        const r = await sendToolCardToTimeline.run({ cardId: 'up-1', resultId: 'finish-v-a' });
        expect(r.ok).toBe(true);
        expect(updateCardData).toHaveBeenCalledWith('up-1', { resultMediaKey: 'vault:r1' });
        expect(h.sendFinishingCardToTimeline).toHaveBeenCalledTimes(1);
        expect(h.sendFinishingCardToTimeline.mock.calls[0][1]).toBe('up-1');
        expect(r.data?.mediaKey).toBe('vault:r1');
    });

    it('an unknown resultId → refused naming the card\'s real results (v1/v2 + ids), nothing written, no door', async () => {
        canvas([{ id: 'up-1', type: upscale.nodeType, data: twoResults() }]);
        const r = await sendToolCardToTimeline.run({ cardId: 'up-1', resultId: 'finish-v-zzz' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/finish-v-a/);
        expect(r.message).toMatch(/finish-v-b/);
        expect(r.message).toMatch(/v2/);
        expect(updateCardData).not.toHaveBeenCalled();
        expect(h.sendFinishingCardToTimeline).not.toHaveBeenCalled();
    });

    it('a resultId on a Merge card (one result, no history) → refused, no door', async () => {
        canvas([{ id: 'merge-1', type: 'mergeNode', data: { resultMediaKey: 'vault:m' } }]);
        const r = await sendToolCardToTimeline.run({ cardId: 'merge-1', resultId: 'anything' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/one result/i);
        expect(h.sendMergeResultToTimeline).not.toHaveBeenCalled();
    });

    it('the reply says which shot and which version number it now shows', async () => {
        canvas([{ id: 'grade-1', type: GRADE_CARD.nodeType, data: { resultMediaKey: 'vault:g' } }]);
        h.segments = [seg([{ id: 'o', name: 'Original', at: 1 }, { id: 'g', name: 'Grade v1', at: 5, mediaKey: 'vault:g' }], 'g')];
        h.sendFinishingCardToTimeline.mockResolvedValue({ ok: true, segmentId: 'seg-1' });
        const r = await sendToolCardToTimeline.run({ cardId: 'grade-1' });
        expect(r.ok).toBe(true);
        expect(r.say).toMatch(/Shot A/);
        expect(r.say).toMatch(/version 2 of 2/);
        expect(r.say).toMatch(/Grade v1/);
    });
});

describe('setClipVersion / putClipVersionAbove / listClipVersions — by id, plain version numbers', () => {
    const three = () => seg([
        { id: 'v-orig', name: 'Original', at: 1 },
        { id: 'v-grade', name: 'Grade v1', at: 5 },
        { id: 'v-up', name: 'Upscale v1', at: 9 },
    ], 'v-up');

    it('setClipVersion: unknown shot id → refused loudly, setSegmentVersion NOT called', async () => {
        h.segments = [three()];
        const r = await setClipVersion.run({ segmentId: 'seg-ghost', versionId: 'v-orig' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/seg-ghost/);
        expect(h.setSegmentVersion).not.toHaveBeenCalled();
    });

    it('setClipVersion: calls the badge\'s own setSegmentVersion and says "version 1 of 3"', async () => {
        h.segments = [three()];
        h.setSegmentVersion.mockReturnValue({ ok: true, version: { id: 'v-orig', name: 'Original' } });
        const r = await setClipVersion.run({ segmentId: 'seg-1', versionId: 'v-orig' });
        expect(r.ok).toBe(true);
        expect(h.setSegmentVersion).toHaveBeenCalledWith('seg-1', 'v-orig');
        expect(r.say).toMatch(/Shot A/);
        expect(r.say).toMatch(/version 1 of 3/);
        expect(r.say).toMatch(/Original/);
    });

    it('putClipVersionAbove: unknown shot id → refused loudly, door NOT called', async () => {
        h.segments = [three()];
        const r = await putClipVersionAbove.run({ segmentId: 'seg-ghost', versionId: 'v-grade' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/seg-ghost/);
        expect(h.putSegmentVersionOnTrackAbove).not.toHaveBeenCalled();
    });

    it('putClipVersionAbove: calls the badge\'s own door and says which version went up, shot untouched', async () => {
        h.segments = [three()];
        h.putSegmentVersionOnTrackAbove.mockResolvedValue({ ok: true, trackId: 'track-9' });
        const r = await putClipVersionAbove.run({ segmentId: 'seg-1', versionId: 'v-grade' });
        expect(r.ok).toBe(true);
        expect(h.putSegmentVersionOnTrackAbove).toHaveBeenCalledWith('seg-1', 'v-grade');
        expect(r.say).toMatch(/version 2 of 3/);
        expect(r.say).toMatch(/Grade v1/);
        expect(r.say).toMatch(/unchanged/);
        expect(r.say).not.toMatch(/track-9/); // no internal id in the director's words
    });

    it('listClipVersions numbers each version the same way (oldest = version 1)', async () => {
        h.segments = [three()];
        const r = await listClipVersions.run({ segmentId: 'seg-1' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/version 3 · v-up/);
        expect(r.message).toMatch(/version 1 · v-orig/);
        expect((r.data?.versions as Array<{ id: string; number: number }>).map((v) => [v.id, v.number])).toEqual([['v-up', 3], ['v-grade', 2], ['v-orig', 1]]);
    });
});
