/* TOOLS-B4 — finishing cards: the pure pieces (table, sizes, connect rule, run + send). */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/studio-bridge/finishing-tool', () => ({
    runFinishingTool: vi.fn(),
    resumeFinishingTool: vi.fn(),
    FinishingJobLinkLostError: class extends Error {},
    FinishingToolBugError: class extends Error {},
}));
import { runFinishingTool as runFinishingToolMocked } from '@/lib/studio-bridge/finishing-tool';
const runFinishingTool = runFinishingToolMocked as unknown as ReturnType<typeof vi.fn>;

import { FINISHING_CARDS, FINISHING_NODE_TYPES, finishingSizes, finishingSpecForNodeType } from '@/components/vpb/finishing-cards';
import { TOOL_CARD_TYPES } from '@/components/vpb/tool-card-data-write';
import { FINISH_HANDLES, MERGE_HANDLES, nodeKindFromType, resolveFinishConnection, resolveMergeConnection } from '@/components/vpb/muybridge-connect';
import {
    runFinishingCard, sendFinishingCardToTimeline, findSourceSegmentId,
    type FinishingRunNode, type FinishingRunEdge,
} from '@/components/vpb/ltx/finishing-card-run';

beforeEach(() => { vi.clearAllMocks(); });

describe('finishing-cards table', () => {
    it('every finishing node type is in TOOL_CARD_TYPES (or the card freezes on the canvas)', () => {
        for (const t of FINISHING_NODE_TYPES) expect(TOOL_CARD_TYPES.has(t), t).toBe(true);
    });
    it('jobs are the grid jobs; rows follow the owner spec', () => {
        expect(FINISHING_CARDS.refine).toMatchObject({ job: 'refine', strength: true, size: true, prompt: true });
        expect(FINISHING_CARDS.upscale).toMatchObject({ job: 'upscale-video', strength: false, size: true, prompt: false });
        expect(FINISHING_CARDS.decompress).toMatchObject({ job: 'decompress', strength: true, size: false, prompt: false });
        expect(finishingSpecForNodeType('upscaleNode')?.kind).toBe('upscale');
    });
    it('Size is real pixels for the project shape, biggest first, even numbers', () => {
        expect(finishingSizes('16:9').map(s => s.label)).toEqual(['3840 × 2160', '2560 × 1440', '1920 × 1080']);
        expect(finishingSizes('9:16')[0].label).toBe('2160 × 3840');
        expect(finishingSizes('2.39:1')[0]).toMatchObject({ h: 2160 });
        expect(finishingSizes('2.39:1')[0].w % 2).toBe(0);
        expect(finishingSizes(undefined)[0].label).toBe('3840 × 2160');
    });
});

describe('finishing ports', () => {
    it('one clip in takes a shot / picture / another tool card clip; refuses a matte and itself', () => {
        expect(nodeKindFromType('refineNode')).toBe('finishing');
        const base = { targetNodeId: 'refine-1', targetHandle: FINISH_HANDLES.clipIn };
        expect(resolveFinishConnection({ ...base, sourceNodeId: 'segment-a', sourceKind: 'shot' }).ok).toBe(true);
        expect(resolveFinishConnection({ ...base, sourceNodeId: 'merge-1', sourceKind: 'merge' }).ok).toBe(true);
        expect(resolveFinishConnection({ ...base, sourceNodeId: 'up-1', sourceKind: 'finishing' }).ok).toBe(true);
        expect(resolveFinishConnection({ ...base, sourceNodeId: 'matte-1', sourceKind: 'matte' }).ok).toBe(false);
        expect(resolveFinishConnection({ ...base, sourceNodeId: 'refine-1', sourceKind: 'finishing' }).ok).toBe(false);
        expect(resolveFinishConnection({ ...base, targetHandle: 'in', sourceNodeId: 'segment-a', sourceKind: 'shot' }).ok).toBe(false);
    });
    it('a finishing card output feeds Merge Foreground', () => {
        expect(resolveMergeConnection({ sourceNodeId: 'refine-1', targetNodeId: 'merge-1', sourceKind: 'finishing', targetHandle: MERGE_HANDLES.fgIn }).ok).toBe(true);
    });
});

