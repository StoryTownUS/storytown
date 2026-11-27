/* ═══════════════════════════════════════════════════════════════
   t_98e415b6 — BRIDGE: resume door tells "the maker failed the job" apart
   from "couldn't check right now".

   Tool cards (Matte) keep a pending paid job on ANY thrown poll error
   (correct for a network blip) — but when the MAKER reports the job FAILED,
   the card must be able to tell the two apart and stop polling. Proves:
     1. A `{ jobFailed: true, error }` (HTTP 422) poll response →
        `pollBridgeJobOnce` throws `BridgeJobFailedError` carrying the
        maker's own text (and jobId, when present).
     2. A plain 500 (no `jobFailed`) → a plain `Error`, NOT `BridgeJobFailedError`.
     3. A rejected fetch (network blip) → a plain `Error`, NOT `BridgeJobFailedError`.
     4. A still-pending poll response (`{ done: false }`) → returned as a plain
        object exactly as today — no throw at all.

   t_2abe1613 — REVIEW FIX: only a job the MAKER failed counts as failed. The
   block below exercises the REAL route.ts `mode:'poll'` handler (not just a
   mocked fetch response) against a mock asyncLifecycle manifest, proving:
     5. `poll()` throws `ProviderJobFailedError` → route answers HTTP 422
        `{jobFailed:true}` → the client's `pollBridgeJobOnce` throws
        `BridgeJobFailedError`.
     6. `poll()` throws a plain `Error` (e.g. a result-fetch blip AFTER the
        maker already reported COMPLETED/billed) → route does NOT answer
        jobFailed — it falls through to the generic 500 handler — and the
        client throws a plain `Error`, never `BridgeJobFailedError`.
     7. A static scan: every manifest file whose `poll()` checks a maker
        terminal-failure status throws `ProviderJobFailedError` there, never
        a plain `Error`.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { NextRequest } from 'next/server';
import { pollBridgeJobOnce, BridgeJobFailedError } from '@/lib/studio-bridge/run-bridge-job';

const ORIGINAL_FETCH = global.fetch;

function mockFetchOnce(status: number, body: unknown) {
    global.fetch = vi.fn().mockResolvedValue({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    }) as unknown as typeof fetch;
}

function mockFetchReject(message: string) {
    global.fetch = vi.fn().mockRejectedValue(new Error(message)) as unknown as typeof fetch;
}

describe('pollBridgeJobOnce — maker-failed vs "couldn\'t check right now"', () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    afterEach(() => {
        global.fetch = ORIGINAL_FETCH;
    });

    it('maker-failed poll (jobFailed:true, HTTP 422) → BridgeJobFailedError with the maker\'s text', async () => {
        mockFetchOnce(422, { jobFailed: true, error: 'MiniMax H3 Max generation failed: content policy violation', jobId: 'req-123' });

        let caught: unknown;
        try {
            await pollBridgeJobOnce('poll-token', { FAL_KEY: 'k' });
        } catch (e) {
            caught = e;
        }

        expect(caught).toBeInstanceOf(BridgeJobFailedError);
        const err = caught as BridgeJobFailedError;
        expect(err.reason).toBe('MiniMax H3 Max generation failed: content policy violation');
        expect(err.message).toBe('MiniMax H3 Max generation failed: content policy violation');
        expect(err.jobId).toBe('req-123');
    });

    it('a plain HTTP 500 (no jobFailed) → plain Error, NOT BridgeJobFailedError', async () => {
        mockFetchOnce(500, { error: 'Internal server hiccup' });

        let caught: unknown;
        try {
            await pollBridgeJobOnce('poll-token', { FAL_KEY: 'k' });
        } catch (e) {
            caught = e;
        }

        expect(caught).toBeInstanceOf(Error);
        expect(caught).not.toBeInstanceOf(BridgeJobFailedError);
        expect((caught as Error).message).toBe('Internal server hiccup');
    });

    it('a rejected fetch (network blip) → plain Error, NOT BridgeJobFailedError', async () => {
        mockFetchReject('network down');

        let caught: unknown;
        try {
            await pollBridgeJobOnce('poll-token', { FAL_KEY: 'k' });
        } catch (e) {
            caught = e;
        }

        expect(caught).toBeInstanceOf(Error);
        expect(caught).not.toBeInstanceOf(BridgeJobFailedError);
        expect((caught as Error).message).toBe('network down');
    });

    it('still-pending poll (done:false) → returned as a plain object, no throw', async () => {
        mockFetchOnce(200, { done: false });

        const result = await pollBridgeJobOnce('poll-token', { FAL_KEY: 'k' });
        expect(result).toEqual({ done: false });
    });
});

/* ═══════════════════════════════════════════════════════════════
   t_2abe1613 — route.ts mode:'poll' end-to-end against a mock manifest.
   ═══════════════════════════════════════════════════════════════ */
