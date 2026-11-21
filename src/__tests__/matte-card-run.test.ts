/* TOOLS-B2: the Matte card's pure run function + its connect rule. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/studio-bridge/finishing-tool', () => ({
    runFinishingTool: vi.fn(),
    resumeFinishingTool: vi.fn(),
    FinishingJobLinkLostError: class extends Error {},
    FinishingToolBugError: class extends Error {},
}));

import { runFinishingTool, resumeFinishingTool } from '@/lib/studio-bridge/finishing-tool';
import { BridgeJobFailedError } from '@/lib/studio-bridge/run-bridge-job';
import { runMatteCard, resumeMatteCard, shouldPollMatte, type MatteRunNode, type MatteRunEdge } from '@/components/vpb/ltx/matte-card-run';
import { MATTE_HANDLES, MERGE_HANDLES, resolveMergeConnection } from '@/components/vpb/muybridge-connect';

const mockRun = runFinishingTool as unknown as ReturnType<typeof vi.fn>;
const mockResume = resumeFinishingTool as unknown as ReturnType<typeof vi.fn>;

function deps(nodes: MatteRunNode[], edges: MatteRunEdge[]) {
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

const ENGINE = { manifestId: 'fal-bria-video-matte', modelId: 'bria/video-matte' };

beforeEach(() => {
    mockRun.mockReset();
    mockResume.mockReset();
});

describe('runMatteCard', () => {
    it("calls runFinishingTool once with job 'video-matte', the picked door+modelId, and the wired clip's mediaKey (found by edge, not array position)", async () => {
        mockRun.mockResolvedValue({ mediaKey: 'finishing:video-matte:1', priceQuoted: 0.1 });
        const nodes: MatteRunNode[] = [
            { id: 'matte-1', data: { engine: ENGINE } },
            { id: 'clip-decoy', data: { mediaKey: 'shot-img:decoy' } },  // a second clip NOT wired in
            { id: 'clip-wired', data: { mediaKey: 'shot-img:wired' } },
        ];
        const edges: MatteRunEdge[] = [
            { source: 'clip-wired', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn },
        ];
        const d = deps(nodes, edges);
        const res = await runMatteCard('matte-1', d);

        expect(res).toEqual({ ok: true, mediaKey: 'finishing:video-matte:1' });
        expect(mockRun).toHaveBeenCalledTimes(1);
        expect(mockRun).toHaveBeenCalledWith(expect.objectContaining({
            job: 'video-matte',
            door: ENGINE.manifestId,
            modelId: ENGINE.modelId,
            inputMediaKey: 'shot-img:wired',
        }));
        expect(d.updates.at(-1)?.patch.resultMediaKey).toBe('finishing:video-matte:1');
        expect((d.updates.at(-1)?.patch.versions as unknown[]).length).toBe(1);
    });

    it('no input wired → loud error "connect a clip first" — no call made', async () => {
        const nodes: MatteRunNode[] = [{ id: 'matte-1', data: { engine: ENGINE } }];
        const d = deps(nodes, []);
        const res = await runMatteCard('matte-1', d);

        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.error).toMatch(/connect a clip first/);
        expect(mockRun).not.toHaveBeenCalled();
    });

    it('no engine picked → loud error, no call made', async () => {
        const nodes: MatteRunNode[] = [
            { id: 'matte-1', data: {} },
            { id: 'clip-1', data: { mediaKey: 'shot-img:a' } },
        ];
        const edges: MatteRunEdge[] = [{ source: 'clip-1', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn }];
        const res = await runMatteCard('matte-1', deps(nodes, edges));

        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.error).toMatch(/pick an engine/);
        expect(mockRun).not.toHaveBeenCalled();
    });

    it('door throws → result is an error carrying that text, no version added', async () => {
        mockRun.mockRejectedValue(new Error('fal.ai says: the source clip is too large.'));
        const nodes: MatteRunNode[] = [
            { id: 'matte-1', data: { engine: ENGINE } },
            { id: 'clip-1', data: { mediaKey: 'shot-img:a' } },
        ];
        const edges: MatteRunEdge[] = [{ source: 'clip-1', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn }];
        const d = deps(nodes, edges);
        const res = await runMatteCard('matte-1', d);

        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.error).toBe('fal.ai says: the source clip is too large.');
        const last = d.updates.at(-1);
        expect(last?.patch.error).toBe('fal.ai says: the source clip is too large.');
        expect(last?.patch.resultMediaKey).toBeUndefined();
    });

    it('door returns pending → card stores jobId+resumeToken, no version added, no second call', async () => {
        mockRun.mockResolvedValue({ priceQuoted: null, pending: { jobId: 'job-1', resumeToken: 'tok-1', message: 'still being made' } });
        const nodes: MatteRunNode[] = [
            { id: 'matte-1', data: { engine: ENGINE } },
            { id: 'clip-1', data: { mediaKey: 'shot-img:a' } },
        ];
        const edges: MatteRunEdge[] = [{ source: 'clip-1', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn }];
        const d = deps(nodes, edges);
        const res = await runMatteCard('matte-1', d);

        expect(res).toEqual({ ok: 'pending' });
        expect(mockRun).toHaveBeenCalledTimes(1);
        const last = d.updates.at(-1);
        expect(last?.patch.pending).toEqual({ jobId: 'job-1', resumeToken: 'tok-1', message: 'still being made' });
        expect(last?.patch.versions).toBeUndefined();
        expect(last?.patch.resultMediaKey).toBeUndefined();
    });

    it('second run adds a SECOND version; the first version is untouched (versions by id)', async () => {
        mockRun.mockResolvedValue({ mediaKey: 'finishing:video-matte:2', priceQuoted: 0.1 });
        const existingVersion = { id: 'matte-v-1', mediaKey: 'finishing:video-matte:1', at: 1 };
        const nodes: MatteRunNode[] = [
            { id: 'matte-1', data: { engine: ENGINE, versions: [existingVersion] } },
            { id: 'clip-1', data: { mediaKey: 'shot-img:a' } },
        ];
        const edges: MatteRunEdge[] = [{ source: 'clip-1', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn }];
        const d = deps(nodes, edges);
        const res = await runMatteCard('matte-1', d);

        expect(res).toEqual({ ok: true, mediaKey: 'finishing:video-matte:2' });
        const versions = d.updates.at(-1)?.patch.versions as Array<{ id: string; mediaKey: string }>;
        expect(versions).toHaveLength(2);
        expect(versions[0]).toEqual(existingVersion);
        expect(versions[1].mediaKey).toBe('finishing:video-matte:2');
    });
});

describe('resumeMatteCard — a PAID matte job must never be thrown away (review fix)', () => {
    it("resumeFinishingTool throws → card KEEPS the SAME pending {jobId,resumeToken}, error is set, no version added", async () => {
        mockResume.mockRejectedValue(new Error('network blip'));
        const pending = { jobId: 'job-1', resumeToken: 'tok-1', message: 'still being made' };
        const nodes: MatteRunNode[] = [{ id: 'matte-1', data: { engine: ENGINE, pending } }];
        const d = deps(nodes, []);
        const res = await resumeMatteCard('matte-1', d);

        expect(res.ok).toBe(false);
        const last = d.updates.at(-1);
        expect(last?.patch.pending).toEqual(pending);
        if (!res.ok) expect(res.error).toMatch(/couldn't check the job just now \(network blip\)/);
        expect(last?.patch.error).toMatch(/couldn't check the job just now \(network blip\)/);
        expect(last?.patch.versions).toBeUndefined();
        expect(last?.patch.resultMediaKey).toBeUndefined();
    });

    it('TOOLS-B2 fix 2: resumeFinishingTool throws BridgeJobFailedError → pending CLEARED, error names the maker + reason, no version added', async () => {
        mockResume.mockRejectedValue(new BridgeJobFailedError('the source clip could not be decoded', 'job-9'));
        const pending = { jobId: 'job-1', resumeToken: 'tok-1', message: 'still being made' };
        const nodes: MatteRunNode[] = [{ id: 'matte-1', data: { engine: ENGINE, pending } }];
        const d = deps(nodes, []);
        const res = await resumeMatteCard('matte-1', d);

        expect(res.ok).toBe(false);
        const last = d.updates.at(-1);
        expect(last?.patch.pending).toBeUndefined();
        if (!res.ok) {
            expect(res.error).toMatch(/^Matte: .+ says the job failed: the source clip could not be decoded\. Nothing was made; you can press Make it again\.$/);
        }
        expect(last?.patch.error).toBe(res.ok ? undefined : res.error);
        expect(last?.patch.versions).toBeUndefined();
        expect(last?.patch.resultMediaKey).toBeUndefined();
    });

    it('still pending → second resume call uses the REFRESHED resumeToken returned by the first', async () => {
        mockResume.mockResolvedValueOnce({ pending: { jobId: 'job-1', resumeToken: 'tok-2', message: 'still cooking' } });
        mockResume.mockResolvedValueOnce({ pending: { jobId: 'job-1', resumeToken: 'tok-3', message: 'still cooking' } });
        const card: MatteRunNode = { id: 'matte-1', data: { engine: ENGINE, pending: { jobId: 'job-1', resumeToken: 'tok-1' } } };
        const nodes: MatteRunNode[] = [card];
        const d = deps(nodes, []);

        const res1 = await resumeMatteCard('matte-1', d);
        expect(res1).toEqual({ ok: 'pending' });
        // Simulate `updateNodeData`'s real merge landing on the node before the next resume.
        card.data = { ...card.data, ...d.updates.at(-1)!.patch };

        const res2 = await resumeMatteCard('matte-1', d);
        expect(res2).toEqual({ ok: 'pending' });

        expect(mockResume).toHaveBeenCalledTimes(2);
        expect(mockResume.mock.calls[1][1]).toEqual({ jobId: 'job-1', resumeToken: 'tok-2', message: 'still cooking' });
    });
});

describe('runMatteCard sends the REAL source facts to route() via runFinishingTool (t_cb54e38a)', () => {
    it('clipFactsOfKey resolves real facts -> settings carry sourceWidth/sourceHeight/sourceFps/durationSec', async () => {
        mockRun.mockResolvedValue({ mediaKey: 'finishing:video-matte:3', priceQuoted: 0.1 });
        const nodes: MatteRunNode[] = [
            { id: 'matte-1', data: { engine: ENGINE } },
            { id: 'clip-1', data: { mediaKey: 'shot-img:a' } },
        ];
        const edges: MatteRunEdge[] = [{ source: 'clip-1', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn }];
        const d = {
            ...deps(nodes, edges),
            clipFactsOfKey: (key: string) => {
                expect(key).toBe('shot-img:a');
                return { width: 1920, height: 1080, fps: 30, duration: 4 };
            },
        };
        await runMatteCard('matte-1', d);

        expect(mockRun).toHaveBeenCalledWith(expect.objectContaining({
            settings: expect.objectContaining({ sourceWidth: 1920, sourceHeight: 1080, sourceFps: 30, durationSec: 4 }),
        }));
    });

    it('facts cannot be read -> no fake number is sent (settings carry none of the source* fields)', async () => {
        mockRun.mockResolvedValue({ mediaKey: 'finishing:video-matte:4', priceQuoted: 0.1 });
        const nodes: MatteRunNode[] = [
            { id: 'matte-1', data: { engine: ENGINE } },
            { id: 'clip-1', data: { mediaKey: 'shot-img:a' } },
        ];
        const edges: MatteRunEdge[] = [{ source: 'clip-1', target: 'matte-1', targetHandle: MATTE_HANDLES.clipIn }];
        const d = { ...deps(nodes, edges), clipFactsOfKey: () => ({}) };
        await runMatteCard('matte-1', d);

        const settings = mockRun.mock.calls[0][0].settings;
        expect(settings.sourceWidth).toBeUndefined();
        expect(settings.sourceHeight).toBeUndefined();
        expect(settings.sourceFps).toBeUndefined();
        expect(settings.durationSec).toBeUndefined();
    });
});

describe('shouldPollMatte', () => {
    it('true only while pending AND no poll already in flight', () => {
        expect(shouldPollMatte({ pending: { jobId: 'j' } }, false)).toBe(true);
        expect(shouldPollMatte({ pending: { jobId: 'j' } }, true)).toBe(false);
        expect(shouldPollMatte({ pending: undefined }, false)).toBe(false);
        expect(shouldPollMatte(undefined, false)).toBe(false);
    });
});

describe('resolveMergeConnection: the Matte card feeding Merge', () => {
    it("a Matte card's output into Merge's Matte handle is allowed and is the chalk matte cable", () => {
        const res = resolveMergeConnection({
            sourceNodeId: 'matte-1',
            targetNodeId: 'merge-1',
            sourceKind: 'matte',
            targetHandle: MERGE_HANDLES.matteIn,
        });
        expect(res.ok).toBe(true);
        if (res.ok) expect(res.sourceHandle).toBe(MATTE_HANDLES.matteOut);
    });

    it("a Matte card's output into Merge's Foreground port is refused — a matte only feeds the Matte port", () => {
        const res = resolveMergeConnection({
            sourceNodeId: 'matte-1',
            targetNodeId: 'merge-1',
            sourceKind: 'matte',
            targetHandle: MERGE_HANDLES.fgIn,
        });
        expect(res.ok).toBe(false);
    });
});