function harness(nodes: FinishingRunNode[], edges: FinishingRunEdge[]) {
    const patches: Array<[string, Record<string, unknown>]> = [];
    return {
        patches,
        deps: {
            getNodes: () => nodes,
            getEdges: () => edges,
            updateCardData: (id: string, p: Record<string, unknown>) => {
                patches.push([id, p]);
                const n = nodes.find(x => x.id === id);
                if (n) n.data = { ...(n.data ?? {}), ...p };
            },
        },
    };
}

describe('runFinishingCard', () => {
    const spec = FINISHING_CARDS.refine;
    it('nothing wired → loud error on the card, no engine call', async () => {
        const { deps, patches } = harness([{ id: 'refine-1', type: 'refineNode', data: { engine: { manifestId: 'fal', modelId: 'x' } } }], []);
        const r = await runFinishingCard(spec, 'refine-1', deps);
        expect(r).toEqual({ ok: false, error: 'Refine Details: connect a clip first.' });
        expect(patches[0][1].error).toBe('Refine Details: connect a clip first.');
        expect(runFinishingTool).not.toHaveBeenCalled();
    });
    it('no engine picked → says so', async () => {
        const { deps } = harness([
            { id: 'clip', type: 'importNode', data: { mediaKey: 'vault:abc' } },
            { id: 'refine-1', type: 'refineNode', data: {} },
        ], [{ source: 'clip', target: 'refine-1', targetHandle: FINISH_HANDLES.clipIn }]);
        expect((await runFinishingCard(spec, 'refine-1', deps)).ok).toBe(false);
    });
    it('a blob: input is never trusted as durable', async () => {
        const { deps } = harness([
            { id: 'clip', data: { mediaKey: 'blob:http://x/1' } },
            { id: 'refine-1', type: 'refineNode', data: { engine: { manifestId: 'fal', modelId: 'x' } } },
        ], [{ source: 'clip', target: 'refine-1', targetHandle: FINISH_HANDLES.clipIn }]);
        expect(await runFinishingCard(spec, 'refine-1', deps)).toMatchObject({ ok: false, error: 'Refine Details: connect a clip first.' });
    });
    it('runs the EXACT picked engine with the shown size + settings; result MediaKey → preview + a version', async () => {
        runFinishingTool.mockResolvedValue({ mediaKey: 'vault:out1' });
        const nodes: FinishingRunNode[] = [
            { id: 'clip', data: { mediaKey: 'vault:in' } },
            { id: 'refine-1', type: 'refineNode', data: { engine: { manifestId: 'fal', modelId: 'topaz' }, settings: { prompt: 'grain' } } },
        ];
        const { deps } = harness(nodes, [{ source: 'clip', target: 'refine-1', targetHandle: FINISH_HANDLES.clipIn }]);
        const r = await runFinishingCard(spec, 'refine-1', deps, { width: 3840, height: 2160 });
        expect(r).toMatchObject({ ok: true, mediaKey: 'vault:out1', promise: { w: 3840, h: 2160 } });
        expect(runFinishingTool).toHaveBeenCalledWith(expect.objectContaining({ job: 'refine', door: 'fal', modelId: 'topaz', inputMediaKey: 'vault:in', settings: { width: 3840, height: 2160, prompt: 'grain' } }));
        // TOOLS-H12b: runFinishingCard always wires an onPending hook so a submitted job's
        // pending state is saved the instant it is sent, not only when the call returns.
        expect(typeof (runFinishingTool as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0].onPending).toBe('function');
        expect(nodes[1].data!.resultMediaKey).toBe('vault:out1');
        expect((nodes[1].data!.versions as unknown[]).length).toBe(1);
    });
    it('pending → stored, no version added', async () => {
        runFinishingTool.mockResolvedValue({ pending: { requestId: 'r1', message: 'queued' } });
        const nodes: FinishingRunNode[] = [
            { id: 'clip', data: { mediaKey: 'vault:in' } },
            { id: 'refine-1', type: 'refineNode', data: { engine: { manifestId: 'fal', modelId: 'topaz' } } },
        ];
        const { deps } = harness(nodes, [{ source: 'clip', target: 'refine-1', targetHandle: FINISH_HANDLES.clipIn }]);
        expect(await runFinishingCard(spec, 'refine-1', deps)).toEqual({ ok: 'pending' });
        expect(nodes[1].data!.pending).toBeTruthy();
        expect(nodes[1].data!.versions).toBeUndefined();
    });
    it('engine error → loud on the card', async () => {
        runFinishingTool.mockRejectedValue(new Error('the GPU is not connected'));
        const { deps } = harness([
            { id: 'clip', data: { mediaKey: 'vault:in' } },
            { id: 'refine-1', type: 'refineNode', data: { engine: { manifestId: 'comfy', modelId: 's' } } },
        ], [{ source: 'clip', target: 'refine-1', targetHandle: FINISH_HANDLES.clipIn }]);
        expect(await runFinishingCard(spec, 'refine-1', deps)).toEqual({ ok: false, error: 'Refine Details: the GPU is not connected' });
    });
});

