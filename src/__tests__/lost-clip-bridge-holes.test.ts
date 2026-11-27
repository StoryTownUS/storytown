/* ═══════════════════════════════════════════════════════════════
   t_2185e90a — Review fix: shot video path still loses the job (and can pay twice)

   Covers the three holes Axon's review found in t_3f253758's fix, plus the
   tests the kanban card asked for:
     1. /api/generate-video route returns {pending:true, pollToken, ...} on
        JobStillRunningError (never a generic lost-clip error).
     2. video-router.ts legacy fallback loop: JobStillRunningError on the
        first provider must be RETHROWN, never swallowed into a `continue`
        that starts a second paid job on the next provider.
     3. video-router.ts picked-engine path: JobStillRunningError must be
        rethrown as the SAME class, never wrapped in `new Error('<name>
        failed: ...')` (which would lose the type and the clip).
     4. A direct /api/studio-bridge caller (picture-actions.ts) must treat
        HTTP 200 {pending:true, message} as a loud error, never a silent
        "returned no image".
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ─── Hole #1: generate-video route ──────────────────────────────────────
describe('Hole #1: /api/generate-video returns pending+pollToken on JobStillRunningError', () => {
    const routeVideoMock = vi.fn();

    beforeEach(() => {
        vi.resetModules();
        vi.doMock('@/lib/ai/video-router', () => ({ routeVideo: routeVideoMock }));
        vi.doMock('@/lib/ai/key-bag', () => ({ buildKeyBag: () => ({}) }));
        vi.doMock('@/lib/studio-bridge/guest-pass', () => ({
            resolveKeyBag: async () => ({ GOOGLE_AI_API_KEY: 'x' }),
            guestErrorResponse: () => null,
        }));
        vi.doMock('@/lib/llm/llmLogger', () => ({
            recordAICall: vi.fn(),
            normalizeErrorCode: (e: unknown) => (e as Error)?.message ?? 'unknown',
        }));
        vi.doMock('@/lib/redact-keys', () => ({ redactString: (s: string) => s }));
        vi.doMock('@/lib/rate-limit', () => ({ rateLimit: async () => ({ limited: false }) }));
        vi.doMock('@/lib/llm/llmPricing', () => ({ estimateVideoCost: () => null }));
        vi.doMock('@/lib/respondWithUsage', () => ({ respondWithUsage: (res: unknown) => res }));
        routeVideoMock.mockReset();
    });

    it('catches JobStillRunningError and returns HTTP 200 {pending,jobId,pollToken,manifestId,modelId,message}', async () => {
        const { JobStillRunningError } = await import('@/lib/studio-bridge/routing');
        const err = new JobStillRunningError({
            jobId: 'job-shot-1',
            manifestId: 'fal-veo31',
            pollUrl: 'https://example.com/poll/job-shot-1',
            sent: null,
            message: 'Still being made — check back shortly.',
        });
        routeVideoMock.mockRejectedValue(err);

        const { POST } = await import('@/app/api/generate-video/route');
        const req = new Request('http://localhost/api/generate-video', {
            method: 'POST',
            body: JSON.stringify({
                imageBase64: '',
                prompt: 'a muybridge shot',
                modelId: 'veo-3.1',
                providerKeys: { GOOGLE_AI_API_KEY: 'x' },
            }),
        }) as unknown as Parameters<typeof POST>[0];

        const res = await POST(req);
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.pending).toBe(true);
        expect(data.jobId).toBe('job-shot-1');
        expect(data.manifestId).toBe('fal-veo31');
        expect(data.modelId).toBe('veo-3.1');
        expect(typeof data.pollToken).toBe('string');
        expect(data.pollToken.length).toBeGreaterThan(0);
        expect(data.message).toMatch(/still being made/i);

        // Resume door: this pollToken must decode with the SAME shared helper
        // /api/studio-bridge uses — ONE door, not a second generate-video-only format.
        const { decodePollToken } = await import('@/lib/studio-bridge/poll-token');
        const decoded = decodePollToken(data.pollToken);
        expect(decoded.manifestId).toBe('fal-veo31');
        expect(decoded.pollUrl).toBe('https://example.com/poll/job-shot-1');
    });
});

// ─── Holes #2 and #3: video-router.ts rethrow behaviour ─────────────────
describe('Holes #2/#3: routeVideo never swallows or starts a second paid job', () => {
    let VIDEO_PROVIDERS: Record<string, any>;
    let routeVideo: typeof import('@/lib/ai/video-router').routeVideo;
    let JobStillRunningError: typeof import('@/lib/studio-bridge/routing').JobStillRunningError;

    beforeEach(async () => {
        vi.resetModules();
        vi.doUnmock('@/lib/ai/video-router');
        vi.doUnmock('@/lib/studio-bridge/routing');
        vi.doUnmock('@/lib/ai/key-bag');
        const vr = await import('@/lib/ai/video-router');
        const routing = await import('@/lib/studio-bridge/routing');
        VIDEO_PROVIDERS = vr.VIDEO_PROVIDERS as unknown as Record<string, any>;
        routeVideo = vr.routeVideo;
        JobStillRunningError = routing.JobStillRunningError;
    });

    afterEach(() => {
        delete VIDEO_PROVIDERS['t2185e90a-fake-a'];
        delete VIDEO_PROVIDERS['t2185e90a-fake-b'];
        delete VIDEO_PROVIDERS['t2185e90a-picked'];
    });

    it('legacy fallback loop: JobStillRunningError from the first provider is rethrown, second provider is NEVER called', async () => {
        const executeA = vi.fn().mockRejectedValue(new JobStillRunningError({
            jobId: 'job-a',
            manifestId: 'fake-a',
            pollUrl: 'https://example.com/poll/job-a',
            sent: null,
            message: 'Still being made.',
        }));
        const executeB = vi.fn().mockResolvedValue({
            provider: 'fake-b', capability: 'extend-video', videoUrl: 'https://example.com/b.mp4',
            durationSec: 5, resolution: '1080p', cost: 1,
        });
        VIDEO_PROVIDERS['t2185e90a-fake-a'] = {
            capabilities: ['extend-video'], maxDuration: 999, resolutions: ['1080p'],
            priority: 1, apiKeyEnvVar: 'T2185E90A_FAKE_A_KEY', execute: executeA,
        };
        VIDEO_PROVIDERS['t2185e90a-fake-b'] = {
            capabilities: ['extend-video'], maxDuration: 999, resolutions: ['1080p'],
            priority: 2, apiKeyEnvVar: 'T2185E90A_FAKE_B_KEY', execute: executeB,
        };

        const keyBag = { T2185E90A_FAKE_A_KEY: 'x', T2185E90A_FAKE_B_KEY: 'y' };
        await expect(
            routeVideo({ capability: 'extend-video', prompt: 'extend this shot' }, keyBag),
        ).rejects.toBeInstanceOf(JobStillRunningError);

        expect(executeA).toHaveBeenCalledTimes(1);
        // The money bug: a second paid job must NEVER be started for the same shot.
        expect(executeB).not.toHaveBeenCalled();
    });

    it('picked-engine path: JobStillRunningError is rethrown as the SAME class, never wrapped in a generic Error', async () => {
        const execute = vi.fn().mockRejectedValue(new JobStillRunningError({
            jobId: 'job-picked-1',
            manifestId: 'fake-picked',
            pollUrl: 'https://example.com/poll/job-picked-1',
            sent: null,
            message: 'Still being made.',
        }));
        VIDEO_PROVIDERS['t2185e90a-picked'] = {
            capabilities: ['extend-video'], maxDuration: 999, resolutions: ['1080p'],
            priority: 1, apiKeyEnvVar: 'T2185E90A_PICKED_KEY', execute,
        };

        const keyBag = { T2185E90A_PICKED_KEY: 'x' };
        let caught: unknown;
        try {
            await routeVideo({ capability: 'extend-video', prompt: 'x', preferredProvider: 't2185e90a-picked' }, keyBag);
        } catch (e) {
            caught = e;
        }
        expect(caught).toBeInstanceOf(JobStillRunningError);
        expect((caught as Error).message).not.toMatch(/failed:/);
        expect((caught as InstanceType<typeof JobStillRunningError>).jobId).toBe('job-picked-1');
    });
});

// ─── Hole #3 (caller side): picture-actions.ts must throw loudly on pending ──
describe('Hole #3: a direct /api/studio-bridge caller treats pending:true as a loud error', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.doUnmock('@/lib/ai/video-router');
        vi.doUnmock('@/lib/studio-bridge/routing');
        vi.doUnmock('@/lib/ai/key-bag');
        vi.doMock('@/lib/providerStore', () => ({ getProviderConfig: () => ({}) }));
        vi.doMock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));
        vi.doMock('@/lib/fetchAI', () => ({ recordUsageFromResponse: vi.fn() }));
        vi.doMock('@/lib/image-utils', () => ({
            ensureDataUrl: (s: string) => s,
            imageUrlToDataUrlForApi: async (s: string) => s,
        }));
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                pending: true,
                jobId: 'job-pic-1',
                manifestId: 'fal-upscaler',
                pollToken: 'opaque-token',
                message: 'Still being made — check back shortly.',
            }),
        }));
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('postBridge()-backed upscalePicture() throws the server message, never "returned no image"', async () => {
        const { upscalePicture } = await import('@/lib/image-tools/picture-actions');
        await expect(
            upscalePicture({
                source: 'data:image/png;base64,aGVsbG8=',
                scale: 2,
                engine: undefined,
            } as any),
        ).rejects.toThrow(/still being made/i);
    });
});
