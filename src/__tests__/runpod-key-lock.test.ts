/**
 * LOCK — "RunPod key = the user's key bag only" (owner, 2026-11-11, Cloud GPU stage 1).
 * The RunPod key lives in the user's key bag (providerStore runpodKey → CLIENT_KEY_TO_ENV → RUNPOD_API_KEY),
 * is never read from process.env, never logged, never answered back, and only a short reviewed list of files
 * may touch it (so it can't drift into a project, a receipt or Usage).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { buildKeyBag, CLIENT_KEY_TO_ENV } from '@/lib/ai/key-bag';
import { CLOUD_GPU_PROVIDERS } from '@/lib/cloud-gpu/providers';
import type { UserProviderConfig } from '@/lib/providerStore';

const SECRET = 'rpa_TESTKEY_never_print_me_1234';
const ROOT = path.resolve(__dirname, '../..');

// Compile-time: every provider's keyField is a real saveable config field.
const _fields: (keyof UserProviderConfig)[] = CLOUD_GPU_PROVIDERS.map(p => p.keyField);
void _fields;

function walk(dir: string, acc: string[] = []): string[] {
    for (const n of readdirSync(dir)) {
        const p = path.join(dir, n);
        if (statSync(p).isDirectory()) walk(p, acc);
        else if (/\.(ts|tsx)$/.test(n)) acc.push(path.relative(ROOT, p).split(path.sep).join('/'));
    }
    return acc;
}

async function post(body: unknown) {
    const { POST } = await import('@/app/api/cloud-gpu/key-check/route');
    const res = await POST(new NextRequest('http://localhost/api/cloud-gpu/key-check', {
        method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
    }));
    return { text: await res.clone().text(), json: await res.json() as { ok: boolean; reason?: string } };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); delete process.env.RUNPOD_API_KEY; });

describe('RunPod key = the user\'s key bag only', () => {
    it('every rented-GPU provider key maps through the key bag', () => {
        for (const p of CLOUD_GPU_PROVIDERS) {
            expect(CLIENT_KEY_TO_ENV[p.keyField]).toBe(p.envVar);
            expect(buildKeyBag({ [p.keyField]: ` ${SECRET}\n` })[p.envVar]).toBe(SECRET);
        }
    });

    it('is never read from process.env', () => {
        process.env.RUNPOD_API_KEY = SECRET;
        expect(buildKeyBag({}).RUNPOD_API_KEY).toBeUndefined();
        const offenders = walk(path.join(ROOT, 'src')).filter(f => !f.startsWith('src/__tests__/'))
            .filter(f => /process\.env\.RUNPOD|process\.env\[['"]RUNPOD/.test(readFileSync(path.join(ROOT, f), 'utf8')));
        expect(offenders).toEqual([]);
    });

    it('only reviewed files touch runpodKey / RUNPOD_API_KEY (never a project, receipt or Usage)', () => {
        const allowed = new Set([
            'src/lib/ai/key-bag.ts', 'src/lib/providerStore.ts', 'src/lib/cloud-gpu/providers.ts',
            // Stage 2 (2026-11-13, reviewed): the routes' ONE key reader (key bag → RunPod, never logged or returned) and
            // the browser actions' presence check ("add your RunPod key") — neither stores the key anywhere.
            'src/app/api/cloud-gpu/_shared.ts', 'src/lib/cloud-gpu/cloud-gpu.ts',
        ]);
        const touching = walk(path.join(ROOT, 'src')).filter(f => !f.startsWith('src/__tests__/'))
            .filter(f => /runpodKey|RUNPOD_API_KEY/.test(readFileSync(path.join(ROOT, f), 'utf8')));
        expect(touching.filter(f => !allowed.has(f))).toEqual([]);
    });

    it('key check: one read-only GET with the bag key; a bad key fails loudly with the real reason; never logged or echoed', async () => {
        const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(console, 'info')];
        const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'invalid api key' }), { status: 401 }));
        vi.stubGlobal('fetch', fetchMock);
        process.env.RUNPOD_API_KEY = 'env-key-must-not-be-used';
        const { text, json } = await post({ provider: 'runpod', providerKeys: { runpodKey: SECRET } });
        expect(json.ok).toBe(false);
        expect(json.reason).toMatch(/401.*invalid api key/);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('https://api.runpod.io/v2/account/secrets');
        expect(init.method).toBe('GET');
        expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${SECRET}`);
        expect(text).not.toContain(SECRET);
        for (const s of logs) expect(JSON.stringify(s.mock.calls)).not.toContain(SECRET);
    });

    it('good key + the named Hugging Face secret → ok; missing secret → loud; no key → never calls RunPod', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ secrets: [{ name: 'hf_token' }] }), { status: 200 })));
        expect((await post({ provider: 'runpod', providerKeys: { runpodKey: SECRET } })).json).toEqual({ ok: true });
        const miss = (await post({ provider: 'runpod', providerKeys: { runpodKey: SECRET }, hfSecretName: 'my_hf' })).json;
        expect(miss.ok).toBe(false);
        expect(miss.reason).toMatch(/no RunPod Secret named "my_hf"/);

        const never = vi.fn();
        vi.stubGlobal('fetch', never);
        process.env.RUNPOD_API_KEY = SECRET;
        const none = (await post({ provider: 'runpod', providerKeys: {} })).json;
        expect(none.ok).toBe(false);
        expect(none.reason).toMatch(/Add your RunPod key/);
        expect(never).not.toHaveBeenCalled();
    });
});
