/* ═══════════════════════════════════════════════════════════════
   fal-minimax-h3-max-aisdk.test.ts — asyncLifecycle routing between
   the aisdk-fal sender (text-to-video) and fal-queue.ts (image-to-video)
   (spike t_8495f5bc → t_12dcc91b).

   `@fal-ai/client` is mocked (i2v lane, unchanged). `@ai-sdk/fal`/`ai7`
   run FOR REAL (t2v lane) with only the global `fetch` mocked — no
   network, no paid calls, fake keys only.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const createFalClient = vi.fn();
vi.mock('@fal-ai/client', () => ({
    createFalClient: (...args: unknown[]) => createFalClient(...args),
    fal: { config: vi.fn() },
}));

import { FAL_MINIMAX_H3_MAX_MANIFEST as manifest, __setAisdkT2vEnabledForTest } from '@/lib/studio-bridge/manifests/fal-minimax-h3-max';
import type { VideoGenerationRequest } from '@/lib/studio-bridge/types';

const FAKE_KEY = 'fal-user-bag-key-1234567890';
const T2V_URL = 'https://queue.fal.run/minimax/h3-max/text-to-video';

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
    createFalClient.mockReset();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    __setAisdkT2vEnabledForTest(false); // never leak the forced-true flag into another test
});

describe('fal-minimax-h3-max asyncLifecycle — text-to-video via aisdk-fal (AISDK_T2V_ENABLED forced true)', () => {
    beforeEach(() => {
        __setAisdkT2vEnabledForTest(true);
    });

    const combos: Array<{ name: string; req: VideoGenerationRequest }> = [
        { name: 'defaults', req: { type: 'video', capability: 'text-to-video', prompt: 'a red panda skateboarding' } },
        { name: '1080p/9:16/10s', req: { type: 'video', capability: 'text-to-video', prompt: 'a lighthouse at dusk', duration: 10, resolution: '1080p', aspectRatio: '9:16' } },
        { name: '480p-floor/21:9/15s', req: { type: 'video', capability: 'text-to-video', prompt: 'drone shot over canyon', duration: 15, aspectRatio: '21:9' } },
    ];

    for (const combo of combos) {
        it(`submit() sends the exact requestTransformer body to the real queue URL — ${combo.name}`, async () => {
            // Build the body the OLD direct-fetch path would have POSTed
            // (same requestTransformer either way) — this is "today's door".
            const expected = manifest.requestTransformer(combo.req);
            const expectedBody = { ...(expected.body as Record<string, unknown>) };
            delete expectedBody._endpoint;

            let captured: unknown;
            const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = typeof input === 'string' ? input : input.toString();
                if (url === T2V_URL) {
                    captured = JSON.parse(init?.body as string);
                    return jsonResponse({
                        request_id: 'req-1',
                        response_url: `${T2V_URL}/requests/req-1`,
                        status_url: `${T2V_URL}/requests/req-1/status`,
                    });
                }
                throw new Error(`unexpected fetch to ${url}`);
            });
            vi.stubGlobal('fetch', fetchMock);

            // submit() mutates the body it's given (_endpoint marker is read
            // and stripped) — pass a fresh transform, same as routing.ts does.
            const freshBody = manifest.requestTransformer(combo.req).body as Record<string, unknown>;
            const result = await manifest.asyncLifecycle!.submit(freshBody, FAKE_KEY);

            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect((fetchMock.mock.calls[0][0] as string | URL).toString()).toBe(T2V_URL);
            expect(captured).toMatchObject({ ...expectedBody, seed: expect.any(Number) });
            // Every field EXCEPT seed (freshly randomized per requestTransformer
            // call, by design — not a byte-identity target) must match exactly.
            const { seed: _expectedSeed, ...expectedRest } = expectedBody;
            const { seed: _capturedSeed, ...capturedRest } = captured as Record<string, unknown>;
            expect(capturedRest).toEqual(expectedRest);
            expect(createFalClient).not.toHaveBeenCalled(); // t2v never touches the fal-queue.ts door
            expect(result.pollUrl).toContain('aisdk|||');
            // IDENTITY BY ID: jobId is fal's real request id, not the shared
            // endpoint — carries `${requestId}|${endpoint}` so the EXISTING
            // cancel() (unchanged, splits on '|') can route through falQueue.
            expect(result.jobId).toBe('req-1|minimax/h3-max/text-to-video');
        });
    }

    it('poll() routes an aisdk pollUrl to the sender and maps done:true', async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = typeof input === 'string' ? input : input.toString();
            if (url === `${T2V_URL}/requests/req-2`) {
                return jsonResponse({ video: { url: 'https://cdn.fal.run/out-2.mp4' } });
            }
            throw new Error(`unexpected fetch to ${url}`);
        });
        vi.stubGlobal('fetch', fetchMock);

        const pollUrl = 'aisdk|||' + JSON.stringify({
            endpoint: 'minimax/h3-max/text-to-video',
            operation: { responseUrl: `${T2V_URL}/requests/req-2`, submitUrl: T2V_URL },
        });
        const result = await manifest.asyncLifecycle!.poll(pollUrl, FAKE_KEY);
        expect(result).toEqual({ done: true, result: { video: { url: 'https://cdn.fal.run/out-2.mp4' } } });
        expect(createFalClient).not.toHaveBeenCalled();
    });

    it('poll() throws loudly (not a silent done:false) when the aisdk lane fails', async () => {
        const fetchMock = vi.fn(async () =>
            new Response(JSON.stringify({ error: { message: 'NSFW content detected', code: 422 } }), {
                status: 422,
                headers: { 'Content-Type': 'application/json' },
            }),
        );
        vi.stubGlobal('fetch', fetchMock);

        const pollUrl = 'aisdk|||' + JSON.stringify({
            endpoint: 'minimax/h3-max/text-to-video',
            operation: { responseUrl: `${T2V_URL}/requests/req-3`, submitUrl: T2V_URL },
        });
        await expect(manifest.asyncLifecycle!.poll(pollUrl, FAKE_KEY)).rejects.toThrow(/aisdk/);
    });
});

describe('fal-minimax-h3-max asyncLifecycle — image-to-video stays on fal-queue.ts', () => {
    it('submit() for i2v never touches global fetch or the aisdk sender', async () => {
        const fetchMock = vi.fn(async () => {
            throw new Error('i2v must not call fetch directly — it goes through @fal-ai/client');
        });
        vi.stubGlobal('fetch', fetchMock);

        const client = { queue: { submit: vi.fn().mockResolvedValue({ request_id: 'req-i2v-1' }) } };
        createFalClient.mockReturnValue(client);

        const req: VideoGenerationRequest = {
            type: 'video', capability: 'image-to-video', prompt: 'animate it', firstFrame: 'https://x/a.jpg',
        };
        const body = manifest.requestTransformer(req).body as Record<string, unknown>;
        const result = await manifest.asyncLifecycle!.submit(body, FAKE_KEY);

        expect(createFalClient).toHaveBeenCalledWith({ credentials: FAKE_KEY });
        expect(client.queue.submit).toHaveBeenCalledWith(
            'minimax/h3-max/image-to-video',
            expect.objectContaining({ input: expect.objectContaining({ image_url: 'https://x/a.jpg' }) }),
        );
        expect(fetchMock).not.toHaveBeenCalled();
        expect(result.pollUrl).not.toContain('aisdk|||');
    });
});

describe('fal-minimax-h3-max asyncLifecycle — AISDK_T2V_ENABLED default/false behavior', () => {
    it('with the flag false, t2v submit goes through falQueue (unchanged wire) even though endpoint matches the aisdk lane', async () => {
        // Flag defaults to false (afterEach above always resets it too) —
        // do NOT force it true in this describe block.
        const fetchMock = vi.fn(async () => {
            throw new Error('with the flag false, t2v must never touch global fetch directly — it must go through @fal-ai/client, same as i2v');
        });
        vi.stubGlobal('fetch', fetchMock);

        const client = { queue: { submit: vi.fn().mockResolvedValue({ request_id: 'req-t2v-fallback-1' }) } };
        createFalClient.mockReturnValue(client);

        const req: VideoGenerationRequest = {
            type: 'video', capability: 'text-to-video', prompt: 'a red panda skateboarding',
        };
        const body = manifest.requestTransformer(req).body as Record<string, unknown>;
        const result = await manifest.asyncLifecycle!.submit(body, FAKE_KEY);

        expect(fetchMock).not.toHaveBeenCalled();
        expect(createFalClient).toHaveBeenCalledWith({ credentials: FAKE_KEY });
        expect(client.queue.submit).toHaveBeenCalledWith(
            'minimax/h3-max/text-to-video',
            expect.objectContaining({ input: expect.objectContaining({ prompt: 'a red panda skateboarding' }) }),
        );
        expect(result.pollUrl).not.toContain('aisdk|||');
    });
});

describe('fal-minimax-h3-max asyncLifecycle — cancel (CANCEL fix, item 2)', () => {
    it('cancel on an aisdk-lane jobId hits fal\'s cancel for that request id, through the SAME falQueue door the old lane uses', async () => {
        const cancel = vi.fn().mockResolvedValue(undefined);
        const client = { queue: { cancel } };
        createFalClient.mockReturnValue(client);

        // jobId shape produced by submit() on the aisdk lane: `${requestId}|${endpoint}`
        // (IDENTITY BY ID fix) — the manifest's cancel() is UNCHANGED code; it
        // already splits on '|' and calls falQueue(key, endpoint).cancel(requestId)
        // for the old lane, so an aisdk-lane jobId routes through the exact same path.
        await manifest.asyncLifecycle!.cancel!('req-cancel-1|minimax/h3-max/text-to-video', FAKE_KEY);

        expect(createFalClient).toHaveBeenCalledWith({ credentials: FAKE_KEY });
        expect(cancel).toHaveBeenCalledWith('minimax/h3-max/text-to-video', { requestId: 'req-cancel-1' });
    });

    it('cancel on an old-lane (falQueue) jobId is unaffected — same code path, same assertion shape', async () => {
        const cancel = vi.fn().mockResolvedValue(undefined);
        const client = { queue: { cancel } };
        createFalClient.mockReturnValue(client);

        await manifest.asyncLifecycle!.cancel!('req-cancel-2|minimax/h3-max/image-to-video', FAKE_KEY);

        expect(cancel).toHaveBeenCalledWith('minimax/h3-max/image-to-video', { requestId: 'req-cancel-2' });
    });
});
