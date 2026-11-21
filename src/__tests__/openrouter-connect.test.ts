/* KEY-OR1 — OpenRouter "Connect" OAuth PKCE flow.
   Mocks fetch and sessionStorage; never calls real OpenRouter. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    generateCodeVerifier,
    generateState,
    computeCodeChallenge,
    buildAuthUrl,
    startConnect,
    clearConnectStash,
    exchangeCode,
    finishConnect,
    appendOrConnectReturn,
    readOrConnectReturn,
    withoutOrConnectReturn,
    OR_VERIFIER_STORAGE_KEY,
    OR_STATE_STORAGE_KEY,
} from '@/lib/openrouter-connect';

function jsonResponse(status: number, body: unknown): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    } as unknown as Response;
}

describe('PKCE primitives', () => {
    it('S256 code_challenge = base64url(sha256(verifier)), no padding', async () => {
        // Known RFC 7636 appendix B test vector.
        const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
        const challenge = await computeCodeChallenge(verifier);
        expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
        expect(challenge).not.toMatch(/[+/=]/);
    });

    it('generateCodeVerifier produces a fresh url-safe string each time', () => {
        const a = generateCodeVerifier();
        const b = generateCodeVerifier();
        expect(a).not.toBe(b);
        expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(a.length).toBeGreaterThanOrEqual(43);
    });

    it('generateState produces a fresh url-safe token each time', () => {
        const a = generateState();
        const b = generateState();
        expect(a).not.toBe(b);
        expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
    });
});

describe('buildAuthUrl — the auth URL params', () => {
    it('carries callback_url, S256 challenge, key_label, and state', () => {
        const url = buildAuthUrl('https://storytown.app', 'chal123', 'state456');
        const parsed = new URL(url);
        expect(parsed.origin + parsed.pathname).toBe('https://openrouter.ai/auth');
        expect(parsed.searchParams.get('callback_url')).toBe('https://storytown.app/connect/openrouter');
        expect(parsed.searchParams.get('code_challenge')).toBe('chal123');
        expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
        expect(parsed.searchParams.get('key_label')).toBe('StoryTown');
        expect(parsed.searchParams.get('state')).toBe('state456');
    });
});

describe('startConnect — stashes verifier + state, returns the auth URL', () => {
    afterEach(() => sessionStorage.clear());

    it('writes both to sessionStorage and the URL state matches the stashed state', async () => {
        const { authUrl, state } = await startConnect('https://storytown.app');
        expect(sessionStorage.getItem(OR_VERIFIER_STORAGE_KEY)).toBeTruthy();
        expect(sessionStorage.getItem(OR_STATE_STORAGE_KEY)).toBe(state);
        expect(new URL(authUrl).searchParams.get('state')).toBe(state);
    });
});

describe('exchangeCode — the exchange body, and the key is never logged', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('POSTs to /api/v1/auth/keys with code, code_verifier, code_challenge_method', async () => {
        const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(200, { key: 'sk-or-real-key' }));
        vi.stubGlobal('fetch', fetchSpy);
        const result = await exchangeCode('the-code', 'the-verifier');
        expect(result).toEqual({ ok: true, key: 'sk-or-real-key' });
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [url, init] = fetchSpy.mock.calls[0];
        expect(String(url)).toBe('https://openrouter.ai/api/v1/auth/keys');
        expect(init.method).toBe('POST');
        const body = JSON.parse(init.body as string);
        expect(body).toEqual({ code: 'the-code', code_verifier: 'the-verifier', code_challenge_method: 'S256' });
    });

    it('a failed exchange carries OpenRouter\'s own reason, never a silent pass', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(401, { error: { message: 'Invalid code' } })));
        const result = await exchangeCode('bad-code', 'the-verifier');
        expect(result).toEqual({ ok: false, reason: 'OpenRouter says: Invalid code' });
    });

    it('a network error is the real reason, never a made-up pass', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));
        const result = await exchangeCode('code', 'verifier');
        expect(result).toEqual({ ok: false, reason: 'Failed to fetch' });
    });

    it('the exchanged key never reaches console.* — spy proves silence', async () => {
        const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { key: 'sk-or-super-secret-12345' })));
        await exchangeCode('code', 'verifier');
        for (const spy of [logSpy, errSpy, warnSpy]) {
            for (const call of spy.mock.calls) {
                expect(call.join(' ')).not.toContain('sk-or-super-secret-12345');
            }
        }
    });
});

describe('finishConnect — state mismatch and missing verifier both refuse loudly', () => {
    beforeEach(() => sessionStorage.clear());
    afterEach(() => {
        vi.unstubAllGlobals();
        sessionStorage.clear();
    });

    it('no code (cancelled/denied) → loud refusal, never calls fetch', async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        const result = await finishConnect(null, 'whatever');
        expect(result.ok).toBe(false);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('missing verifier (opened in another tab) → loud refusal, never calls fetch', async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        // Nothing stashed in sessionStorage.
        const result = await finishConnect('the-code', 'some-state');
        expect(result.ok).toBe(false);
        expect(result).toMatchObject({ reason: expect.stringContaining('never started') });
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('state mismatch → loud refusal, never calls fetch', async () => {
        sessionStorage.setItem(OR_VERIFIER_STORAGE_KEY, 'stashed-verifier');
        sessionStorage.setItem(OR_STATE_STORAGE_KEY, 'stashed-state');
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        const result = await finishConnect('the-code', 'DIFFERENT-state');
        expect(result.ok).toBe(false);
        expect(result).toMatchObject({ reason: expect.stringContaining('State mismatch') });
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('matching state + code → exchanges using the stashed verifier', async () => {
        sessionStorage.setItem(OR_VERIFIER_STORAGE_KEY, 'stashed-verifier');
        sessionStorage.setItem(OR_STATE_STORAGE_KEY, 'stashed-state');
        const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(200, { key: 'sk-or-xyz' }));
        vi.stubGlobal('fetch', fetchSpy);
        const result = await finishConnect('the-code', 'stashed-state');
        expect(result).toEqual({ ok: true, key: 'sk-or-xyz' });
        const [, init] = fetchSpy.mock.calls[0];
        expect(JSON.parse(init.body as string).code_verifier).toBe('stashed-verifier');
    });
});

describe('clearConnectStash — wipes both sessionStorage keys', () => {
    it('removes verifier and state', () => {
        sessionStorage.setItem(OR_VERIFIER_STORAGE_KEY, 'v');
        sessionStorage.setItem(OR_STATE_STORAGE_KEY, 's');
        clearConnectStash();
        expect(sessionStorage.getItem(OR_VERIFIER_STORAGE_KEY)).toBeNull();
        expect(sessionStorage.getItem(OR_STATE_STORAGE_KEY)).toBeNull();
    });
});

describe('the return-trip param (?orConnect=) round-trips through the layout', () => {
    it('ok result sets orConnect=ok and strips any reason', () => {
        const url = appendOrConnectReturn('/bible?foo=bar', { ok: true });
        expect(url).toContain('orConnect=ok');
        const parsed = readOrConnectReturn(url.split('?')[1]);
        expect(parsed).toEqual({ ok: true });
    });

    it('err result carries the reason and reads back intact', () => {
        const url = appendOrConnectReturn('/bible', { ok: false, reason: 'OpenRouter says: nope' });
        const parsed = readOrConnectReturn(url.split('?')[1]);
        expect(parsed).toEqual({ ok: false, reason: 'OpenRouter says: nope' });
    });

    it('a page load with no orConnect param reads as null (not a connect return)', () => {
        expect(readOrConnectReturn('foo=bar')).toBeNull();
        expect(readOrConnectReturn(null)).toBeNull();
    });

    it('withoutOrConnectReturn strips the params so a refresh does not replay the result', () => {
        const stripped = withoutOrConnectReturn('?orConnect=ok&orReason=x&kept=1');
        expect(stripped).toBe('?kept=1');
        expect(readOrConnectReturn(stripped)).toBeNull();
    });
});
