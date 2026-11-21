/* ═══════════════════════════════════════════════════════════════
   t_93381fba JOB 3 — async job mode (submit → poll → poll-done),
   metered exactly once. Uses a fully mocked asyncLifecycle manifest
   so the test never touches a real network / real registry priority.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ProviderManifest, GenerationRequest } from '@/lib/studio-bridge/types';

// vi.mock factories are hoisted above imports — vi.hoisted() keeps these refs
// safe to close over inside the factory below.
const { submitMock, pollMock } = vi.hoisted(() => ({
    submitMock: vi.fn(),
    pollMock: vi.fn(),
}));

function makeMockManifest(): ProviderManifest {
    return {
        id: 'mock-async-provider',
        name: 'Mock Async Provider',
        organization: 'Mock',
        capabilities: ['relight'],
        priority: 1,
        resolutions: ['1080p'],
        wireVerified: true,
        auth: {
            type: 'apiKey',
            envVar: 'MOCK_API_KEY',
            clientField: 'mockKey',
            signupUrl: 'https://example.com',
            validate: async () => ({ ok: true }),
            injectAuth: (url, headers) => ({ url, headers }),
        },
        models: [{ id: 'mock-model', name: 'Mock Model', costPerUnit: 0.1, unit: 'per-image' }],
        requestTransformer: (req: GenerationRequest) => ({
            url: 'https://example.com/submit',
            method: 'POST',
            headers: {},
            body: { prompt: req.prompt, image_url: (req as { image?: string }).image || '' },
        }),
        responseTransformer: (raw: unknown, req: GenerationRequest) => ({
            provider: 'mock-async-provider',
            capability: req.capability,
            outputUrl: (raw as { url: string }).url,
            cost: 0.1,
        }),
        asyncLifecycle: {
            submit: submitMock,
            poll: pollMock,
        },
        costEstimator: () => ({ min: 0.1, max: 0.1, unit: 'per image' }),
        errorMapper: () => ({ category: 'unknown', userMessage: 'mock error', retryable: false }),
    };
}

vi.mock('@/lib/studio-bridge/registry', () => {
    const manifest = makeMockManifest();
    return {
        getProviderById: (id: string) => (id === manifest.id ? manifest : undefined),
        getProvidersForCapability: () => [manifest],
        getVerifiedProvidersForCapability: () => [manifest],
    };
});

import { submitAsyncJob, pollAsyncJob } from '@/lib/studio-bridge/routing';

beforeEach(() => {
    submitMock.mockReset();
    pollMock.mockReset();
});

describe('async job mode — submit → poll(not done) → poll(done), metered once', () => {
    const req: GenerationRequest = {
        type: 'image',
        capability: 'relight',
        prompt: 'warm sunset relight',
        image: 'https://example.com/source.png',
    };
    const keyBag = { MOCK_API_KEY: 'mock-key' };

    it('submit returns fast with a jobId/pollUrl, no polling yet', async () => {
        submitMock.mockResolvedValue({ jobId: 'job-1', pollUrl: 'https://example.com/poll/job-1' });

        const submission = await submitAsyncJob(req, keyBag);

        expect(submission.manifestId).toBe('mock-async-provider');
        expect(submission.jobId).toBe('job-1');
        expect(submission.pollUrl).toBe('https://example.com/poll/job-1');
        expect(submitMock).toHaveBeenCalledTimes(1);
        expect(pollMock).not.toHaveBeenCalled();
    });

    it('first poll returns not-done, second poll returns the final metered result — poll called exactly as many times as invoked (no extra meter-firing calls)', async () => {
        pollMock
            .mockResolvedValueOnce({ done: false })
            .mockResolvedValueOnce({ done: true, result: { url: 'https://example.com/output.png' } });

        const first = await pollAsyncJob('mock-async-provider', 'https://example.com/poll/job-1', keyBag, req, null);
        expect(first).toEqual({ done: false });
        expect(pollMock).toHaveBeenCalledTimes(1);

        const second = await pollAsyncJob('mock-async-provider', 'https://example.com/poll/job-1', keyBag, req, null);
        expect(second.done).toBe(true);
        if (second.done) {
            expect(second.result.outputUrl).toBe('https://example.com/output.png');
            expect(second.result.cost).toBe(0.1);
            expect(second.result.provider).toBe('mock-async-provider');
        }
        expect(pollMock).toHaveBeenCalledTimes(2);
    });

    it('poll preserves the sent record captured at submit time, never recomputed from the poll body', async () => {
        const sentAtSubmit = { prompt: 'warm sunset relight', negative: null, imageCount: 1, mask: false, model: null, provider: 'mock-async-provider' };
        pollMock.mockResolvedValueOnce({ done: true, result: { url: 'https://example.com/output.png' } });

        const outcome = await pollAsyncJob('mock-async-provider', 'https://example.com/poll/job-1', keyBag, req, sentAtSubmit);
        expect(outcome.done).toBe(true);
        if (outcome.done) {
            expect(outcome.result.metadata?.sent).toEqual(sentAtSubmit);
        }
    });

    it('pollAsyncJob throws loudly for an unknown manifest id — never silently no-ops', async () => {
        await expect(
            pollAsyncJob('does-not-exist', 'https://example.com/poll/x', keyBag, req, null),
        ).rejects.toThrow(/Unknown provider/);
    });
});
