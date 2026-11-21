/* ═══════════════════════════════════════════════════════════════
   TOOLS-H13 — a tool card re-checking a job that is STILL being made
   throws it away. Root cause (see MAP.md Traps): the Studio Bridge route's
   `mode:'poll'` leg answers a still-running job with `{ done: false }`
   (no `pending` field at all). `resumeFinishingTool` only checked
   `result.pending`, so `{done:false}` fell through to
   `filingResultOrPending(result, ...)` as if the job had finished — which
   then wrapped it as a filed-result token with `jobId:''`, OVERWRITING the
   real pollToken/jobId. The job became permanently unresumable (every
   future "Check again" just re-files the same empty `{done:false}` body
   forever) even though the maker was still actually working on it.
   Fix: `resumeFinishingTool` now returns the SAME pending (unchanged token)
   on `result.done !== true`, never calling filing.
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

vi.stubGlobal('FileReader', class {
    onload: (() => void) | null = null;
    result: string | null = null;
    readAsDataURL() { this.result = 'data:video/mp4;base64,AAAA'; this.onload?.(); }
});

import { resumeFinishingTool } from '../lib/studio-bridge/finishing-tool';

const ORIGINAL_PENDING = {
    jobId: '01a1bd2f-real-job',
    resumeToken: 'opaque-real-poll-token',
    message: '"upscale-video" is still being made — it is already submitted and billed. Resume it, don\'t retry.',
};

describe('TOOLS-H13 — resume never throws away a job still being made', () => {
    beforeEach(() => {
        runBridgeJobMock.mockReset();
        pollBridgeJobOnceMock.mockReset();
    });

    it('poll returns {done:false} (no pending field) → keeps the ORIGINAL pending unchanged, filing never called', async () => {
        pollBridgeJobOnceMock.mockResolvedValue({ done: false });

        const result = await resumeFinishingTool(
            { job: 'upscale-video' as never, modelId: 'seedvr2', door: 'fal-seedvr' },
            ORIGINAL_PENDING,
        );

        expect(result.mediaKey).toBeUndefined();
        expect(result.priceQuoted).toBeNull();
        expect(result.pending).toBeTruthy();
        // SAME token, SAME jobId — never replaced, never blanked to ''.
        expect(result.pending!.resumeToken).toBe(ORIGINAL_PENDING.resumeToken);
        expect(result.pending!.jobId).toBe(ORIGINAL_PENDING.jobId);
        expect(result.pending!.message).toBe(ORIGINAL_PENDING.message);
        // The never-finished result must never reach fileFinishingResult/putMediaToBin.
        expect(result.pending!.resumeToken).not.toMatchObject({ __tools_h9_filed_result: true });
    });

    it('poll returns {pending:true, pollToken:"p2"} → still updates to the NEW token (existing behaviour kept)', async () => {
        pollBridgeJobOnceMock.mockResolvedValue({ pending: true, pollToken: 'p2', jobId: 'job2', message: 'still cooking' });

        const result = await resumeFinishingTool(
            { job: 'upscale-video' as never, modelId: 'seedvr2', door: 'fal-seedvr' },
            ORIGINAL_PENDING,
        );

        expect(result.pending).toBeTruthy();
        expect(result.pending!.resumeToken).toBe('p2');
        expect(result.pending!.jobId).toBe('job2');
        expect(result.pending!.message).toBe('still cooking');
    });

    it('poll returns done + a result that fails filing → keeps the jobId (never blanked to \'\')', async () => {
        // done:true but no cdnUrl/outputUrl/url → fileFinishingResult throws → filingResultOrPending
        // must fall back to the caller's own pending.jobId, since this result carries no id either.
        pollBridgeJobOnceMock.mockResolvedValue({ done: true, provider: 'fal-seedvr' });

        const result = await resumeFinishingTool(
            { job: 'upscale-video' as never, modelId: 'seedvr2', door: 'fal-seedvr' },
            ORIGINAL_PENDING,
        );

        expect(result.pending).toBeTruthy();
        expect(result.pending!.jobId).toBe(ORIGINAL_PENDING.jobId);
        expect(result.pending!.jobId).not.toBe('');
    });
});
