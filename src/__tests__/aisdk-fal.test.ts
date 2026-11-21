/* ═══════════════════════════════════════════════════════════════
   aisdk-fal.test.ts — ai7 + @ai-sdk/fal official fetch-override sender
   (spike t_8495f5bc → t_12dcc91b).

   `@ai-sdk/fal` and `ai7` run FOR REAL here (not mocked) — only the
   global `fetch` is mocked, no network, no paid calls, fake keys only.
   This is the point of the spike: prove the REAL package, driven
   through its own supported `createFal({ fetch })` override, lands on
   the right URL for a 3rd-party-org endpoint.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    buildFalFetch,
    falVideoSender,
    startJob,
    jobStatus,
} from '@/lib/studio-bridge/senders/aisdk-fal';

const FAKE_KEY = 'fal-user-bag-key-1234567890';
const T2V_ENDPOINT = 'minimax/h3-max/text-to-video';
const WRONG_URL = 'https://queue.fal.run/fal-ai/minimax/h3-max/text-to-video';
const RIGHT_URL = 'https://queue.fal.run/minimax/h3-max/text-to-video';

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

beforeEach(() => {
    vi.restoreAllMocks();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('buildFalFetch — URL rewrite', () => {
    it('rewrites ONLY the exact wrong submit URL for a 3rd-party-org endpoint', async () => {
        const real = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
        const fetch = buildFalFetch(T2V_ENDPOINT, real as unknown as typeof globalThis.fetch);

        await fetch(WRONG_URL, { method: 'POST' });

        expect(real).toHaveBeenCalledTimes(1);
        expect(real.mock.calls[0][0]).toBe(RIGHT_URL);
    });

    it('keeps the webhook query string when rewriting', async () => {
        const real = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
        const fetch = buildFalFetch(T2V_ENDPOINT, real as unknown as typeof globalThis.fetch);

        await fetch(`${WRONG_URL}?fal_webhook=https%3A%2F%2Fexample.com%2Fhook`, { method: 'POST' });

        expect(real.mock.calls[0][0]).toBe(`${RIGHT_URL}?fal_webhook=https%3A%2F%2Fexample.com%2Fhook`);
    });

    it('passes a fal-ai/-prefixed endpoint through untouched (wrong URL === right URL)', async () => {
        const real = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
        const endpoint = 'fal-ai/kling-video/v4/pro/text-to-video';
        const fetch = buildFalFetch(endpoint, real as unknown as typeof globalThis.fetch);
        const url = 'https://queue.fal.run/fal-ai/kling-video/v4/pro/text-to-video';

        await fetch(url, { method: 'POST' });

        expect(real.mock.calls[0][0]).toBe(url);
    });

    it('passes every OTHER URL (status/result) through completely untouched', async () => {
        const real = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
        const fetch = buildFalFetch(T2V_ENDPOINT, real as unknown as typeof globalThis.fetch);
        const statusUrl = 'https://queue.fal.run/minimax/h3-max/requests/req-1/status';

        await fetch(statusUrl, { method: 'GET' });

        expect(real.mock.calls[0][0]).toBe(statusUrl);
    });
});

describe('falVideoSender — BYOK', () => {
    it('throws loudly on an empty API key, never reads process.env', () => {
        const envSpy = vi.spyOn(process, 'env', 'get');
        expect(() => falVideoSender(T2V_ENDPOINT, '')).toThrow(/missing fal API key/);
        expect(envSpy).not.toHaveBeenCalled();
    });

    it('throws loudly on a missing endpoint', () => {
        expect(() => falVideoSender('', FAKE_KEY)).toThrow(/missing fal endpoint/);
    });

    it('builds a video model for a valid endpoint + key, never touching process.env', () => {
        const envSpy = vi.spyOn(process, 'env', 'get');
        const model = falVideoSender(T2V_ENDPOINT, FAKE_KEY);
        expect(model).toBeDefined();
        expect(envSpy).not.toHaveBeenCalled();
    });
});

describe('startJob / jobStatus — Bridge asyncLifecycle shape, 3 settings combos', () => {
    const combos: Array<{ name: string; fal: Record<string, unknown> }> = [
        {
            name: 'default 5s/768P/16:9',
            fal: {
                prompt: 'a red panda skateboarding',
                duration: 5,
                resolution: '768P',
                aspect_ratio: '16:9',
                prompt_expansion_mode: 'disabled',
                enable_safety_checker: true,
                sync_mode: false,
                seed: 123456,
            },
        },
        {
            name: '1080P/9:16/balanced rewrite',
            fal: {
                prompt: 'a lighthouse at dusk',
                duration: 10,
                resolution: '1080P',
                aspect_ratio: '9:16',
                prompt_expansion_mode: 'balanced',
                enable_safety_checker: true,
                sync_mode: false,
                seed: 777,
            },
        },
        {
            name: '480P/21:9/safety off/sync on',
            fal: {
                prompt: 'drone shot over canyon',
                duration: 15,
                resolution: '480P',
                aspect_ratio: '21:9',
                prompt_expansion_mode: 'quality',
                enable_safety_checker: false,
                sync_mode: true,
                seed: 42,
            },
        },
    ];

    for (const combo of combos) {
        it(`submit URL + JSON body match today's door exactly — ${combo.name}`, async () => {
            const capturedBodies: unknown[] = [];
            const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
                const url = typeof input === 'string' ? input : input.toString();
                if (url === RIGHT_URL) {
                    capturedBodies.push(JSON.parse(init?.body as string));
                    return jsonResponse({
                        request_id: 'req-1',
                        response_url: `${RIGHT_URL}/requests/req-1`,
                        status_url: `${RIGHT_URL}/requests/req-1/status`,
                    });
                }
                throw new Error(`unexpected fetch to ${url}`);
            });
            vi.stubGlobal('fetch', fetchMock);

            const { jobId, pollUrl } = await startJob(T2V_ENDPOINT, FAKE_KEY, {
                prompt: combo.fal.prompt as string,
                providerOptions: { fal: combo.fal },
            });

            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect((fetchMock.mock.calls[0][0] as string | URL).toString()).toBe(RIGHT_URL);
            // Byte-identical body: exactly the wire fields we forced via
            // providerOptions.fal, nothing more (no `s`-suffixed duration,
            // no stray top-level fields the SDK would otherwise compute).
            expect(capturedBodies[0]).toEqual(combo.fal);
            expect((capturedBodies[0] as Record<string, unknown>).duration).toBe(combo.fal.duration);
            expect(typeof (capturedBodies[0] as Record<string, unknown>).duration).toBe('number');

            expect(jobId).toBe('req-1');
            expect(pollUrl).toContain(T2V_ENDPOINT);
        });
    }

    it('two startJob calls with different fal request ids get two different jobIds, each equal to its request id', async () => {
        let n = 0;
        const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = typeof input === 'string' ? input : input.toString();
            if (url === RIGHT_URL) {
                n += 1;
                const reqId = `req-distinct-${n}`;
                return jsonResponse({
                    request_id: reqId,
                    response_url: `${RIGHT_URL}/requests/${reqId}`,
                    status_url: `${RIGHT_URL}/requests/${reqId}/status`,
                });
            }
            throw new Error(`unexpected fetch to ${url} (init=${JSON.stringify(init)})`);
        });
        vi.stubGlobal('fetch', fetchMock);

        const opts = { prompt: 'x', providerOptions: { fal: { prompt: 'x' } } };
        const first = await startJob(T2V_ENDPOINT, FAKE_KEY, opts);
        const second = await startJob(T2V_ENDPOINT, FAKE_KEY, opts);

        expect(first.jobId).toBe('req-distinct-1');
        expect(second.jobId).toBe('req-distinct-2');
        expect(first.jobId).not.toBe(second.jobId);
    });

    it('startJob throws loudly (never falls back to the endpoint) when responseUrl is unparseable', async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = typeof input === 'string' ? input : input.toString();
            if (url === RIGHT_URL) {
                // fal's own response is missing a parseable request id segment.
                return jsonResponse({ request_id: 'req-bad', response_url: `${RIGHT_URL}/no-requests-segment`, status_url: `${RIGHT_URL}/status` });
            }
            throw new Error(`unexpected fetch to ${url}`);
        });
        vi.stubGlobal('fetch', fetchMock);

        await expect(
            startJob(T2V_ENDPOINT, FAKE_KEY, { prompt: 'x', providerOptions: { fal: { prompt: 'x' } } }),
        ).rejects.toThrow(/could not parse fal's request id/);
    });

    it('maps a pending status to { done: false }', async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = typeof input === 'string' ? input : input.toString();
            if (url === `${RIGHT_URL}/requests/req-9`) {
                // fal signals "still running" via a non-2xx body carrying this
                // exact detail string — see @ai-sdk/fal's fetchStatus().
                return new Response(JSON.stringify({ detail: 'Request is still in progress' }), {
                    status: 400,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            throw new Error(`unexpected fetch to ${url}`);
        });
        vi.stubGlobal('fetch', fetchMock);

        const pollUrl = JSON.stringify({
            endpoint: T2V_ENDPOINT,
            operation: { responseUrl: `${RIGHT_URL}/requests/req-9`, submitUrl: RIGHT_URL },
        });
        const result = await jobStatus(pollUrl, FAKE_KEY);
        expect(result).toEqual({ done: false });
    });

    it('maps a completed status to { done: true, result: { video: { url } } }', async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = typeof input === 'string' ? input : input.toString();
            if (url === `${RIGHT_URL}/requests/req-10`) {
                return jsonResponse({ video: { url: 'https://cdn.fal.run/out-10.mp4' } });
            }
            throw new Error(`unexpected fetch to ${url}`);
        });
        vi.stubGlobal('fetch', fetchMock);

        const pollUrl = JSON.stringify({
            endpoint: T2V_ENDPOINT,
            operation: { responseUrl: `${RIGHT_URL}/requests/req-10`, submitUrl: RIGHT_URL },
        });
        const result = await jobStatus(pollUrl, FAKE_KEY);
        expect(result).toEqual({ done: true, result: { video: { url: 'https://cdn.fal.run/out-10.mp4' } } });
    });

    it('throws loudly on a failed status, never swallowed', async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = typeof input === 'string' ? input : input.toString();
            if (url === `${RIGHT_URL}/requests/req-11`) {
                return new Response(JSON.stringify({ error: { message: 'NSFW content detected', code: 422 } }), {
                    status: 422,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            throw new Error(`unexpected fetch to ${url}`);
        });
        vi.stubGlobal('fetch', fetchMock);

        const pollUrl = JSON.stringify({
            endpoint: T2V_ENDPOINT,
            operation: { responseUrl: `${RIGHT_URL}/requests/req-11`, submitUrl: RIGHT_URL },
        });
        await expect(jobStatus(pollUrl, FAKE_KEY)).rejects.toThrow(/aisdk-fal video job failed/);
    });

    it('a fal-ai/-prefixed endpoint (e.g. kling-video) also lands on the right URL', async () => {
        const endpoint = 'fal-ai/kling-video/v4/pro/text-to-video';
        const url = 'https://queue.fal.run/fal-ai/kling-video/v4/pro/text-to-video';
        const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const u = typeof input === 'string' ? input : input.toString();
            if (u === url) {
                return jsonResponse({
                    request_id: 'req-12',
                    response_url: `${url}/requests/req-12`,
                    status_url: `${url}/requests/req-12/status`,
                });
            }
            throw new Error(`unexpected fetch to ${u} (init=${JSON.stringify(init)})`);
        });
        vi.stubGlobal('fetch', fetchMock);

        await startJob(endpoint, FAKE_KEY, { prompt: 'x', providerOptions: { fal: { prompt: 'x' } } });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect((fetchMock.mock.calls[0][0] as string | URL).toString()).toBe(url);
    });
});
