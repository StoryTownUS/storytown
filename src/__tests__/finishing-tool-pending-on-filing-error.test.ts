/* ═══════════════════════════════════════════════════════════════
   TOOLS-H9 Job 2 — "finished job never lands, then forgotten → second
   paid run". Root cause (see MAP.md Traps): `runFinishingTool`'s own
   `return fileFinishingResult(result, args, cell);` (the DONE branch) was
   NOT wrapped in try/catch, unlike `resumeFinishingTool`'s caller
   (`resumeFinishingCard`), whose catch already keeps `pending`. A filing
   failure (missing cdnUrl, download blip, putMediaToBin failure) on the
   FIRST run therefore threw straight out of `runFinishingTool`, past
   `runFinishingCard`'s catch (finishing-card-run.ts), which has no
   `pending` to preserve — the card lost the job entirely even though fal
   had already billed it, and the next "Make it again" submitted a SECOND
   paid job. Fix: catch the filing throw INSIDE `runFinishingTool`/
   `resumeFinishingTool` and return `{pending}` instead, carrying the
   already-finished provider result so "Check again" retries ONLY the
   filing step (no second provider call, no second bill).
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/studio-bridge/key-access', () => ({ runGate: () => ({ allowed: true }) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => ({ browserTruthContextNow: async () => ({}) }));
vi.mock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x'], { type: 'video/mp4' }) }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fake' }) }));
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: async () => {} }));

const { runBridgeJobMock, pollBridgeJobOnceMock } = vi.hoisted(() => ({
    runBridgeJobMock: vi.fn(),
    pollBridgeJobOnceMock: vi.fn(),
}));
vi.mock('@/lib/studio-bridge/run-bridge-job', () => ({
    runBridgeJob: runBridgeJobMock,
    pollBridgeJobOnce: pollBridgeJobOnceMock,
    BridgeJobFailedError: class BridgeJobFailedError extends Error {},
}));

vi.mock('@/lib/studio-bridge/grid', () => ({
    gridCellByMenuId: (menuId: string) => {
        if (menuId !== 'fal-seedvr|seedvr2') return undefined;
        return {
            door: { manifestId: 'fal-seedvr', doorName: 'SeedVR2', doorModelId: 'seedvr2' },
            doorModelId: 'seedvr2',
            jobs: ['upscale-video'],
            abilities: ['upscale-video'],
            price: 0.25,
        };
    },
}));
vi.mock('@/lib/studio-bridge/registry', () => ({ getProviderById: () => ({ capabilities: ['video-to-video'] }) }));

// FileReader isn't in the vitest node env by default — stub blobToDataUrl's dependency.
vi.stubGlobal('FileReader', class {
    onload: (() => void) | null = null;
    result: string | null = null;
    readAsDataURL() { this.result = 'data:video/mp4;base64,AAAA'; this.onload?.(); }
});

import { runFinishingTool, resumeFinishingTool } from '../lib/studio-bridge/finishing-tool';

describe('TOOLS-H9 Job 2 — a filing failure never forgets a billed job', () => {
    beforeEach(() => {
        runBridgeJobMock.mockReset();
        pollBridgeJobOnceMock.mockReset();
    });

    it('runFinishingTool: inline poll returns done but filing throws (no cdnUrl) → stays pending, never throws', async () => {
        // fal's own queue.result() landed with no usable URL — the "returned no output" case.
        runBridgeJobMock.mockResolvedValue({ done: true, provider: 'fal-seedvr', generationId: '01a1bcce-second-job', cost: 0.25 });

        const result = await runFinishingTool({
            job: 'upscale-video' as never,
            modelId: 'seedvr2',
            door: 'fal-seedvr',
            inputMediaKey: 'media:source-clip',
        });

        expect(result.mediaKey).toBeUndefined();
        expect(result.pending).toBeTruthy();
        expect(result.pending!.message).toMatch(/still saved, press Check again/);
        expect(result.pending!.jobId).toBe('01a1bcce-second-job');
    });

    it('runFinishingTool: filing throws on a download failure → ALSO stays pending (not just missing cdnUrl)', async () => {
        runBridgeJobMock.mockResolvedValue({ done: true, provider: 'fal-seedvr', cdnUrl: 'https://v3b.fal.media/files/abc.mp4', generationId: 'reqX' });
        const realFetch = globalThis.fetch;
        globalThis.fetch = vi.fn(async () => ({ ok: false, status: 500 })) as never;
        try {
            const result = await runFinishingTool({
                job: 'upscale-video' as never, modelId: 'seedvr2', door: 'fal-seedvr', inputMediaKey: 'media:source-clip',
            });
            expect(result.pending).toBeTruthy();
            expect(result.pending!.message).toMatch(/still saved, press Check again/);
        } finally {
            globalThis.fetch = realFetch;
        }
    });

    it('resumeFinishingTool: resumed poll returns done but filing throws → stays pending (same contract)', async () => {
        pollBridgeJobOnceMock.mockResolvedValue({ done: true, provider: 'fal-seedvr', generationId: 'reqY' });

        const result = await resumeFinishingTool(
            { job: 'upscale-video' as never, modelId: 'seedvr2', door: 'fal-seedvr' },
            { jobId: 'reqY', resumeToken: 'opaque-token', message: 'still being made' },
        );

        expect(result.mediaKey).toBeUndefined();
        expect(result.pending).toBeTruthy();
        expect(result.pending!.message).toMatch(/still saved, press Check again/);
    });

    it('a second "Check again" after a filing-pending result retries ONLY filing, never calls runBridgeJob/pollBridgeJobOnce again for the provider', async () => {
        runBridgeJobMock.mockResolvedValue({ done: true, provider: 'fal-seedvr', generationId: 'reqZ' }); // no cdnUrl → filing fails
        const first = await runFinishingTool({ job: 'upscale-video' as never, modelId: 'seedvr2', door: 'fal-seedvr', inputMediaKey: 'media:source-clip' });
        expect(first.pending).toBeTruthy();

        // "Check again" — this must NOT call pollBridgeJobOnce again (no second provider check,
        // let alone a second paid submit): the result we already have is replayed into filing.
        const second = await resumeFinishingTool(
            { job: 'upscale-video' as never, modelId: 'seedvr2', door: 'fal-seedvr' },
            first.pending!,
        );
        expect(second.pending).toBeTruthy(); // still no cdnUrl, still can't file — but still never thrown/forgotten
        expect(pollBridgeJobOnceMock).not.toHaveBeenCalled();
    });
});