const { pollMock } = vi.hoisted(() => ({ pollMock: vi.fn() }));

vi.mock('@/lib/studio-bridge/registry', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/studio-bridge/registry')>();
    const manifest = {
        id: 'mock-poll-failed-provider',
        name: 'Mock Poll-Failed Provider',
        organization: 'Mock',
        capabilities: ['text-to-video'],
        priority: 1,
        resolutions: ['1080p'],
        wireVerified: true,
        auth: {
            type: 'apiKey',
            envVar: 'MOCK_POLL_FAILED_API_KEY',
            clientField: 'mockKey',
            signupUrl: 'https://example.com',
            validate: async () => ({ ok: true }),
            injectAuth: (url: string, headers: Record<string, string>) => ({ url, headers }),
        },
        models: [{ id: 'mock-video-model', name: 'Mock Video Model', costPerUnit: 1, unit: 'per-video' }],
        requestTransformer: (req: unknown) => ({
            url: 'https://example.com/submit', method: 'POST', headers: {}, body: req,
        }),
        responseTransformer: (raw: unknown, req: { capability: string }) => ({
            provider: 'mock-poll-failed-provider',
            capability: req.capability,
            outputUrl: (raw as { url: string }).url,
            cost: 1,
        }),
        asyncLifecycle: { submit: vi.fn(), poll: pollMock },
        costEstimator: () => ({ min: 1, max: 1, unit: 'per video' }),
        errorMapper: () => ({ category: 'unknown', userMessage: 'mock error', retryable: false }),
    };
    return {
        ...actual,
        getProviderById: (id: string) => (id === manifest.id ? manifest : actual.getProviderById(id)),
        getProvidersForCapability: (...args: Parameters<typeof actual.getProvidersForCapability>) => [manifest, ...actual.getProvidersForCapability(...args)],
        getVerifiedProvidersForCapability: (...args: Parameters<typeof actual.getVerifiedProvidersForCapability>) => [manifest, ...actual.getVerifiedProvidersForCapability(...args)],
    };
});

