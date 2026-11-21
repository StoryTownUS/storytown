/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Sprint 4 Tests: Video Provider Manifests
   
   Tests for LTX-direct and Runway Gen-3 video provider manifests.
   
   These tests exercise:
   - Manifest identity and capabilities
   - Request transformation (text-to-video, image-to-video)
   - Response transformation (binary MP4 → cached serve URL, JSON → URL)
   - Cost estimation (per-second pricing)
   - Error mapping
   - Registry integration with video capabilities
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi } from 'vitest';
import { ltxDirectManifest } from '@/lib/studio-bridge/manifests/ltx-direct';
import { runwayManifest } from '@/lib/studio-bridge/manifests/runway';
import { getProviderById, getProvidersForCapability, computeCoverage, PROVIDERS } from '@/lib/studio-bridge/registry';
import type { VideoGenerationRequest, GenerationResult } from '@/lib/studio-bridge/types';

// ─── Shared Fixtures ───

const TEXT_TO_VIDEO_REQ: VideoGenerationRequest = {
    type: 'video',
    capability: 'text-to-video',
    prompt: 'A cinematic drone shot over a misty forest at dawn',
    aspectRatio: '16:9',
    duration: 5,
};

const IMAGE_TO_VIDEO_REQ: VideoGenerationRequest = {
    type: 'video',
    capability: 'image-to-video',
    prompt: 'The character walks slowly through the rain',
    aspectRatio: '16:9',
    duration: 8,
    firstFrame: 'https://cdn.example.com/frame-001.png',
};

// ─── LTX-Direct Manifest Tests ───

