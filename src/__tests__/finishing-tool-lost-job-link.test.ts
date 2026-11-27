/* ═══════════════════════════════════════════════════════════════
   TOOLS-H14 — a card whose job link was ALREADY lost by the old bug (before
   TOOLS-H13) says so plainly, instead of an endless "Check again".
   Before H13, a re-check of a still-running job saved a "filed result" token
   wrapping `{done:false}` with jobId ''. H13 stops NEW damage, but cards
   ALREADY holding that broken token must be detected and cleared — the real
   provider job id is gone, so "Check again" can never work.
   Fix: `resumeFinishingTool` detects the broken filed-result token (not done,
   or no output AND no jobId anywhere) BEFORE calling filing, and throws
   `FinishingJobLinkLostError` with a plain line instead. The defensive
   `done:false` throw inside `filingResultOrPending` is tagged
   `FinishingToolBugError` so a caller never shows its code words on screen.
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

import { resumeFinishingTool, FinishingJobLinkLostError, FinishingToolBugError } from '../lib/studio-bridge/finishing-tool';

const CALL = { job: 'upscale-video' as never, modelId: 'seedvr2', door: 'fal-seedvr' };

describe('TOOLS-H14 — a job link already lost by the old bug says so plainly', () => {
    beforeEach(() => {
        runBridgeJobMock.mockReset();
        pollBridgeJobOnceMock.mockReset();
    });

    it('broken filed-result token ({done:false}, jobId:\'\') → FinishingJobLinkLostError, the exact plain line, NEVER polls/files', async () => {
        const brokenPending = {
            jobId: '',
            resumeToken: { __tools_h9_filed_result: true, result: { done: false } },
            message: 'old broken message',
        };

        await expect(resumeFinishingTool(CALL, brokenPending)).rejects.toBeInstanceOf(FinishingJobLinkLostError);
        await expect(resumeFinishingTool(CALL, brokenPending)).rejects.toThrow(
            'The link to this job was lost by an old bug (now fixed). Nothing more will be charged — make it again.',
        );
        expect(pollBridgeJobOnceMock).not.toHaveBeenCalled();
        expect(runBridgeJobMock).not.toHaveBeenCalled();
    });

    it('broken filed-result token message never contains the old code words ("caller bug" / "done:false")', async () => {
        const brokenPending = {
            jobId: '',
            resumeToken: { __tools_h9_filed_result: true, result: {} },
            message: 'old broken message',
        };
        try {
            await resumeFinishingTool(CALL, brokenPending);
            throw new Error('expected resumeFinishingTool to throw');
        } catch (e) {
            const msg = String((e as Error).message);
            expect(msg).not.toMatch(/caller bug/i);
            expect(msg).not.toMatch(/done:false/i);
            expect(e).toBeInstanceOf(FinishingJobLinkLostError);
        }
    });

    it('a HEALTHY pending token (TOOLS-H13 case: {done:false} from the provider poll, not a filed-result token) is UNCHANGED', async () => {
        pollBridgeJobOnceMock.mockResolvedValue({ done: false });
        const healthyPending = {
            jobId: '01a1bd2f-real-job',
            resumeToken: 'opaque-real-poll-token',
            message: 'still being made',
        };

        const result = await resumeFinishingTool(CALL, healthyPending);

        expect(result.pending).toBeTruthy();
        expect(result.pending!.resumeToken).toBe(healthyPending.resumeToken);
        expect(result.pending!.jobId).toBe(healthyPending.jobId);
    });

    it('a HEALTHY filed-result token (real cdnUrl, filing retried) is NOT treated as a lost link', async () => {
        const realFetch = globalThis.fetch;
        globalThis.fetch = vi.fn(async () => ({ ok: false, status: 500 })) as never;
        try {
            const healthyFiled = {
                jobId: 'real-job-123',
                resumeToken: {
                    __tools_h9_filed_result: true,
                    result: { done: true, provider: 'fal-seedvr', cdnUrl: 'https://v3b.fal.media/files/abc.mp4', generationId: 'real-job-123' },
                },
                message: 'finished but could not be filed',
            };
            const result = await resumeFinishingTool(CALL, healthyFiled);
            // Filing fails again (stubbed 500), but it must stay a NORMAL pending — never the
            // lost-link error — because this token carries a real jobId/output.
            expect(result.pending).toBeTruthy();
            expect(result.pending!.jobId).toBe('real-job-123');
        } finally {
            globalThis.fetch = realFetch;
        }
    });

    it('FinishingToolBugError (the defensive done:false throw) is a distinct class from FinishingJobLinkLostError', () => {
        const bug = new FinishingToolBugError('filingResultOrPending: called with an unfinished result (done:false) — caller bug.');
        expect(bug).toBeInstanceOf(FinishingToolBugError);
        expect(bug).not.toBeInstanceOf(FinishingJobLinkLostError);
    });
});
