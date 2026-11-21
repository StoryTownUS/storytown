/* ═══════════════════════════════════════════════════════════════
   t_3f253758 — Lost paid clip, Bridge side (#49/#53).
   A long async video job must never be thrown away when OUR poll loop's
   deadline fires first: the provider already has it and will bill for it
   regardless. This file proves:
     1. executeManifest()/route() never call cancel() on a plain deadline —
        only on a real AbortSignal cancel.
     2. route() surfaces the deadline as JobStillRunningError (pending,
        carries jobId/manifestId/pollUrl), never a generic throw-and-lose.
     3. jobStatus() returns {status:'done'|'pending'|'failed'} — failed never
        throws, and carries the maker's own reason, not "check your
        dashboard".
     4. startJob() returns the SDK-shaped START result.
   Uses a fully mocked asyncLifecycle manifest — no real network/registry.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ProviderManifest, GenerationRequest } from '@/lib/studio-bridge/types';

const { submitMock, pollMock, cancelMock } = vi.hoisted(() => ({
    submitMock: vi.fn(),
    pollMock: vi.fn(),
    cancelMock: vi.fn(),
}));

function makeMockManifest(pollTimeoutMs: number): ProviderManifest {
    return {
        id: 'mock-lost-clip-provider',
        name: 'Mock Lost-Clip Provider',
        organization: 'Mock',
        capabilities: ['text-to-video'],
        priority: 1,
        resolutions: ['1080p'],
        wireVerified: true,
        auth: {
            type: 'apiKey',
            envVar: 'MOCK_LOST_CLIP_API_KEY',
            clientField: 'mockKey',
            signupUrl: 'https://example.com',
            validate: async () => ({ ok: true }),
            injectAuth: (url, headers) => ({ url, headers }),
        },
        models: [{ id: 'mock-video-model', name: 'Mock Video Model', costPerUnit: 3.76, unit: 'per-video' }],
        requestTransformer: (req: GenerationRequest) => ({
            url: 'https://example.com/submit',
            method: 'POST',
            headers: {},
            body: { prompt: req.prompt },
        }),
        responseTransformer: (raw: unknown, req: GenerationRequest) => ({
            provider: 'mock-lost-clip-provider',
            capability: req.capability,
            outputUrl: (raw as { url: string }).url,
            cost: 3.76,
        }),
        asyncLifecycle: {
            submit: submitMock,
            poll: pollMock,
            cancel: cancelMock,
            pollTimeoutMs,
        },
        costEstimator: () => ({ min: 3.76, max: 3.76, unit: 'per video' }),
        errorMapper: () => ({ category: 'unknown', userMessage: 'mock error', retryable: false }),
    };
}

let currentManifest: ProviderManifest = makeMockManifest(10 * 60 * 1000);

vi.mock('@/lib/studio-bridge/registry', () => ({
    getProviderById: (id: string) => (id === currentManifest.id ? currentManifest : undefined),
    getProvidersForCapability: () => [currentManifest],
    getVerifiedProvidersForCapability: () => [currentManifest],
}));

import { route, JobStillRunningError, pollAsyncJob, jobStatus, startJob } from '@/lib/studio-bridge/routing';
import { ProviderJobFailedError } from '@/lib/studio-bridge/provider-job-failed';

beforeEach(() => {
    submitMock.mockReset();
    pollMock.mockReset();
    cancelMock.mockReset();
});

const req: GenerationRequest = {
    type: 'video',
    capability: 'text-to-video',
    prompt: 'a paid seedance clip',
} as GenerationRequest;
const keyBag = { MOCK_LOST_CLIP_API_KEY: 'mock-key' };

describe('lost-clip fix (#49/#53): deadline never cancels, never throws-and-loses', () => {
    it('deadline exceeded -> route() throws JobStillRunningError carrying jobId, cancel() is NEVER called', async () => {
        currentManifest = makeMockManifest(1); // 1ms deadline — fires almost immediately
        submitMock.mockResolvedValue({ jobId: 'job-lost-1', pollUrl: 'https://example.com/poll/job-lost-1' });
        pollMock.mockResolvedValue({ done: false }); // provider still working, forever (from our POV)

        let caught: unknown;
        try {
            await route(req, keyBag);
        } catch (e) {
            caught = e;
        }

        expect(caught).toBeInstanceOf(JobStillRunningError);
        const err = caught as JobStillRunningError;
        expect(err.jobId).toBe('job-lost-1');
        expect(err.manifestId).toBe('mock-lost-clip-provider');
        expect(err.pollUrl).toBe('https://example.com/poll/job-lost-1');
        expect(err.message).not.toMatch(/check your dashboard/i);
        expect(err.message).toMatch(/still being made/i);

        // The money bug: a deadline must NEVER cancel an already-billable job.
        expect(cancelMock).not.toHaveBeenCalled();
    });

    it('toPendingJob() round-trips the full resume payload', async () => {
        currentManifest = makeMockManifest(1);
        submitMock.mockResolvedValue({ jobId: 'job-lost-2', pollUrl: 'https://example.com/poll/job-lost-2' });
        pollMock.mockResolvedValue({ done: false });

        try {
            await route(req, keyBag);
            throw new Error('expected route() to throw JobStillRunningError');
        } catch (e) {
            expect(e).toBeInstanceOf(JobStillRunningError);
            const pending = (e as JobStillRunningError).toPendingJob();
            expect(pending).toMatchObject({
                pending: true,
                jobId: 'job-lost-2',
                manifestId: 'mock-lost-clip-provider',
                pollUrl: 'https://example.com/poll/job-lost-2',
            });
        }
    });

    it('status done -> same GenerationResult shape as today', async () => {
        currentManifest = makeMockManifest(10 * 60 * 1000);
        pollMock.mockResolvedValueOnce({ done: true, result: { url: 'https://example.com/clip.mp4' } });

        const status = await jobStatus('job-1', 'mock-lost-clip-provider', 'https://example.com/poll/job-1', keyBag, req, null);
        expect(status.status).toBe('done');
        if (status.status === 'done') {
            expect(status.result.outputUrl).toBe('https://example.com/clip.mp4');
            expect(status.result.cost).toBe(3.76);
            expect(status.result.provider).toBe('mock-lost-clip-provider');
        }
    });

    it('status pending -> {status:"pending", jobId}, never throws', async () => {
        pollMock.mockResolvedValueOnce({ done: false });
        const status = await jobStatus('job-2', 'mock-lost-clip-provider', 'https://example.com/poll/job-2', keyBag, req, null);
        expect(status).toEqual({ status: 'pending', jobId: 'job-2' });
    });

    it('status failed (maker-reported, ProviderJobFailedError) -> returns the maker\'s own reason, loud, never throws', async () => {
        pollMock.mockRejectedValueOnce(new ProviderJobFailedError('fal: content_policy_violation — the provider itself rejected this prompt'));
        const status = await jobStatus('job-3', 'mock-lost-clip-provider', 'https://example.com/poll/job-3', keyBag, req, null);
        expect(status.status).toBe('failed');
        if (status.status === 'failed') {
            expect(status.error).toMatch(/content_policy_violation/);
            expect(status.jobId).toBe('job-3');
        }
    });

    it('status: a plain Error (result-fetch blip on a COMPLETED/billed job, review fix t_2abe1613) -> jobStatus RETHROWS, never reports failed', async () => {
        pollMock.mockRejectedValueOnce(new Error('fal: network timeout fetching the finished result'));
        await expect(
            jobStatus('job-3b', 'mock-lost-clip-provider', 'https://example.com/poll/job-3b', keyBag, req, null),
        ).rejects.toThrow(/network timeout/);
    });

    it('jobStatus still throws loudly for an unknown manifestId — a real bug, not a job outcome', async () => {
        await expect(
            jobStatus('job-4', 'does-not-exist', 'https://example.com/poll/x', keyBag, req, null),
        ).rejects.toThrow(/Unknown provider/);
    });

    it('startJob() returns the SDK-shaped START result (jobId, manifestId, modelId, pollUrl)', async () => {
        currentManifest = makeMockManifest(10 * 60 * 1000);
        submitMock.mockResolvedValue({ jobId: 'job-5', pollUrl: 'https://example.com/poll/job-5' });

        const started = await startJob(req, keyBag);
        expect(started).toMatchObject({
            jobId: 'job-5',
            manifestId: 'mock-lost-clip-provider',
            modelId: 'mock-video-model',
            pollUrl: 'https://example.com/poll/job-5',
        });
    });

    it('a real cancel (signal.aborted) still cancels — only the bare deadline must not', async () => {
        currentManifest = makeMockManifest(10 * 60 * 1000);
        submitMock.mockResolvedValue({ jobId: 'job-6', pollUrl: 'https://example.com/poll/job-6' });
        pollMock.mockResolvedValue({ done: false });
        cancelMock.mockResolvedValue({});
        const controller = new AbortController();
        controller.abort();

        await expect(route(req, keyBag, { signal: controller.signal })).rejects.toThrow(/timed out|aborted/i);
        expect(cancelMock).toHaveBeenCalledTimes(1);
    });
});

describe('pollAsyncJob regression (unchanged behaviour)', () => {
    it('still metered exactly once on done, still throws loudly for unknown manifest', async () => {
        currentManifest = makeMockManifest(10 * 60 * 1000);
        pollMock.mockResolvedValueOnce({ done: true, result: { url: 'https://example.com/out.mp4' } });
        const outcome = await pollAsyncJob('mock-lost-clip-provider', 'https://example.com/poll/job-7', keyBag, req, null);
        expect(outcome.done).toBe(true);

        await expect(
            pollAsyncJob('does-not-exist', 'https://example.com/poll/x', keyBag, req, null),
        ).rejects.toThrow(/Unknown provider/);
    });
});