describe('route.ts mode:"poll" — only ProviderJobFailedError becomes jobFailed:true (t_2abe1613)', () => {
    beforeEach(() => {
        pollMock.mockReset();
    });

    function buildPollRequest(pollToken: string) {
        return new NextRequest('http://localhost/api/studio-bridge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: 'poll', pollToken, providerKeys: { MOCK_POLL_FAILED_API_KEY: 'k' } }),
        });
    }

    async function makePollToken() {
        const { encodePollToken, trimReqForPollToken } = await import('@/lib/studio-bridge/poll-token');
        return encodePollToken({
            manifestId: 'mock-poll-failed-provider',
            pollUrl: 'https://example.com/poll/job-1',
            sent: null,
            req: trimReqForPollToken({ type: 'video', capability: 'text-to-video', prompt: 'x' } as never),
            submittedAt: Date.now(),
            generationId: 'job-1',
        });
    }

    it('poll() throws ProviderJobFailedError → route answers 422 {jobFailed:true} → client throws BridgeJobFailedError', async () => {
        const { ProviderJobFailedError } = await import('@/lib/studio-bridge/provider-job-failed');
        pollMock.mockRejectedValueOnce(new ProviderJobFailedError('Mock provider: content policy violation'));
        const { POST } = await import('@/app/api/studio-bridge/route');

        const pollToken = await makePollToken();
        const res = await POST(buildPollRequest(pollToken));
        expect(res.status).toBe(422);
        const json = await res.json();
        expect(json.jobFailed).toBe(true);
        expect(json.error).toBe('Mock provider: content policy violation');

        // Now prove the client side reacts correctly to this exact response shape.
        global.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 422,
            json: async () => json,
        }) as unknown as typeof fetch;
        let caught: unknown;
        try {
            await pollBridgeJobOnce(pollToken, { MOCK_POLL_FAILED_API_KEY: 'k' });
        } catch (e) {
            caught = e;
        } finally {
            global.fetch = ORIGINAL_FETCH;
        }
        expect(caught).toBeInstanceOf(BridgeJobFailedError);
        expect((caught as BridgeJobFailedError).reason).toBe('Mock provider: content policy violation');
    });

    it('poll() throws a plain Error (result-fetch blip on a COMPLETED/billed job) → route does NOT answer jobFailed (falls to generic 500) → client throws a plain Error, NOT BridgeJobFailedError', async () => {
        pollMock.mockRejectedValueOnce(new Error('network timeout fetching the finished result'));
        const { POST } = await import('@/app/api/studio-bridge/route');

        const pollToken = await makePollToken();
        const res = await POST(buildPollRequest(pollToken));
        expect(res.status).toBe(500);
        const json = await res.json();
        expect(json.jobFailed).toBeUndefined();
        expect(json.error).toBe('network timeout fetching the finished result');

        global.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 500,
            json: async () => json,
        }) as unknown as typeof fetch;
        let caught: unknown;
        try {
            await pollBridgeJobOnce(pollToken, { MOCK_POLL_FAILED_API_KEY: 'k' });
        } catch (e) {
            caught = e;
        } finally {
            global.fetch = ORIGINAL_FETCH;
        }
        expect(caught).toBeInstanceOf(Error);
        expect(caught).not.toBeInstanceOf(BridgeJobFailedError);
    });
});

describe('static scan (t_2abe1613): every manifest poll() terminal-failure throw uses ProviderJobFailedError', () => {
    it('no manifest file throws a plain Error at a maker terminal-failure status check inside poll()', () => {
        const manifestsDir = join(process.cwd(), 'src/lib/studio-bridge/manifests');
        const files = readdirSync(manifestsDir).filter((f) => f.endsWith('.ts'));
        // Matches "<status check> ... throw new Error(" within ~6 lines — the exact
        // pattern the t_2abe1613 fix converted to ProviderJobFailedError. A new manifest
        // written after this test must throw ProviderJobFailedError at its maker
        // terminal-failure check, never a plain Error (that silently breaks the
        // jobFailed:true contract and the card loops forever).
        const terminalStatusRe = /(status|state)\s*(===|\.toLowerCase\(\)\s*===)?\s*['"](FAILED|failed|Failed|cancelled|canceled|expired|Error|nsfw)['"]/;
        const offenders: string[] = [];
        for (const file of files) {
            const text = readFileSync(join(manifestsDir, file), 'utf-8');
            const lines = text.split('\n');
            for (let i = 0; i < lines.length; i++) {
                if (!terminalStatusRe.test(lines[i])) continue;
                const window = lines.slice(i, i + 8).join('\n');
                if (/throw new Error\(/.test(window) && !/throw new ProviderJobFailedError\(/.test(window)) {
                    offenders.push(`${file}:${i + 1}`);
                }
            }
        }
        expect(offenders).toEqual([]);
    });
});