describe('Send to timeline (TOOLS-A: new version on the SOURCE shot segment)', () => {
    const spec = FINISHING_CARDS.upscale;
    // shot → matte → merge(fg) → upscale ; plate → merge(bg)
    const nodes: FinishingRunNode[] = [
        { id: 'segment-S1', type: 'segmentNode', data: {} },
        { id: 'segment-PLATE', type: 'segmentNode', data: {} },
        { id: 'matte-1', type: 'matteNode', data: {} },
        { id: 'merge-1', type: 'mergeNode', data: {} },
        { id: 'upscale-1', type: 'upscaleNode', data: { resultMediaKey: 'vault:up2', versions: [{ id: 'a', mediaKey: 'vault:up1', at: 1 }, { id: 'b', mediaKey: 'vault:up2', at: 2 }] } },
    ];
    const edges: FinishingRunEdge[] = [
        { source: 'segment-PLATE', target: 'merge-1', targetHandle: MERGE_HANDLES.bgIn },
        { source: 'segment-S1', target: 'matte-1', targetHandle: 'matte-clip-in' },
        { source: 'matte-1', target: 'merge-1', targetHandle: MERGE_HANDLES.fgIn },
        { source: 'merge-1', target: 'upscale-1', targetHandle: FINISH_HANDLES.clipIn },
    ];
    it('walks upstream by id through Merge FOREGROUND to the shot', () => {
        expect(findSourceSegmentId(nodes, edges, 'upscale-1')).toBe('S1');
    });
    it('adds a new version on that segment, named after the card + version', async () => {
        const add = vi.fn().mockResolvedValue({ ok: true });
        const { deps } = harness(nodes.map(n => ({ ...n })), edges);
        const r = await sendFinishingCardToTimeline(spec, 'upscale-1', { ...deps, addSegmentVersion: add });
        expect(r).toEqual({ ok: true, segmentId: 'S1' });
        expect(add).toHaveBeenCalledWith('S1', { mediaKey: 'vault:up2', name: 'Upscale v2', madeBy: 'Upscale' });
    });
    it('nothing made yet / no shot upstream → loud error, no write', async () => {
        const add = vi.fn();
        const a = harness([{ id: 'upscale-1', type: 'upscaleNode', data: {} }], []);
        expect(await sendFinishingCardToTimeline(spec, 'upscale-1', { ...a.deps, addSegmentVersion: add })).toMatchObject({ ok: false, error: 'Upscale: nothing made yet — press Make it first.' });
        const b = harness([{ id: 'clip', data: { mediaKey: 'vault:in' } }, { id: 'upscale-1', type: 'upscaleNode', data: { resultMediaKey: 'vault:u' } }],
            [{ source: 'clip', target: 'upscale-1', targetHandle: FINISH_HANDLES.clipIn }]);
        expect((await sendFinishingCardToTimeline(spec, 'upscale-1', { ...b.deps, addSegmentVersion: add })).ok).toBe(false);
        expect(add).not.toHaveBeenCalled();
    });
});
