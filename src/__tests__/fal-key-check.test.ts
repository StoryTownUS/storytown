import { describe, it, expect, vi, afterEach } from 'vitest';
import { validateFalKey } from '@/lib/studio-bridge/fal-key-check';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

function jsonResponse(status: number, body: unknown): Response {
    return {
        status,
        text: async () => JSON.stringify(body),
    } as unknown as Response;
}

describe('validateFalKey — free GET, never a real job', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('rejects a too-short key without ever calling fetch', async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        const result = await validateFalKey('short');
        expect(result.ok).toBe(false);
        expect(result.reason).toBe('Key too short');
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects an empty key without ever calling fetch', async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        const result = await validateFalKey('   ');
        expect(result.ok).toBe(false);
        expect(result.reason).toBe('Key too short');
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('200 → ok', async () => {
        const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(200, { data: [] }));
        vi.stubGlobal('fetch', fetchSpy);
        const result = await validateFalKey('a-real-looking-key-123456');
        expect(result.ok).toBe(true);
    });

    it('403 "not permitted" → ok (real key, just not admin)', async () => {
        const fetchSpy = vi.fn().mockResolvedValue(
            jsonResponse(403, {
                error: { type: 'authorization_error', message: 'This API key is not permitted to perform this action' },
            })
        );
        vi.stubGlobal('fetch', fetchSpy);
        const result = await validateFalKey('fal_sk_realkeyyyyyyyyyyyy');
        expect(result.ok).toBe(true);
    });

    it('401 → not ok, with fal\'s exact words', async () => {
        const fetchSpy = vi.fn().mockResolvedValue(
            jsonResponse(401, { error: { type: 'authorization_error', message: 'Invalid API key' } })
        );
        vi.stubGlobal('fetch', fetchSpy);
        const result = await validateFalKey('fal_sk_fakekeyyyyyyyyyyyy');
        expect(result.ok).toBe(false);
        expect(result.reason).toContain('Invalid API key');
    });

    it('500 → not ok, carries the status code', async () => {
        const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(500, { error: { message: 'Internal error' } }));
        vi.stubGlobal('fetch', fetchSpy);
        const result = await validateFalKey('some-key-that-is-long-enough');
        expect(result.ok).toBe(false);
        expect(result.reason).toContain('(500)');
    });

    it('fetch throws (network/CORS) → ok, "couldn\'t check"', async () => {
        const fetchSpy = vi.fn().mockRejectedValue(new Error('Failed to fetch'));
        vi.stubGlobal('fetch', fetchSpy);
        const result = await validateFalKey('some-key-that-is-long-enough');
        expect(result.ok).toBe(true);
        expect(result.reason).toContain("couldn't check");
    });

    it('calls GET on api.fal.ai — never POST, never queue.fal.run', async () => {
        const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(200, {}));
        vi.stubGlobal('fetch', fetchSpy);
        await validateFalKey('some-key-that-is-long-enough');
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [url, init] = fetchSpy.mock.calls[0];
        expect(new URL(String(url)).host).toBe('api.fal.ai');
        expect(init?.method ?? 'GET').toBe('GET');
        expect(init?.body).toBeUndefined();
    });
});

describe('no manifest re-implements or paid-probes the fal key check', () => {
    const manifestsDir = join(process.cwd(), 'src/lib/studio-bridge/manifests');
    const files = readdirSync(manifestsDir).filter((f) => f.endsWith('.ts'));

    it('no manifest still defines its own validateFalKey', () => {
        const offenders = files.filter((f) =>
            /function\s+validateFalKey/.test(readFileSync(join(manifestsDir, f), 'utf-8'))
        );
        expect(offenders).toEqual([]);
    });

    it('no manifest still probes queue.fal.run/fal-ai/flux/schnell to test a key', () => {
        const offenders = files.filter((f) =>
            readFileSync(join(manifestsDir, f), 'utf-8').includes('queue.fal.run/fal-ai/flux/schnell')
        );
        expect(offenders).toEqual([]);
    });
});
