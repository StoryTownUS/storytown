// @vitest-environment node
/* H5 (silent-recording-loss, owner GO 2026-12-01): a destroyed HTTP/2 session in Node's SHARED fetch pool used to
   fail every cloud call until a restart. Simulated here with Node's own pool whose dispatch answers exactly what the
   live log showed (ERR_HTTP2_INVALID_SESSION "The session has been destroyed" → fetch failed). */
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { withCloudRetry, cloudFetch, cloudReachable, RESET_AFTER, __resetCloudConnectionState } from '@/lib/cloud-retry';

const POOL = Symbol.for('undici.globalDispatcher.2');
type Pool = { dispatch: (o: unknown, h: Record<string, (...a: unknown[]) => void>) => boolean; constructor: new () => Pool };
const pools = globalThis as unknown as Record<symbol, Pool>;

let server: http.Server;
let url = '';
let realPool: Pool;

/** Node's own Agent, but its sessions are dead: every request fails like the live log. */
function deadPool(): Pool {
    const p = new realPool.constructor();
    p.dispatch = (_o, h) => {
        const err = Object.assign(new Error('The session has been destroyed'), { code: 'ERR_HTTP2_INVALID_SESSION' });
        setTimeout(() => (h.onResponseError ? h.onResponseError(null, err) : h.onError(err)));
        return true;
    };
    return p;
}

beforeAll(async () => {
    server = http.createServer((_q, r) => r.end('saved')).listen(0);
    await new Promise((r) => server.on('listening', r));
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
    await (await fetch(url)).text(); // Node creates its shared pool on first use
    realPool = pools[POOL];
    expect(typeof realPool?.dispatch).toBe('function');
});
afterAll(() => { pools[POOL] = realPool; server.close(); });

describe('the server heals a destroyed cloud connection without a restart', () => {
    it('proves the cause: a NEW client still rides the shared dead pool', async () => {
        pools[POOL] = deadPool();
        // what `createClient(...)` does under the hood: plain global fetch
        const e = await fetch(url).catch((x: unknown) => x as Error & { cause?: { code?: string } });
        expect((e as Error).message).toBe('fetch failed');
        expect((e as { cause?: { code?: string } }).cause?.code).toBe('ERR_HTTP2_INVALID_SESSION');
        pools[POOL] = realPool;
    });

    it("withCloudRetry's second try (cloudFetch(1)) uses a genuinely fresh connection", async () => {
        __resetCloudConnectionState();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const info = vi.spyOn(console, 'info').mockImplementation(() => {});
        pools[POOL] = deadPool();
        const got = await withCloudRetry('usage test', async (attempt) => (await (cloudFetch(attempt) ?? fetch)(url)).text());
        expect(got).toBe('saved');
        expect(cloudFetch(0)).toBeUndefined();
        expect(cloudReachable().ok).toBe(true);
        pools[POOL] = realPool;
        warn.mockRestore(); info.mockRestore();
    });

    it(`after ${RESET_AFTER} connection failures in a row the SHARED pool is replaced → plain fetch heals; ONE line says so`, async () => {
        __resetCloudConnectionState();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const info = vi.spyOn(console, 'info').mockImplementation(() => {});
        const dead = deadPool();
        pools[POOL] = dead;
        const plain = () => withCloudRetry('owner check', async () => (await fetch(url)).text()); // a caller that never uses cloudFetch
        await expect(plain()).rejects.toThrow('fetch failed'); // 2 failures
        const r = cloudReachable();
        expect(r.ok).toBe(false);
        expect(r.since).toBeTruthy();
        expect(r.lastError).toBe('fetch failed');
        await expect(plain()).resolves.toBe('saved'); // 3rd failure → pool replaced → the retry gets through
        expect(pools[POOL]).not.toBe(dead);
        expect(err.mock.calls.some((c) => String(c[0]).includes('replaced with a fresh one'))).toBe(true);
        expect(info.mock.calls.filter((c) => String(c[0]).includes('reachable again'))).toHaveLength(1);
        await expect(fetch(url).then((x) => x.text())).resolves.toBe('saved'); // everyone heals, not just this caller
        expect(cloudReachable()).toEqual({ ok: true, since: null, lastError: null });
        pools[POOL] = realPool;
        warn.mockRestore(); err.mockRestore(); info.mockRestore();
    });
});
