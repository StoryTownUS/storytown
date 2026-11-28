/* TOOLS-B1: the Merge card's pure run function + its connect rule. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/compose-merge/merge-clips', () => ({
    mergeClips: vi.fn(),
}));

import { mergeClips } from '@/lib/compose-merge/merge-clips';
import { runMergeCard, sendMergeResultToTimeline, type MergeRunNode, type MergeRunEdge } from '@/components/vpb/ltx/merge-card-run';
import { MERGE_HANDLES, resolveMergeConnection } from '@/components/vpb/muybridge-connect';

const mockMergeClips = mergeClips as unknown as ReturnType<typeof vi.fn>;

function deps(nodes: MergeRunNode[], edges: MergeRunEdge[]) {
    const updates: Array<{ cardId: string; patch: Record<string, unknown> }> = [];
    return {
        getNodes: () => nodes,
        getEdges: () => edges,
        updateCardData: (cardId: string, patch: Record<string, unknown>) => {
            updates.push({ cardId, patch });
        },
        updates,
    };
}

beforeEach(() => {
    mockMergeClips.mockReset();
});

describe('runMergeCard', () => {
    it('calls mergeClips with the Foreground+Background found by node id (no Matte)', async () => {
        mockMergeClips.mockResolvedValue({ mediaKey: 'merge-video:abc', binAssetId: 'bin-1', kind: 'video', size: { width: 10, height: 10 } });
        const nodes: MergeRunNode[] = [
            { id: 'merge-1', data: { settings: { mode: 'screen' } } },
            { id: 'fg-1', data: { mediaKey: 'shot-img:fg' } },
            { id: 'bg-1', data: { mediaKey: 'shot-img:bg' } },
        ];
        const edges: MergeRunEdge[] = [
            { source: 'fg-1', target: 'merge-1', targetHandle: MERGE_HANDLES.fgIn },
            { source: 'bg-1', target: 'merge-1', targetHandle: MERGE_HANDLES.bgIn },
        ];
        const d = deps(nodes, edges);
        const res = await runMergeCard('merge-1', d);

        expect(res).toEqual({ ok: true, mediaKey: 'merge-video:abc', binAssetId: 'bin-1', kind: 'video' });
        expect(mockMergeClips).toHaveBeenCalledTimes(1);
        const call = mockMergeClips.mock.calls[0][0];
        expect(call.foreground).toBe('shot-img:fg');
        expect(call.background).toBe('shot-img:bg');
        expect(call.matte).toBeUndefined();
        expect(call.mode).toBe('screen');
        expect(d.updates.at(-1)).toEqual({ cardId: 'merge-1', patch: { resultMediaKey: 'merge-video:abc', resultKind: 'video', resultRecipe: expect.objectContaining({ foreground: expect.any(String), background: expect.any(String) }), error: undefined } });
    });

    it('identity by id: swapping the order of nodes/edges gives the SAME inputs', async () => {
        mockMergeClips.mockResolvedValue({ mediaKey: 'merge-video:abc', binAssetId: 'bin-1', kind: 'video', size: { width: 10, height: 10 } });
        const nodes: MergeRunNode[] = [
            { id: 'bg-1', data: { mediaKey: 'shot-img:bg' } },
            { id: 'fg-1', data: { mediaKey: 'shot-img:fg' } },
            { id: 'merge-1', data: {} },
        ];
        const edges: MergeRunEdge[] = [
            { source: 'bg-1', target: 'merge-1', targetHandle: MERGE_HANDLES.bgIn },
            { source: 'fg-1', target: 'merge-1', targetHandle: MERGE_HANDLES.fgIn },
        ];
        await runMergeCard('merge-1', deps(nodes, edges));
        const call = mockMergeClips.mock.calls[0][0];
        expect(call.foreground).toBe('shot-img:fg');
        expect(call.background).toBe('shot-img:bg');
    });

    it('missing Background → loud error, mergeClips NOT called', async () => {
        const nodes: MergeRunNode[] = [
            { id: 'merge-1', data: {} },
            { id: 'fg-1', data: { mediaKey: 'shot-img:fg' } },
        ];
        const edges: MergeRunEdge[] = [
            { source: 'fg-1', target: 'merge-1', targetHandle: MERGE_HANDLES.fgIn },
        ];
        const d = deps(nodes, edges);
        const res = await runMergeCard('merge-1', d);

        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.error).toMatch(/needs a background clip/);
        expect(mockMergeClips).not.toHaveBeenCalled();
        expect(d.updates.at(-1)?.patch.error).toMatch(/needs a background clip/);
    });

    it('mergeClips throws → the card holds the error text, no result key', async () => {
        mockMergeClips.mockRejectedValue(new Error('Merge: the matte is 10×10 but the foreground is 20×20.'));
        const nodes: MergeRunNode[] = [
            { id: 'merge-1', data: {} },
            { id: 'fg-1', data: { mediaKey: 'shot-img:fg' } },
            { id: 'bg-1', data: { mediaKey: 'shot-img:bg' } },
        ];
        const edges: MergeRunEdge[] = [
            { source: 'fg-1', target: 'merge-1', targetHandle: MERGE_HANDLES.fgIn },
            { source: 'bg-1', target: 'merge-1', targetHandle: MERGE_HANDLES.bgIn },
        ];
        const d = deps(nodes, edges);
        const res = await runMergeCard('merge-1', d);

        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.error).toBe('Merge: the matte is 10×10 but the foreground is 20×20.');
        const last = d.updates.at(-1);
        expect(last?.patch.error).toBe('Merge: the matte is 10×10 but the foreground is 20×20.');
        expect(last?.patch.resultMediaKey).toBeUndefined();
    });

    it('TOOLS-B1 review fix (hole 1): a shot (segmentNode) with no mediaKey field uses the injected clipKeyOfNode', async () => {
        mockMergeClips.mockResolvedValue({ mediaKey: 'merge-video:abc', binAssetId: 'bin-1', kind: 'video', size: { width: 10, height: 10 } });
        const nodes: MergeRunNode[] = [
            { id: 'merge-1', data: {} },
            { id: 'segment-shot-1', data: {} },           // a shot card: NO mediaKey/croppedMediaKey/videoKey field
            { id: 'bg-1', data: { mediaKey: 'shot-img:bg' } },
        ];
        const edges: MergeRunEdge[] = [
            { source: 'segment-shot-1', target: 'merge-1', targetHandle: MERGE_HANDLES.fgIn },
            { source: 'bg-1', target: 'merge-1', targetHandle: MERGE_HANDLES.bgIn },
        ];
        const d = deps(nodes, edges);
        const clipKeyOfNode = (nodeId: string) => (nodeId === 'segment-shot-1' ? 'clip-vault:shot-1-current' : undefined);
        const res = await runMergeCard('merge-1', { ...d, clipKeyOfNode });

        expect(res.ok).toBe(true);
        const call = mockMergeClips.mock.calls[0][0];
        expect(call.foreground).toBe('clip-vault:shot-1-current');
        expect(call.background).toBe('shot-img:bg');
    });

    it('TOOLS-B1 review fix (hole 1): a blob: key from the resolver is rejected — loud error, mergeClips NOT called', async () => {
        const nodes: MergeRunNode[] = [
            { id: 'merge-1', data: {} },
            { id: 'segment-shot-1', data: {} },
            { id: 'bg-1', data: { mediaKey: 'shot-img:bg' } },
        ];
        const edges: MergeRunEdge[] = [
            { source: 'segment-shot-1', target: 'merge-1', targetHandle: MERGE_HANDLES.fgIn },
            { source: 'bg-1', target: 'merge-1', targetHandle: MERGE_HANDLES.bgIn },
        ];
        const d = deps(nodes, edges);
        const clipKeyOfNode = (nodeId: string) => (nodeId === 'segment-shot-1' ? 'blob:http://localhost/abc' : undefined);
        const res = await runMergeCard('merge-1', { ...d, clipKeyOfNode });

        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.error).toMatch(/needs a foreground clip/);
        expect(mockMergeClips).not.toHaveBeenCalled();
    });

    it("TOOLS-B1 review fix (hole 4): reads an upstream Merge card's resultMediaKey (chaining)", async () => {
        mockMergeClips.mockResolvedValue({ mediaKey: 'merge-video:xyz', binAssetId: 'bin-2', kind: 'video', size: { width: 10, height: 10 } });
        const nodes: MergeRunNode[] = [
            { id: 'merge-2', data: {} },
            { id: 'merge-1', data: { resultMediaKey: 'merge-video:abc' } },  // upstream Merge's OUTPUT
            { id: 'bg-1', data: { mediaKey: 'shot-img:bg' } },
        ];
        const edges: MergeRunEdge[] = [
            { source: 'merge-1', target: 'merge-2', targetHandle: MERGE_HANDLES.fgIn },
            { source: 'bg-1', target: 'merge-2', targetHandle: MERGE_HANDLES.bgIn },
        ];
        const res = await runMergeCard('merge-2', deps(nodes, edges));

        expect(res.ok).toBe(true);
        const call = mockMergeClips.mock.calls[0][0];
        expect(call.foreground).toBe('merge-video:abc');
    });
});

describe('sendMergeResultToTimeline (TOOLS-M1: same door the finishing cards use)', () => {
    const nodes: MergeRunNode[] = [
        { id: 'segment-S1', data: {} } as MergeRunNode & { type?: string },
        { id: 'fg-shot', data: {} },
        { id: 'bg-plate', data: { mediaKey: 'vault:plate' } },
        { id: 'merge-1', data: { resultMediaKey: 'vault:merged' } },
    ];
    // segmentNode type needed for findSourceSegmentId to recognize the shot.
    (nodes[0] as unknown as { type: string }).type = 'segmentNode';
    const edges: MergeRunEdge[] = [
        { source: 'segment-S1', target: 'merge-1', targetHandle: MERGE_HANDLES.fgIn },
        { source: 'bg-plate', target: 'merge-1', targetHandle: MERGE_HANDLES.bgIn },
    ];

    function harness(ns: MergeRunNode[], es: MergeRunEdge[]) {
        const updates: Array<{ cardId: string; patch: Record<string, unknown> }> = [];
        const add = vi.fn().mockResolvedValue({ ok: true });
        const deps = {
            getNodes: () => ns,
            getEdges: () => es,
            updateCardData: (cardId: string, patch: Record<string, unknown>) => { updates.push({ cardId, patch }); },
            addSegmentVersion: add,
        };
        return { deps, updates, add };
    }

    it('a Merge card with a result → addSegmentVersion called on the Foreground\'s (base/A) shot', async () => {
        const { deps, add } = harness(nodes, edges);
        const r = await sendMergeResultToTimeline('merge-1', deps);
        expect(r).toEqual({ ok: true, segmentId: 'S1' });
        expect(add).toHaveBeenCalledWith('S1', { mediaKey: 'vault:merged', name: 'Merge', madeBy: 'Merge' });
    });

    it('no result yet → refused, addSegmentVersion NOT called', async () => {
        const { deps, add, updates } = harness([{ ...nodes[0] } as MergeRunNode, { ...nodes[1] }, { ...nodes[2] }, { id: 'merge-1', data: {} }], edges);
        const r = await sendMergeResultToTimeline('merge-1', deps);
        expect(r).toMatchObject({ ok: false, error: 'Merge: nothing made yet — press Make it first.' });
        expect(add).not.toHaveBeenCalled();
        expect(updates[0]).toMatchObject({ cardId: 'merge-1', patch: { error: 'Merge: nothing made yet — press Make it first.' } });
    });

    it('no shot wired upstream → refused, addSegmentVersion NOT called', async () => {
        const { deps, add } = harness([{ id: 'merge-1', data: { resultMediaKey: 'vault:merged' } }], []);
        const r = await sendMergeResultToTimeline('merge-1', deps);
        expect(r.ok).toBe(false);
        expect(add).not.toHaveBeenCalled();
    });

    it('a failure from addSegmentVersion → ok:false with that error text, never green', async () => {
        const { deps } = harness(nodes, edges);
        deps.addSegmentVersion.mockResolvedValue({ ok: false, error: 'the clip is no longer on the timeline' });
        const r = await sendMergeResultToTimeline('merge-1', deps);
        expect(r).toMatchObject({ ok: false, error: 'Merge: the clip is no longer on the timeline' });
    });
});

describe('resolveMergeConnection (the Merge card connect rule)', () => {
    it('a picture card into the Matte port is allowed', () => {
        const res = resolveMergeConnection({
            sourceNodeId: 'pic-1',
            targetNodeId: 'merge-1',
            sourceKind: 'picture',
            targetHandle: MERGE_HANDLES.matteIn,
        });
        expect(res.ok).toBe(true);
    });

    it('a shot (video) card into the Foreground port is allowed', () => {
        const res = resolveMergeConnection({
            sourceNodeId: 'shot-1',
            targetNodeId: 'merge-1',
            sourceKind: 'shot',
            targetHandle: MERGE_HANDLES.fgIn,
        });
        expect(res.ok).toBe(true);
    });

    it('a Merge output into its own input is refused', () => {
        const res = resolveMergeConnection({
            sourceNodeId: 'merge-1',
            targetNodeId: 'merge-1',
            sourceKind: 'merge',
            targetHandle: MERGE_HANDLES.fgIn,
        });
        expect(res.ok).toBe(false);
    });

    it("TOOLS-B1 review fix (hole 4): a Merge card's output into ANOTHER Merge card's Background is allowed (chaining)", () => {
        const res = resolveMergeConnection({
            sourceNodeId: 'merge-1',
            targetNodeId: 'merge-2',
            sourceKind: 'merge',
            targetHandle: MERGE_HANDLES.bgIn,
        });
        expect(res.ok).toBe(true);
    });

    it('a prompt card into the Background port is refused', () => {
        const res = resolveMergeConnection({
            sourceNodeId: 'prompt-1',
            targetNodeId: 'merge-1',
            sourceKind: 'prompt',
            targetHandle: MERGE_HANDLES.bgIn,
        });
        expect(res.ok).toBe(false);
    });
});
