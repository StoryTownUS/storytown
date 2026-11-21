/* ═══════════════════════════════════════════════════════════════
   fal-queue.test.ts — the ONE fal door (card t_a77a3f29, step 2).

   Proves the contract every fal manifest now relies on:
     - a NEW client per call, created with the PASSED key (BYOK),
     - the module-global `fal.config()` is never used as a shortcut,
     - `process.env` is never read — not even to fall back,
     - cancel targets the SAME endpoint the job was submitted to,
     - errors are loud (status + verbatim body), never swallowed.

   `@fal-ai/client` is mocked — no network, no paid calls, fake keys only.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const createFalClient = vi.fn();
const globalConfig = vi.fn();

vi.mock('@fal-ai/client', () => ({
    createFalClient: (...args: unknown[]) => createFalClient(...args),
    fal: { config: (...args: unknown[]) => globalConfig(...args) },
}));

import { falQueue, resolveEndpointFromUrls, takeEndpointMarker } from '@/lib/studio-bridge/fal-queue';

const USER_KEY = 'fal-user-bag-key-1234567890';
const ENDPOINT = 'fal-ai/kling-video/v3/pro/image-to-video';

/** A fake fal client whose queue methods are per-test spies. */
function makeClient(overrides: Record<string, unknown> = {}) {
    const client = {
        queue: {
            submit: vi.fn(),
            status: vi.fn(),
            result: vi.fn(),
            cancel: vi.fn(),
            ...overrides,
        },
    };
    createFalClient.mockReturnValue(client);
    return client;
}

