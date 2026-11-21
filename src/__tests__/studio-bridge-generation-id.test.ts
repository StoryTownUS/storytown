/* ═══════════════════════════════════════════════════════════════
   t_3a70bade — Authorship: the maker's generation id in `_usage`.

   1. route() with a mocked fal-style async manifest: fal-queue.ts's
      documented job-id contract is `${requestId}|${endpoint}` — the
      routing layer must stamp GenerationResult.generationId with the
      requestId half, never inventing one.
   2. recordUsageFromResponse carries `_usage.generationId` through
      into the recorded localStorage usage event (client ledger).
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ProviderManifest, GenerationRequest } from '@/lib/studio-bridge/types';

// vi.mock factories are hoisted above imports — vi.hoisted() keeps these refs
// safe to close over inside the factory below.
const { submitMock, pollMock } = vi.hoisted(() => ({
    submitMock: vi.fn(),
    pollMock: vi.fn(),
}));

function makeMockFalLikeManifest(): ProviderManifest {
    return {
        id: 'mock-fal-async-provider',
        name: 'Mock Fal-Style Async Provider',
        organization: 'Mock',
        capabilities: ['relight'],
        priority: 1,
        resolutions: ['1080p'],
        wireVerified: true,
        auth: {
            type: 'apiKey',
            envVar: 'MOCK_FAL_API_KEY',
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
            provider: 'mock-fal-async-provider',
            capability: req.capability,
            outputUrl: (raw as { url: string }).url,
            cost: 0.1,
        }),
        asyncLifecycle: {
            // fal-queue.ts's documented job-id contract: requestId first,
            // then `|${endpoint}` for jobId / `|||${endpoint}` for pollUrl.
            submit: submitMock,
            poll: pollMock,
        },
        costEstimator: () => ({ min: 0.1, max: 0.1, unit: 'per image' }),
        errorMapper: () => ({ category: 'unknown', userMessage: 'mock error', retryable: false }),
    };
}

vi.mock('@/lib/studio-bridge/registry', () => {
    const manifest = makeMockFalLikeManifest();
    return {
        getProviderById: (id: string) => (id === manifest.id ? manifest : undefined),
        getProvidersForCapability: () => [manifest],
        getVerifiedProvidersForCapability: () => [manifest],
    };
});

import { route } from '@/lib/studio-bridge/routing';

describe('authorship — generationId (t_3a70bade)', () => {
    beforeEach(() => {
        submitMock.mockReset();
        pollMock.mockReset();
    });

    it('route() on a fal-style async manifest sets result.generationId to the queue requestId, never the raw jobId', async () => {
        const REQUEST_ID = 'req_f4ke3x4mpl3';
        submitMock.mockResolvedValue({
            jobId: `${REQUEST_ID}|fal-ai/mock-endpoint`,
            pollUrl: `${REQUEST_ID}|||fal-ai/mock-endpoint`,
        });
        pollMock.mockResolvedValue({ done: true, result: { url: 'https://example.com/output.png' } });

        const req: GenerationRequest = {
            type: 'image',
            capability: 'relight',
            prompt: 'warm sunset relight',
            image: 'https://example.com/source.png',
        };

        const result = await route(req, { MOCK_FAL_API_KEY: 'mock-key' });

        expect(result.generationId).toBe(REQUEST_ID);
        expect(result.generationId).not.toContain('|');
        expect(result.outputUrl).toBe('https://example.com/output.png');
    });

    it('a non-fal async manifest whose jobId has no "|" passes its own id through unchanged', async () => {
        submitMock.mockResolvedValue({
            jobId: 'replicate-prediction-xyz',
            pollUrl: 'https://api.replicate.com/v1/predictions/xyz',
        });
        pollMock.mockResolvedValue({ done: true, result: { url: 'https://example.com/output2.png' } });

        const req: GenerationRequest = {
            type: 'image',
            capability: 'relight',
            prompt: 'cool blue relight',
            image: 'https://example.com/source2.png',
        };

        const result = await route(req, { MOCK_FAL_API_KEY: 'mock-key' });

        expect(result.generationId).toBe('replicate-prediction-xyz');
    });
});

describe('authorship — recordUsageFromResponse carries generationId (t_3a70bade)', () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, String(v)),
        removeItem: (k: string) => void mem.delete(k),
        clear: () => mem.clear(),
    });
    vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal('document', { addEventListener: () => {}, removeEventListener: () => {} });

    it('stamps the recorded UsageEvent.generationId from _usage.generationId', async () => {
        const { recordUsageFromResponse } = await import('@/lib/fetchAI');
        const { getUsageEvents, clearUsageEvents } = await import('@/lib/usageStore');
        clearUsageEvents();

        recordUsageFromResponse({
            outputUrl: 'https://example.com/output.png',
            _usage: {
                channel: 'image',
                task: 'relight',
                provider: 'mock-fal-async-provider',
                model: 'mock-model',
                latencyMs: 1200,
                estimatedCost: 0.1,
                success: true,
                generationId: 'req_f4ke3x4mpl3',
            },
        });

        const ev = getUsageEvents()[0];
        expect(ev.generationId).toBe('req_f4ke3x4mpl3');
    });

    it('leaves generationId undefined when the response carried none — never invents one', async () => {
        const { recordUsageFromResponse } = await import('@/lib/fetchAI');
        const { getUsageEvents, clearUsageEvents } = await import('@/lib/usageStore');
        clearUsageEvents();

        recordUsageFromResponse({
            outputUrl: 'https://example.com/output.png',
            _usage: {
                channel: 'image',
                task: 'relight',
                provider: 'some-sync-provider',
                latencyMs: 500,
                estimatedCost: 0.05,
                success: true,
            },
        });

        const ev = getUsageEvents()[0];
        expect(ev.generationId).toBeUndefined();
    });
});