describe('Studio Bridge — ltx-direct manifest', () => {
    it('has correct identity and is priority 2', () => {
        expect(ltxDirectManifest.id).toBe('ltx-direct');
        expect(ltxDirectManifest.organization).toBe('LTX');
        expect(ltxDirectManifest.priority).toBe(2);
    });

    it('supports text-to-video and image-to-video', () => {
        expect(ltxDirectManifest.capabilities).toContain('text-to-video');
        expect(ltxDirectManifest.capabilities).toContain('image-to-video');
        expect(ltxDirectManifest.capabilities).not.toContain('text-to-image');
    });

    it('uses Bearer auth with LTX_DIRECT_API_KEY', () => {
        expect(ltxDirectManifest.auth.envVar).toBe('LTX_DIRECT_API_KEY');
        expect(ltxDirectManifest.auth.clientField).toBe('ltxDirectKey');

        const { url, headers } = ltxDirectManifest.auth.injectAuth(
            'https://api.ltx.io/v2/text-to-video',
            {},
            'ltx_test_key_123',
        );
        expect(url).toBe('https://api.ltx.io/v2/text-to-video');
        expect(headers['Authorization']).toBe('Bearer ltx_test_key_123');
    });

    it('has ltx-2-5-pro and ltx-2-5-fast models with per-second pricing', () => {
        expect(ltxDirectManifest.models).toHaveLength(2);
        expect(ltxDirectManifest.models[0].id).toBe('ltx-2-5-pro');
        expect(ltxDirectManifest.models[0].costPerUnit).toBe(0.17);
        expect(ltxDirectManifest.models[0].unit).toBe('per-second');
        expect(ltxDirectManifest.models[1].id).toBe('ltx-2-5-fast');
        expect(ltxDirectManifest.models[1].costPerUnit).toBe(0.13);
    });

    it('transforms text-to-video request to the V2 endpoint', () => {
        const transformed = ltxDirectManifest.requestTransformer(TEXT_TO_VIDEO_REQ);

        expect(transformed.url).toBe('https://api.ltx.io/v2/text-to-video');
        expect(transformed.method).toBe('POST');
        expect(transformed.body.prompt).toBe('A cinematic drone shot over a misty forest at dawn');
        expect(transformed.body.model).toBe('ltx-2-5-pro');
        expect(transformed.body.duration).toBe(6);
        expect(transformed.body.resolution).toBe('1920x1080');
        // Updated 2026-10-18 (Axon): generate_audio now follows the shot's "Synced sound" switch
        // (providerOptions.generateAudio) and defaults ON like LTX's own API (openapi default true).
        // It used to be hard-coded false, which silently dropped sound on every LTX shot.
        expect(transformed.body.generate_audio).toBe(true);
        expect(transformed.body.image_uri).toBeUndefined();
        // Internal marker for asyncLifecycle.submit — stripped before the wire.
        expect(transformed.body.__ltxEndpoint).toBe('text-to-video');
    });

    it('transforms image-to-video request with firstFrame as image_uri to the V2 endpoint', () => {
        const transformed = ltxDirectManifest.requestTransformer(IMAGE_TO_VIDEO_REQ);

        expect(transformed.url).toBe('https://api.ltx.io/v2/image-to-video');
        expect(transformed.body.image_uri).toBe('https://cdn.example.com/frame-001.png');
        expect(transformed.body.duration).toBe(8);
        expect(transformed.body.prompt).toBe('The character walks slowly through the rain');
        expect(transformed.body.__ltxEndpoint).toBe('image-to-video');
    });

    it('has asyncLifecycle (V2 submit/poll — no more sync binary-or-JSON path)', () => {
        expect(ltxDirectManifest.asyncLifecycle).toBeDefined();
        expect(ltxDirectManifest.asyncLifecycle!.submit).toBeInstanceOf(Function);
        expect(ltxDirectManifest.asyncLifecycle!.poll).toBeInstanceOf(Function);
    });

    it('asyncLifecycle.submit posts to v2/{endpoint}, strips __ltxEndpoint, and returns a pollUrl', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({ id: 'job-abc123', created_at: '2026-10-16T00:00:00.000Z' }),
        });
        const originalFetch = globalThis.fetch;
        globalThis.fetch = fetchMock as unknown as typeof fetch;

        try {
            const transformed = ltxDirectManifest.requestTransformer(TEXT_TO_VIDEO_REQ);
            const { jobId, pollUrl } = await ltxDirectManifest.asyncLifecycle!.submit(transformed.body, 'ltx_test_key_123');

            expect(fetchMock).toHaveBeenCalledTimes(1);
            const [calledUrl, calledInit] = fetchMock.mock.calls[0];
            expect(calledUrl).toBe('https://api.ltx.io/v2/text-to-video');
            expect((calledInit.headers as Record<string, string>)['Authorization']).toBe('Bearer ltx_test_key_123');
            const sentBody = JSON.parse(calledInit.body as string);
            expect(sentBody.__ltxEndpoint).toBeUndefined(); // stripped before the wire
            expect(sentBody.prompt).toBe('A cinematic drone shot over a misty forest at dawn');

            expect(jobId).toBe('job-abc123|text-to-video');
            expect(pollUrl).toBe('https://api.ltx.io/v2/text-to-video/job-abc123');
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('asyncLifecycle.poll returns done:false while pending/processing', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({ status: 'processing', id: 'job-abc123', created_at: '2026-10-16T00:00:00.000Z' }),
        });
        const originalFetch = globalThis.fetch;
        globalThis.fetch = fetchMock as unknown as typeof fetch;

        try {
            const result = await ltxDirectManifest.asyncLifecycle!.poll(
                'https://api.ltx.io/v2/text-to-video/job-abc123',
                'ltx_test_key_123',
            );
            expect(result.done).toBe(false);
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('asyncLifecycle.poll returns done:true with the result object on completed', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({
                status: 'completed',
                id: 'job-abc123',
                created_at: '2026-10-16T00:00:00.000Z',
                completed_at: '2026-10-16T00:02:30.000Z',
                result: { video_url: 'https://storage.googleapis.com/example/video.mp4' },
            }),
        });
        const originalFetch = globalThis.fetch;
        globalThis.fetch = fetchMock as unknown as typeof fetch;

        try {
            const result = await ltxDirectManifest.asyncLifecycle!.poll(
                'https://api.ltx.io/v2/text-to-video/job-abc123',
                'ltx_test_key_123',
            );
            expect(result.done).toBe(true);
            if (result.done) {
                expect((result.result as { video_url: string }).video_url).toBe('https://storage.googleapis.com/example/video.mp4');
            }
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('asyncLifecycle.poll throws loudly on a failed job', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({
                status: 'failed',
                id: 'job-abc123',
                created_at: '2026-10-16T00:00:00.000Z',
                completed_at: '2026-10-16T00:00:05.000Z',
                error: { type: 'content_filtered_error', message: 'Prompt rejected by safety filters' },
            }),
        });
        const originalFetch = globalThis.fetch;
        globalThis.fetch = fetchMock as unknown as typeof fetch;

        try {
            await expect(
                ltxDirectManifest.asyncLifecycle!.poll('https://api.ltx.io/v2/text-to-video/job-abc123', 'ltx_test_key_123'),
            ).rejects.toThrow('Prompt rejected by safety filters');
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('asyncLifecycle.poll throws loudly on a 401 (revoked key) instead of silently returning done:false', async () => {
        // House law: loud errors. A revoked/expired key must fail immediately,
        // not spin silently until the shared poll loop's timeout.
        const fetchMock = vi.fn().mockResolvedValue({
            ok: false,
            status: 401,
            text: () => Promise.resolve('{"type":"authentication_error","message":"API key is invalid or expired"}'),
        });
        const originalFetch = globalThis.fetch;
        globalThis.fetch = fetchMock as unknown as typeof fetch;

        try {
            await expect(
                ltxDirectManifest.asyncLifecycle!.poll('https://api.ltx.io/v2/text-to-video/job-abc123', 'ltx_revoked_key'),
            ).rejects.toThrow('LTX API key is invalid or expired. Check Settings.');
            // Exactly one fetch — no retry loop for a non-retryable 401.
            expect(fetchMock).toHaveBeenCalledTimes(1);
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('asyncLifecycle.poll still returns done:false (retryable) on a transient 503', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: false,
            status: 503,
            text: () => Promise.resolve('Service temporarily unavailable'),
        });
        const originalFetch = globalThis.fetch;
        globalThis.fetch = fetchMock as unknown as typeof fetch;

        try {
            const result = await ltxDirectManifest.asyncLifecycle!.poll(
                'https://api.ltx.io/v2/text-to-video/job-abc123',
                'ltx_test_key_123',
            );
            expect(result.done).toBe(false);
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it('responseTransformer builds a GenerationResult from the completed job result', () => {
        const result: GenerationResult = ltxDirectManifest.responseTransformer(
            { video_url: 'https://storage.googleapis.com/example/video.mp4' },
            IMAGE_TO_VIDEO_REQ,
        ) as GenerationResult;

        expect(result.outputUrl).toBe('https://storage.googleapis.com/example/video.mp4');
        expect(result.provider).toBe('ltx-direct');
        expect(result.capability).toBe('image-to-video');
        expect(result.cost).toBe(8 * 0.17); // 8s × $0.17 (ltx-2-5-pro @1080p)
        expect(result.metadata?.responseMode).toBe('v2-async');
    });

    it('responseTransformer throws loudly when the completed job result has no video_url', () => {
        expect(() => {
            ltxDirectManifest.responseTransformer({}, TEXT_TO_VIDEO_REQ);
        }).toThrow(/no video_url/);
    });

    it('estimates cost per-second for video duration', () => {
        const estimate5s = ltxDirectManifest.costEstimator(TEXT_TO_VIDEO_REQ);
        expect(estimate5s.min).toBeCloseTo(0.85); // 5s × $0.17 (ltx-2-5-pro @1080p)
        expect(estimate5s.max).toBeCloseTo(0.85);

        const estimate8s = ltxDirectManifest.costEstimator(IMAGE_TO_VIDEO_REQ);
        expect(estimate8s.min).toBe(1.36); // 8s × $0.17
        expect(estimate8s.max).toBe(1.36);
    });

    it('estimates default 6s cost when duration is omitted', () => {
        const reqNoDuration: VideoGenerationRequest = {
            type: 'video',
            capability: 'text-to-video',
            prompt: 'test',
        };
        const estimate = ltxDirectManifest.costEstimator(reqNoDuration);
        expect(estimate.min).toBe(1.02); // 6s × $0.17
    });

    // Error mapping
    it('maps 401 to auth_failed', () => {
        const err = ltxDirectManifest.errorMapper(401);
        expect(err.category).toBe('auth_failed');
        expect(err.retryable).toBe(false);
    });

    it('maps 429 to rate_limited', () => {
        const err = ltxDirectManifest.errorMapper(429);
        expect(err.category).toBe('rate_limited');
        expect(err.retryable).toBe(true);
    });

    it('maps 413 to payload_too_large', () => {
        const err = ltxDirectManifest.errorMapper(413);
        expect(err.category).toBe('payload_too_large');
        expect(err.retryable).toBe(false);
    });

    it('maps 422 to content_filtered (V2: "Content rejected by safety filters")', () => {
        const err = ltxDirectManifest.errorMapper(422);
        expect(err.category).toBe('content_filtered');
    });

    it('maps balance/credit errors to insufficient_credits', () => {
        const err = ltxDirectManifest.errorMapper(400, 'Insufficient credit balance');
        expect(err.category).toBe('insufficient_credits');
    });
});

// ─── Runway Manifest Tests ───

const VIDEO_TO_VIDEO_REQ: VideoGenerationRequest = {
    type: 'video',
    capability: 'video-to-video',
    prompt: 'Apply cyberpunk neon aesthetic',
    aspectRatio: '16:9',
    duration: 10,
    sourceVideo: 'https://cdn.example.com/source-clip.mp4',
};

describe('Studio Bridge — runway manifest', () => {
    it('has correct identity and is priority 3', () => {
        expect(runwayManifest.id).toBe('runway');
        expect(runwayManifest.organization).toBe('Runway');
        expect(runwayManifest.priority).toBe(3);
    });

    it('supports text-to-video, image-to-video, and video-to-video', () => {
        expect(runwayManifest.capabilities).toContain('text-to-video');
        expect(runwayManifest.capabilities).toContain('image-to-video');
        expect(runwayManifest.capabilities).toContain('video-to-video');
        expect(runwayManifest.capabilities).not.toContain('text-to-image');
    });

    it('uses Bearer auth with RUNWAY_API_KEY and X-Runway-Version header', () => {
        expect(runwayManifest.auth.envVar).toBe('RUNWAY_API_KEY');
        expect(runwayManifest.auth.clientField).toBe('runwayKey');

        const { url, headers } = runwayManifest.auth.injectAuth(
            'https://api.dev.runwayml.com/v1/text_to_video',
            {},
            'rw_test_key_123',
        );
        expect(url).toBe('https://api.dev.runwayml.com/v1/text_to_video');
        expect(headers['Authorization']).toBe('Bearer rw_test_key_123');
        expect(headers['X-Runway-Version']).toBe('2024-11-06');
    });

    it('has 4 models with correct credit-based pricing', () => {
        // 4 since TOOLS-G2a put Act-Two (Recast's performance model, 5 credits/sec) in the grid.
        // 3 since aleph2 (Runway's video-to-video / video-edit model) shipped — verified 2026-10-19
        // against the official Runway pricing + models list (28 credits/sec = $0.28, 56-credit
        // minimum = $0.56). The old count of 2 predated that model; the model here is REAL and
        // list-priced, so this assertion was stale, not the manifest.
        expect(runwayManifest.models).toHaveLength(4);
        expect(runwayManifest.models.find(m => m.id === 'act-two')?.costPerUnit).toBe(0.05); // 5 credits/sec

        const turbo = runwayManifest.models.find(m => m.id === 'gen4_turbo');
        expect(turbo?.costPerUnit).toBe(0.05); // 5 credits/sec

        const gen45 = runwayManifest.models.find(m => m.id === 'gen4.5');
        expect(gen45?.costPerUnit).toBe(0.12); // 12 credits/sec

        const aleph2 = runwayManifest.models.find(m => m.id === 'aleph2');
        expect(aleph2?.costPerUnit).toBe(0.28); // 28 credits/sec ($0.56 min) — verified 2026-10-19

        // gen3a_turbo removed — deprecated, sunset 2026-07-30
        expect(runwayManifest.models.some(m => m.id.startsWith('gen3'))).toBe(false);
    });

    it('transforms text-to-video request with correct endpoint and body', () => {
        const transformed = runwayManifest.requestTransformer(TEXT_TO_VIDEO_REQ);

        expect(transformed.url).toBe('https://api.dev.runwayml.com/v1/text_to_video');
        expect(transformed.method).toBe('POST');
        expect(transformed.body.promptText).toBe('A cinematic drone shot over a misty forest at dawn');
        expect(transformed.body.model).toBe('gen4_turbo'); // default model
        expect(transformed.body.duration).toBe(5);
        expect(transformed.body.ratio).toBe('1280:720'); // 16:9
        expect(transformed.body._endpoint).toBe('/text_to_video');
    });

    it('transforms image-to-video request with firstFrame as image', () => {
        const transformed = runwayManifest.requestTransformer(IMAGE_TO_VIDEO_REQ);

        expect(transformed.url).toBe('https://api.dev.runwayml.com/v1/image_to_video');
        expect(transformed.body.promptImage).toBe('https://cdn.example.com/frame-001.png');
        expect(transformed.body.promptText).toBe('The character walks slowly through the rain');
        expect(transformed.body._endpoint).toBe('/image_to_video');
    });

    it('transforms video-to-video request with sourceVideo', () => {
        const transformed = runwayManifest.requestTransformer(VIDEO_TO_VIDEO_REQ);

        expect(transformed.url).toBe('https://api.dev.runwayml.com/v1/video_to_video');
        // Runway's field on /v1/video_to_video is `videoUri`, not `video` (docs.dev.runwayml.com,
        // Required). The manifest sends the source clip there; the old `body.video` assertion was
        // the stale part — the clip is NOT dropped.
        expect(transformed.body.videoUri).toBe('https://cdn.example.com/source-clip.mp4');
        expect(transformed.body._endpoint).toBe('/video_to_video');
    });

    it('maps aspect ratios to Runway pixel ratios', () => {
        const portrait: VideoGenerationRequest = {
            type: 'video', capability: 'text-to-video', prompt: 'test', aspectRatio: '9:16',
        };
        const square: VideoGenerationRequest = {
            type: 'video', capability: 'text-to-video', prompt: 'test', aspectRatio: '1:1',
        };

        expect(runwayManifest.requestTransformer(portrait).body.ratio).toBe('720:1280');
        expect(runwayManifest.requestTransformer(square).body.ratio).toBe('960:960');
    });

    it('uses default JSON responseType (omitted)', () => {
        expect(runwayManifest.responseType).toBeUndefined();
    });

    it('has asyncLifecycle (submit/poll/cancel)', () => {
        expect(runwayManifest.asyncLifecycle).toBeDefined();
        expect(runwayManifest.asyncLifecycle!.submit).toBeInstanceOf(Function);
        expect(runwayManifest.asyncLifecycle!.poll).toBeInstanceOf(Function);
        expect(runwayManifest.asyncLifecycle!.cancel).toBeInstanceOf(Function);
    });

    it('transforms successful async poll result to GenerationResult', () => {
        const pollResult = {
            status: 'SUCCEEDED',
            output: ['https://cdn.runway.com/video/task-abc123.mp4'],
        };

        const result = runwayManifest.responseTransformer(pollResult, TEXT_TO_VIDEO_REQ);

        expect(result.provider).toBe('runway');
        expect(result.capability).toBe('text-to-video');
        expect(result.outputUrl).toBe('https://cdn.runway.com/video/task-abc123.mp4');
        expect(result.cost).toBe(5 * 0.05); // 5s × $0.05 (gen4_turbo default)
        expect(result.metadata?.responseMode).toBe('async-poll');
        expect(result.metadata?.model).toBe('gen4_turbo');
    });

    it('throws on FAILED poll result', () => {
        const failedResult = { status: 'FAILED', failure: 'Content policy violation' };

        expect(() => {
            runwayManifest.responseTransformer(failedResult, TEXT_TO_VIDEO_REQ);
        }).toThrow('Runway generation failed: Content policy violation');
    });

    it('throws on empty output array', () => {
        const emptyResult = { status: 'SUCCEEDED', output: [] };

        expect(() => {
            runwayManifest.responseTransformer(emptyResult, TEXT_TO_VIDEO_REQ);
        }).toThrow('Runway returned no output video URL');
    });

    it('estimates cost per-second with default gen4_turbo model', () => {
        const estimate5s = runwayManifest.costEstimator(TEXT_TO_VIDEO_REQ);
        expect(estimate5s.min).toBe(0.25); // 5s × $0.05
        expect(estimate5s.max).toBe(0.25);

        const estimate10s = runwayManifest.costEstimator(VIDEO_TO_VIDEO_REQ);
        expect(estimate10s.min).toBe(0.50); // 10s × $0.05
        expect(estimate10s.max).toBe(0.50);
    });

    it('estimates higher rate for gen4.5 standard', () => {
        const req: VideoGenerationRequest = {
            type: 'video',
            capability: 'text-to-video',
            prompt: 'test',
            duration: 10,
            providerOptions: { model: 'gen4.5' },
        };
        const estimate = runwayManifest.costEstimator(req);
        expect(estimate.min).toBe(1.20); // 10s × $0.12
    });

    // Error mapping
    it('maps 401 to auth_failed', () => {
        const err = runwayManifest.errorMapper(401);
        expect(err.category).toBe('auth_failed');
        expect(err.retryable).toBe(false);
    });

    it('maps 429 to rate_limited', () => {
        const err = runwayManifest.errorMapper(429);
        expect(err.category).toBe('rate_limited');
        expect(err.retryable).toBe(true);
    });

    it('maps 422 to invalid_request', () => {
        const err = runwayManifest.errorMapper(422);
        expect(err.category).toBe('invalid_request');
    });

    it('maps credit-related body text to insufficient_credits', () => {
        const err = runwayManifest.errorMapper(402, 'Insufficient credits for this operation');
        expect(err.category).toBe('insufficient_credits');
    });

    it('maps content policy body text to content_filtered', () => {
        const err = runwayManifest.errorMapper(400, 'Content moderation policy triggered');
        expect(err.category).toBe('content_filtered');
    });
});

// ─── Registry Integration: Video Capabilities (Sprint 4 complete) ───

describe('Studio Bridge — Registry (Sprint 4 video)', () => {
    it('includes the Sprint 4 core providers in the registry', () => {
        // Future-proof: assert presence of known providers, not total count.
        // Adding new manifests to the registry should never break this test.
        expect(PROVIDERS.map(p => p.id)).toEqual(
            expect.arrayContaining([
                'fal-nano-banana', 'nano-banana', 'openai',
                'ltx-direct', 'runway',
            ])
        );
    });

    it('finds both video providers by ID', () => {
        expect(getProviderById('ltx-direct')).toBeDefined();
        expect(getProviderById('ltx-direct')!.id).toBe('ltx-direct');
        expect(getProviderById('runway')).toBeDefined();
        expect(getProviderById('runway')!.id).toBe('runway');
    });

    it('returns both video providers for text-to-video when both keys present', () => {
        const providers = getProvidersForCapability('text-to-video', {
            LTX_DIRECT_API_KEY: 'ltx_key',
            RUNWAY_API_KEY: 'rw_key',
        });
        expect(providers).toHaveLength(2);
        // LTX-direct (priority 2) before Runway (priority 3)
        expect(providers[0].id).toBe('ltx-direct');
        expect(providers[1].id).toBe('runway');
    });

    it('returns only Runway for video-to-video', () => {
        const providers = getProvidersForCapability('video-to-video', {
            LTX_DIRECT_API_KEY: 'ltx_key',
            RUNWAY_API_KEY: 'rw_key',
        });
        expect(providers).toHaveLength(1);
        expect(providers[0].id).toBe('runway');
    });

    it('returns only ltx-direct for text-to-video when only LTX key present', () => {
        const providers = getProvidersForCapability('text-to-video', { LTX_DIRECT_API_KEY: 'ltx_key' });
        expect(providers).toHaveLength(1);
        expect(providers[0].id).toBe('ltx-direct');
    });

    it('returns video providers matching GOOGLE_AI_API_KEY (google-omni)', () => {
        const providers = getProvidersForCapability('text-to-video', { GOOGLE_AI_API_KEY: 'google_key' });
        // google-omni (Gemini Omni Flash) uses GOOGLE_AI_API_KEY and supports text-to-video.
        // t_22926c81: the old 'google-veo' manifest is alias-only now (Veo previews shut
        // down 2026-10-22); the live Google manifest id is 'google-omni'.
        expect(providers).toContainEqual(expect.objectContaining({ id: 'google-omni' }));
        // No LTX-direct or Runway without their keys
        expect(providers.map(p => p.id)).not.toContain('ltx-direct');
        expect(providers.map(p => p.id)).not.toContain('runway');
    });

    it('computeCoverage shows video available with both video keys', () => {
        const coverage = computeCoverage({
            LTX_DIRECT_API_KEY: 'ltx_key',
            RUNWAY_API_KEY: 'rw_key',
        });
        const videoCov = coverage.find(c => c.category === 'video');
        expect(videoCov?.available).toBe(true);
        expect(videoCov?.providers).toContain('ltx-direct');
        expect(videoCov?.providers).toContain('runway');
    });

    it('computeCoverage shows video available with only Runway key', () => {
        const coverage = computeCoverage({ RUNWAY_API_KEY: 'rw_key' });
        const videoCov = coverage.find(c => c.category === 'video');
        expect(videoCov?.available).toBe(true);
        expect(videoCov?.providers).toContain('runway');
    });

    it('computeCoverage shows video available with FAL_KEY (fal-ltx)', () => {
        const coverage = computeCoverage({ FAL_KEY: 'fal_key' });
        const videoCov = coverage.find(c => c.category === 'video');
        // fal-ltx uses FAL_KEY and has video capabilities
        expect(videoCov?.available).toBe(true);
        expect(videoCov?.providers).toContain('fal-ltx');
    });
});
