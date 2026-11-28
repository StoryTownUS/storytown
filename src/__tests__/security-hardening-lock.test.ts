/* LOCK — SECURITY HARDENING (owner job 2026-11-27, read-only audit the same day). See LOCKS.md.
 * 1. /api/bridge-test needs a sign-in (not exempt in middleware) and on production answers 404 to non-admins.
 * 2. SSRF: on Vercel the SERVER never calls a private address the user typed (ComfyUI / Ollama / picture URLs);
 *    a personal / local install still reaches http://127.0.0.1:8188.
 * 3. AUTH_GUARD_BYPASS is ignored on Vercel and in a production build; Supabase missing on Vercel = 503, not open.
 * 8. MiroFish simulation ids are /^[\w-]{1,64}$/ before they go into a URL path. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { assertFetchableUrl, BlockedUrlError } from '@/lib/net-guard';
import { requireUser } from '@/lib/auth-guard';
import { executeManifest } from '@/lib/studio-bridge/routing';
import { ollamaLLMManifest } from '@/lib/studio-bridge/manifests/ollama-llm';
import { comfyUIManifest, COMFY_PRIVATE_ON_LIVE_LINE } from '@/lib/studio-bridge/manifests/comfyui';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring';
import { urlToBase64 } from '@/lib/ai/provider-utils';
import { isMirofishSimulationId } from '@/lib/mirofish/simulation-id';
import { GET as mirofishStatus } from '@/app/api/mirofish/status/route';
import type { KeyBag } from '@/lib/ai/key-bag';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const SAAS = () => {
    vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abcdefghijklmnop.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-test-key');
};
const req = (path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
    new NextRequest(`https://app.example${path}`, init);

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('LOCK 1: /api/bridge-test', () => {
    it('middleware no longer lets a signed-out caller through (production, armed)', async () => {
        SAAS(); vi.stubEnv('VERCEL', '1'); vi.stubEnv('VERCEL_ENV', 'production');
        vi.resetModules();
        const { middleware } = await import('@/middleware');
        const res = await middleware(req('/api/bridge-test', { method: 'POST', body: '{}' }));
        expect(res.status).toBe(401);
    });
    it('the route itself answers a plain 404 on production to anyone who is not a verified admin', async () => {
        SAAS(); vi.stubEnv('VERCEL_ENV', 'production');
        const { POST } = await import('@/app/api/bridge-test/route');
        const res = await POST(new Request('https://app.example/api/bridge-test', { method: 'POST', body: '{}' }));
        expect(res.status).toBe(404);
    });
    it('/dev/* and /observability pages 404 on production for a signed-out visitor', async () => {
        SAAS(); vi.stubEnv('VERCEL', '1'); vi.stubEnv('VERCEL_ENV', 'production');
        vi.resetModules();
        const { middleware } = await import('@/middleware');
        expect((await middleware(req('/dev/speed-test'))).status).toBe(404);
        expect((await middleware(req('/observability'))).status).toBe(404);
        expect((await middleware(req('/developer-notes'))).status).not.toBe(404); // only /dev and /dev/*
    });
});

describe('LOCK 2: SSRF — private addresses refused on Vercel, allowed on a personal / local install', () => {
    it('net-guard: Vercel refuses 169.254.169.254 and 10.x; local allows http://127.0.0.1:8188', async () => {
        vi.stubEnv('VERCEL', '1');
        await expect(assertFetchableUrl('http://169.254.169.254/latest/meta-data')).rejects.toBeInstanceOf(BlockedUrlError);
        await expect(assertFetchableUrl('http://10.0.0.5:8188')).rejects.toBeInstanceOf(BlockedUrlError);
        // the refusal never echoes the address back
        await expect(assertFetchableUrl('http://10.0.0.5:8188')).rejects.not.toThrow(/10\.0\.0\.5/);
        vi.stubEnv('VERCEL', '');
        await expect(assertFetchableUrl('http://127.0.0.1:8188')).resolves.toBeInstanceOf(URL);
    });

    it('ComfyUI manifest: on Vercel a submit to 169.254.169.254 / 10.x stops before any request', async () => {
        vi.stubEnv('VERCEL', '1');
        const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
        const body = { __comfyRecipeId: 'civic-standard-v1', prompt: {} };
        for (const key of ['http://169.254.169.254', 'http://10.1.2.3:8188']) {
            await expect(comfyUIManifest.asyncLifecycle!.submit(body, key)).rejects.toThrow(COMFY_PRIVATE_ON_LIVE_LINE);
            await expect(comfyUIManifest.asyncLifecycle!.poll(`${key}|||p1|||civic-standard-v1`, key)).rejects.toThrow(COMFY_PRIVATE_ON_LIVE_LINE);
        }
        expect(fetchMock).not.toHaveBeenCalled();
    });

    const llmReq = { type: 'llm', capability: 'llm-chat', messages: [{ role: 'user', content: 'hi' }] } as unknown as GenerationRequest;
    const ollamaOk = () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });

    it('Ollama (bridge): Vercel refuses a 10.x / metadata base URL before any request', async () => {
        vi.stubEnv('VERCEL', '1');
        const fetchMock = vi.fn(async () => ollamaOk()); vi.stubGlobal('fetch', fetchMock);
        for (const base of ['http://10.0.0.9:11434', 'http://169.254.169.254']) {
            await expect(executeManifest(ollamaLLMManifest, llmReq, { OLLAMA_BASE_URL: base } as unknown as KeyBag)).rejects.toThrow(/private network/);
        }
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('Ollama (bridge): a personal / local install still reaches http://127.0.0.1:11434', async () => {
        vi.stubEnv('VERCEL', '');
        const fetchMock = vi.fn(async () => ollamaOk()); vi.stubGlobal('fetch', fetchMock);
        await executeManifest(ollamaLLMManifest, llmReq, { OLLAMA_BASE_URL: 'http://127.0.0.1:11434' } as unknown as KeyBag);
        expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('http://127.0.0.1:11434/v1/chat/completions');
    });

    it('urlToBase64 (picture URLs from a request body): Vercel refuses the metadata address', async () => {
        vi.stubEnv('VERCEL', '1');
        const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
        await expect(urlToBase64('http://169.254.169.254/latest/meta-data')).rejects.toBeInstanceOf(BlockedUrlError);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('LOCK 3: AUTH_GUARD_BYPASS never opens a deployed server', () => {
    it('ignored on any Vercel deployment', async () => {
        SAAS(); vi.stubEnv('AUTH_GUARD_BYPASS', 'true'); vi.stubEnv('VERCEL', '1');
        expect((await requireUser(req('/api/x'))).error?.status).toBe(401);
    });
    it('ignored in a production build outside personal mode', async () => {
        SAAS(); vi.stubEnv('AUTH_GUARD_BYPASS', 'true'); vi.stubEnv('NODE_ENV', 'production');
        expect((await requireUser(req('/api/x'))).error?.status).toBe(401);
    });
    it('still works for local development', async () => {
        SAAS(); vi.stubEnv('AUTH_GUARD_BYPASS', 'true');
        expect((await requireUser(req('/api/x'))).userId).toBe('dev-bypass');
    });
    it('Supabase settings missing on Vercel → fail closed (503), never a pass', async () => {
        vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', ''); vi.stubEnv('VERCEL', '1');
        vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', ''); vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
        const r = await requireUser(req('/api/x', { headers: { authorization: 'Bearer abc' } }));
        expect(r.error?.status).toBe(503);
        expect(r.userId).toBeUndefined();
    });
    it('personal mode keeps working (no Supabase by design)', async () => {
        vi.stubEnv('NEXT_PUBLIC_STORYTOWN_MODE', 'personal');
        expect((await requireUser(req('/api/x'))).userId).toBe('personal');
    });
});

describe('LOCK 8: MiroFish simulation ids', () => {
    it('only letters, digits, _ and -, 1–64 long', () => {
        for (const ok of ['abc', 'sim_123-x', 'a'.repeat(64)]) expect(isMirofishSimulationId(ok), ok).toBe(true);
        for (const bad of ['', '../admin', 'a/b', 'x?y=1', 'a'.repeat(65), 'a b', 42]) expect(isMirofishSimulationId(bad), String(bad)).toBe(false);
    });
    it('the route refuses a bad id with 400 and never calls MiroFish', async () => {
        const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
        const res = await mirofishStatus(req(`/api/mirofish/status?simulationId=${encodeURIComponent('../../admin')}`));
        expect(res.status).toBe(400);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
