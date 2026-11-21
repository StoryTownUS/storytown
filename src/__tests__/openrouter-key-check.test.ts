/* KEY-OR1 item 0 — OpenRouter key check must be HONEST: hits the free,
   caller-scoped GET /api/v1/key (never the public /api/v1/models), and
   never passes a key it couldn't verify. Mocks fetch; no real calls. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { openrouterLLMManifest } from '@/lib/studio-bridge/manifests/openrouter-llm';

function jsonResponse(status: number, body: unknown): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    } as unknown as Response;
}

describe('openrouter-llm validateKey — honest check against /api/v1/key', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('rejects a too-short key without calling fetch', async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        const result = await openrouterLLMManifest.auth.validate('short');
        expect(result.ok).toBe(false);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('200 → ok:true', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { data: { label: 'x' } })));
        const result = await openrouterLLMManifest.auth.validate('a-real-looking-key-123456');
        expect(result.ok).toBe(true);
    });

    it('401 → ok:false, carries OpenRouter\'s own message — never a silent pass', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(401, { error: { message: 'User not found.' } })));
        const result = await openrouterLLMManifest.auth.validate('a-fake-key-but-long-enough');
        expect(result.ok).toBe(false);
        expect(result.reason).toContain('User not found.');
    });

    it('hits GET https://openrouter.ai/api/v1/key — never the public /api/v1/models', async () => {
        const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(200, {}));
        vi.stubGlobal('fetch', fetchSpy);
        await openrouterLLMManifest.auth.validate('a-real-looking-key-123456');
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [url, init] = fetchSpy.mock.calls[0];
        expect(String(url)).toBe('https://openrouter.ai/api/v1/key');
        expect(init?.method ?? 'GET').toBe('GET');
        expect(init?.headers?.Authorization).toBe('Bearer a-real-looking-key-123456');
    });

    it('a network error is the real reason — never "accepted by format"', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));
        const result = await openrouterLLMManifest.auth.validate('some-key-that-is-long-enough');
        expect(result.ok).toBe(false);
        expect(result.reason).not.toContain('accepted by format');
        expect(result.reason).toContain('Failed to fetch');
    });
});