beforeEach(() => {
    createFalClient.mockReset();
    globalConfig.mockReset();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('falQueue — BYOK client construction', () => {
    it('creates a NEW client per call with the PASSED key as credentials', () => {
        const c1 = makeClient();
        falQueue(USER_KEY, ENDPOINT);
        falQueue(USER_KEY, ENDPOINT);
        // Two calls → two clients, each bound to the caller's key.
        expect(createFalClient).toHaveBeenCalledTimes(2);
        expect(c1).toBeDefined();
        expect(createFalClient.mock.calls[0][0]).toEqual({ credentials: USER_KEY });
        expect(createFalClient.mock.calls[1][0]).toEqual({ credentials: USER_KEY });
    });

    it('never uses the module-global fal.config()', () => {
        makeClient();
        falQueue(USER_KEY, ENDPOINT);
        expect(globalConfig).not.toHaveBeenCalled();
    });

    it('never reads process.env (no env key can leak in)', async () => {
        const envSpy = vi.spyOn(process, 'env', 'get');
        const client = makeClient();
        client.queue.submit.mockResolvedValue({ request_id: 'req-env' });
        await falQueue(USER_KEY, ENDPOINT).submit({ prompt: 'x' });
        expect(envSpy).not.toHaveBeenCalled();
    });

    it('throws loudly when the key is missing (BYOK — never a server fallback)', () => {
        expect(() => falQueue('', ENDPOINT)).toThrow(/missing API key/);
        expect(createFalClient).not.toHaveBeenCalled();
    });
});

describe('falQueue.submit', () => {
    it('posts the input to the endpoint and returns the job handle', async () => {
        const client = makeClient();
        client.queue.submit.mockResolvedValue({
            request_id: 'req-1',
            status_url: `https://queue.fal.run/${ENDPOINT}/requests/req-1/status`,
            response_url: `https://queue.fal.run/${ENDPOINT}/requests/req-1/response`,
        });

        const handle = await falQueue(USER_KEY, ENDPOINT).submit({ prompt: 'a red panda' });

        expect(client.queue.submit).toHaveBeenCalledWith(ENDPOINT, {
            input: { prompt: 'a red panda' },
            method: 'post',
        });
        expect(handle.requestId).toBe('req-1');
        expect(handle.endpoint).toBe(ENDPOINT);
        expect(handle.statusUrl).toContain('/requests/req-1/status');
        expect(handle.responseUrl).toContain('/requests/req-1/response');
    });

    it('derives status/response URLs when fal returns only a request id', async () => {
        const client = makeClient();
        client.queue.submit.mockResolvedValue({ request_id: 'req-2' });

        const handle = await falQueue(USER_KEY, ENDPOINT).submit({ prompt: 'x' });

        expect(handle.statusUrl).toBe(`https://queue.fal.run/${ENDPOINT}/requests/req-2/status`);
        expect(handle.responseUrl).toBe(`https://queue.fal.run/${ENDPOINT}/requests/req-2/response`);
        // No fal-returned URLs → the passed endpoint is kept verbatim.
        expect(handle.registeredEndpoint).toBe(ENDPOINT);
    });

    it('rethrows a loud error carrying the HTTP status and upstream body', async () => {
        const client = makeClient();
        client.queue.submit.mockRejectedValue(
            Object.assign(new Error('Unauthorized'), {
                status: 401,
                body: '{"detail":"Invalid API key"}',
            }),
        );

        await expect(falQueue(USER_KEY, ENDPOINT).submit({ prompt: 'x' })).rejects.toThrow(
            /fal queue submit \(fal-ai\/kling-video\/v3\/pro\/image-to-video\) failed \(HTTP 401\).*Invalid API key/s,
        );
    });

    it('throws loudly when fal returns no request_id', async () => {
        const client = makeClient();
        client.queue.submit.mockResolvedValue({});
        await expect(falQueue(USER_KEY, ENDPOINT).submit({ prompt: 'x' })).rejects.toThrow(/no request_id/);
    });
});

describe('falQueue.status / result', () => {
    it('status reports the raw fal status and a derived response URL', async () => {
        const client = makeClient();
        client.queue.status.mockResolvedValue({ status: 'IN_QUEUE' });

        const st = await falQueue(USER_KEY, ENDPOINT).status('req-3');

        expect(client.queue.status).toHaveBeenCalledWith(ENDPOINT, { requestId: 'req-3', logs: false });
        expect(st.status).toBe('IN_QUEUE');
        expect(st.responseUrl).toBe(`https://queue.fal.run/${ENDPOINT}/requests/req-3/response`);
        expect(st.errorDetail).toBeUndefined();
    });

    it('status surfaces error + detail verbatim on FAILED', async () => {
        const client = makeClient();
        client.queue.status.mockResolvedValue({
            status: 'FAILED',
            error: { message: 'NSFW content detected' },
            detail: 'prompt rejected',
        });

        const st = await falQueue(USER_KEY, ENDPOINT).status('req-4');

        expect(st.status).toBe('FAILED');
        expect(st.errorDetail).toContain('NSFW content detected');
        expect(st.errorDetail).toContain('prompt rejected');
    });

    it('status rethrows loudly (never a silent done:false)', async () => {
        const client = makeClient();
        client.queue.status.mockRejectedValue(Object.assign(new Error('boom'), { status: 503 }));
        await expect(falQueue(USER_KEY, ENDPOINT).status('req-5')).rejects.toThrow(/failed \(HTTP 503\)/);
    });

    it('result returns the fal payload and rethrows loudly on failure', async () => {
        const client = makeClient();
        client.queue.result.mockResolvedValue({ data: { video: { url: 'https://cdn.fal.run/out.mp4' } }, requestId: 'req-6' }); // real @fal-ai/client Result<T> shape
        await expect(falQueue(USER_KEY, ENDPOINT).result('req-6')).resolves.toEqual({
            video: { url: 'https://cdn.fal.run/out.mp4' },
        });
        expect(client.queue.result).toHaveBeenCalledWith(ENDPOINT, { requestId: 'req-6' });

        client.queue.result.mockRejectedValue(Object.assign(new Error('nope'), { status: 404 }));
        await expect(falQueue(USER_KEY, ENDPOINT).result('req-7')).rejects.toThrow(/failed \(HTTP 404\)/);
    });
});

describe('falQueue.cancel — the wrong-cancel bug', () => {
    it('cancels on the SAME endpoint the job was submitted to', async () => {
        const client = makeClient();
        client.queue.submit.mockResolvedValue({ request_id: 'req-8' });
        client.queue.cancel.mockResolvedValue(undefined);

        const queue = falQueue(USER_KEY, ENDPOINT);   // image-to-video
        await queue.submit({ prompt: 'x' });
        await queue.cancel('req-8');

        // The old code hardcoded `…/text-to-video/requests/<id>/cancel`.
        expect(client.queue.cancel).toHaveBeenCalledTimes(1);
        expect(client.queue.cancel).toHaveBeenCalledWith(ENDPOINT, { requestId: 'req-8' });
        expect(client.queue.cancel.mock.calls[0][0]).toBe(ENDPOINT);
    });

    it('is loud: a cancel failure throws (routing folds it into the error the user sees → Bell)', async () => {
        const client = makeClient();
        client.queue.cancel.mockRejectedValue(new Error('already finished'));
        await expect(falQueue(USER_KEY, ENDPOINT).cancel('req-9')).rejects.toThrow(/cancel/);
    });
});

describe('fal-queue helpers', () => {
    it('resolveEndpointFromUrls prefers the endpoint fal actually scoped the request to', () => {
        // fal normalises a 4-segment kling id to its 3-segment registered form.
        const scoped = 'https://queue.fal.run/fal-ai/kling-video/requests/req-1/status';
        expect(resolveEndpointFromUrls('fal-ai/kling-video/v3/pro/text-to-video', scoped))
            .toBe('fal-ai/kling-video');
        // No URLs → fall back to the passed endpoint.
        expect(resolveEndpointFromUrls(ENDPOINT, undefined, undefined)).toBe(ENDPOINT);
    });

    it('takeEndpointMarker reads and strips the internal _endpoint marker', () => {
        const body: Record<string, unknown> = { prompt: 'x', _endpoint: ENDPOINT };
        expect(takeEndpointMarker(body)).toBe(ENDPOINT);
        expect(body._endpoint).toBeUndefined();
        expect(takeEndpointMarker({ prompt: 'x' })).toBeNull();
    });
});
