/* LOCK (owner, 2026-11-11): your GPU — the picked recipe runs; the token rides on every call; "available"
   only when the GPU answers. Stage 0 of the cloud-GPU plan (origin/lab/ltx:lab/MUYBRIDGE-GPU-MAP.md). */
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { CAPABILITY_MAP as RESEARCH_MAP } from '@/lib/capability-map.data';
import { cellTruth, GPU_NEEDS_RECIPE } from '@/lib/studio-bridge/cell-truth';
import { COMFY_KEY_HEADER, encodeComfyKey, isComfyViewUrl } from '@/lib/studio-bridge/comfy-auth';
import { comfyUIManifest, installComfyUIServerHooks, pickRecipe } from '@/lib/studio-bridge/manifests/comfyui';
import { discoverWorkflows, findWorkflowsForCapability, readWorkflowGraph, createComfyUIExecute } from '@/lib/ai/comfyui-loader';
import { comfyMachineFor, type UserProviderConfig } from '@/lib/providerStore';
import { checkComfyAvailability } from '@/lib/providers';
import { isToolKeyAvailable, TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { probeComfyReachableNow, _resetComfyReachabilityCacheForTests } from '@/lib/studio-bridge/comfy-reachability';
import { REIMAGINE_GPU_RECIPE } from '@/components/vpb/run-modifier';
import type { GenerationRequest } from '@/lib/studio-bridge/types';

const ROOT = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
/** Live recipe ids: workflows/<dir>/manifest.json, skipping archived `_` folders (what the loader serves). */
const LIVE_IDS = fs.readdirSync(path.join(ROOT, 'workflows'), { withFileTypes: true })
    .filter(d => d.isDirectory() && !d.name.startsWith('_') && fs.existsSync(path.join(ROOT, 'workflows', d.name, 'manifest.json')))
    .map(d => JSON.parse(read(`workflows/${d.name}/manifest.json`)).id as string);

const BOX = 'https://pod.example.com';
const TOKEN = 'tok-123';
const KEY = encodeComfyKey(BOX, TOKEN);

type Call = { url: string; auth?: string };
function fakeFetch(answer: (url: string) => Response) {
    const calls: Call[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, auth: (init?.headers as Record<string, string> | undefined)?.Authorization });
        return answer(url);
    }));
    return calls;
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => { vi.unstubAllGlobals(); _resetComfyReachabilityCacheForTests(); });

describe('archived recipe ids: the real recipe, or a grayed "needs the GPU recipe" row — never a crash', () => {
    it('Reimagine asks for the live recipe, and no app code names the archived v1', () => {
        expect(LIVE_IDS).toContain(REIMAGINE_GPU_RECIPE);
        expect(read('src/components/vpb/run-modifier.ts')).not.toContain('ltx-reimagine-combined-v1');
    });

    it('every GPU row names a live recipe or is grayed (wired: false) with "needs the GPU recipe"', () => {
        const gpuRows = RESEARCH_MAP.filter(r => r.manifestId === 'comfyui');
        expect(gpuRows.length).toBeGreaterThan(0);
        for (const r of gpuRows) {
            if (LIVE_IDS.includes(r.modelId)) continue;
            // DFR (owner 2026-11-12) is not a ComfyUI recipe: it runs on the gate's own /gate/dfr door, grayed by a
            // real gate call (cellTruth dfrBlocked). Its run + refusals are locked in dfr-engine-lock.test.ts.
            if (r.modelId === 'ltx-2.5-dfr') continue;
            expect(r.wired, `${r.modelId} has no live recipe — it must be grayed`).toBe(false);
        }
        expect(gpuRows.find(r => r.modelId === 'ltx-pixel-upscaler-4k-v2')?.wired).toBe(false);
        const t = cellTruth({ manifestId: 'comfyui', modelId: 'x', doorName: 'Your GPU', keyField: '', gpu: true, wired: false, proven: false,
            closesOn: null, price: null, priceUnit: 'run', priceListed: false }, { keyBag: new Set(), gpuReachable: true, today: '2026-11-11' });
        expect(t).toMatchObject({ usable: false, label: GPU_NEEDS_RECIPE, unlock: GPU_NEEDS_RECIPE });
    });

    it('SFX / Music on the GPU find the live text-to-audio recipe (the alias named the archived capability)', async () => {
        for (const cap of ['text-to-sfx', 'text-to-music']) {
            expect((await findWorkflowsForCapability(cap)).map(m => m.id)).toContain('ltx-2.5-t2a-v1');
        }
    });
});

describe('picked = run on your GPU', () => {
    installComfyUIServerHooks({ discoverWorkflows, findWorkflowsForCapability, readWorkflowGraph });

    it('the picked recipe runs, not the first-ranked one', async () => {
        const all = await findWorkflowsForCapability('text-to-video');
        expect(all.length).toBeGreaterThan(1);
        const notFirst = all[all.length - 1].id;
        expect((await pickRecipe('text-to-video', notFirst))?.id).toBe(notFirst);
        expect((await pickRecipe('text-to-video'))?.id).toBe(all[0].id);
    });

    it('a picked recipe filed under a sibling capability still runs; an unknown one refuses loudly', async () => {
        expect((await pickRecipe('image-to-video', 'ltx-2.5-text-image-to-video-v2'))?.id).toBe('ltx-2.5-text-image-to-video-v2');
        await expect(pickRecipe('text-to-video', 'ltx-pixel-upscaler-4k-v2')).rejects.toThrow(/not installed.*nothing was run/);
    });

    it('the engine row\'s model id (providerOptions.model) reaches the submit as the recipe id', () => {
        const req = { type: 'video', capability: 'text-to-video', prompt: 'a', providerOptions: { model: 'ltx-2.5-two-stage-hires-v1' } } as unknown as GenerationRequest;
        expect((comfyUIManifest.requestTransformer(req).body as Record<string, unknown>).__comfyRecipeId).toBe('ltx-2.5-two-stage-hires-v1');
    });
});

describe('proxy-media fetches a finished result from YOUR GPU only, with its token', () => {
    const get = async (url: string, key?: string) => {
        const { GET } = await import('@/app/api/proxy-media/route');
        return GET(new NextRequest(`http://localhost/api/proxy-media?url=${encodeURIComponent(url)}`, { headers: key ? { [COMFY_KEY_HEADER]: key } : {} }));
    };

    it('a /view link on the configured machine → fetched there, token as a header, not in the query', async () => {
        const calls = fakeFetch(() => new Response('vid', { status: 200, headers: { 'content-type': 'video/mp4' } }));
        const res = await get(`${BOX}/view?filename=a.mp4&type=output&access_token=${TOKEN}`, KEY);
        expect(res.status).toBe(200);
        expect(calls).toHaveLength(1);
        expect(calls[0].url.startsWith(`${BOX}/view?filename=a.mp4`)).toBe(true);
        expect(calls[0].url).not.toContain('access_token');
        expect(calls[0].auth).toBe(`Bearer ${TOKEN}`);
        expect(res.headers.get('cache-control')).toContain('private');
    });

    it('not an open proxy: another host, another path, or a public box with no token → refused, nothing fetched', async () => {
        const calls = fakeFetch(() => new Response('x'));
        expect((await get('https://evil.example.com/view?filename=a.mp4', KEY)).status).toBe(400);
        expect((await get(`${BOX}/prompt`, KEY)).status).toBe(400);
        expect((await get(`${BOX}/view?filename=a.mp4`, encodeComfyKey(BOX))).status).toBe(400);
        expect((await get(`${BOX}/view?filename=a.mp4`)).status).toBe(400); // no machine named → the allowlist says no
        expect(calls).toHaveLength(0);
        expect(isComfyViewUrl(`${BOX}.evil.com/view`, BOX)).toBe(false);
    });
});

describe('the token on every call', () => {
    it('"is my GPU on?" sends the token; a public address with no token is never probed', async () => {
        const calls = fakeFetch(() => json({ system: {} }));
        expect((await checkComfyAvailability(BOX, TOKEN)).connected).toBe(true);
        expect(calls[0]).toEqual({ url: `${BOX}/system_stats`, auth: `Bearer ${TOKEN}` });
        expect((await checkComfyAvailability(BOX)).connected).toBe(false);
        expect(calls).toHaveLength(1);
    });

    it('the older tools (createComfyUIExecute: restyle, upscale video, sound effects, music…) use the user\'s machine + token', async () => {
        const calls = fakeFetch((url) => {
            if (url.endsWith('/queue')) return json({ queue_running: [], queue_pending: [] });
            if (url.endsWith('/prompt')) return json({ prompt_id: 'p1' });
            if (url.includes('/history/p1')) return json({ p1: { status: { completed: true }, outputs: { 9012: { audio: [{ filename: 'a.flac', type: 'output' }] } } } });
            return json({}, 404);
        });
        const run = createComfyUIExecute<{ prompt: string }, string>('text-to-sfx', r => ({ prompt: r.prompt }), url => url);
        const out = await run({ prompt: 'rain' }, KEY);
        expect(out.startsWith(`${BOX}/view?filename=a.flac`)).toBe(true);
        const box = calls.filter(c => c.url.startsWith(BOX));
        expect(box.length).toBeGreaterThan(0);
        for (const c of box) expect(c.auth, c.url).toBe(`Bearer ${TOKEN}`);
        expect(calls.some(c => c.url.includes('#'))).toBe(false);
        await expect(run({ prompt: 'rain' }, encodeComfyKey(BOX))).rejects.toThrow(/access token/);
    });

    it('reattach after reload: the token comes back from Settings by the saved address (never stored with the job)', () => {
        const cfg = { preferredCloud: 'nano-banana', comfyActive: 'local', comfyMachines: { local: { url: 'http://box.ts.net:8188' }, cloud: { url: BOX, token: TOKEN } } } as UserProviderConfig;
        expect(comfyMachineFor(cfg, `${BOX}/`)?.token).toBe(TOKEN);
        expect(comfyMachineFor(cfg, 'https://other.example.com')).toBeUndefined();
        const panel = read('src/components/vpb/MuybridgePanel.tsx');
        expect(panel).toMatch(/reattachToJob\(pr\.comfyUrl,[^)]*machineToken\)/);
        expect(panel).toMatch(/machineToken = comfyMachineFor\(getProviderConfig\(\), pr\.comfyUrl\)/);
    });

    it('Look training: the key is unpacked (no "#x-storytown-token" in a URL), token on the poll, /prompt through the serial queue', async () => {
        const calls = fakeFetch(() => json({}));
        const { GET } = await import('@/app/api/look/train/route');
        await GET(new NextRequest('http://localhost/api/look/train?job=j1', { headers: { [COMFY_KEY_HEADER]: KEY } }));
        expect(calls[0]).toEqual({ url: `${BOX}/history/j1`, auth: `Bearer ${TOKEN}` });
        const src = read('src/app/api/look/train/route.ts');
        expect(src).toContain('parseComfyKey');
        expect(src).toMatch(/submitSerial\(box\.url/);
        expect(src).not.toMatch(/fetch\(`\$\{url\}\/prompt`/);
    });
});

describe('"available" only when the GPU answers — never because an address is typed', () => {
    it('a typed address alone does not open a GPU tool; a GPU that answered /system_stats (with its token) does', async () => {
        const tool = TOOL_BY_KEY['restyle'];
        const keys = { comfyUrl: BOX, comfyToken: TOKEN } as UserProviderConfig;
        const calls = fakeFetch(() => json({}, 401));
        expect(isToolKeyAvailable(tool, keys)).toBe(false);
        expect(await probeComfyReachableNow(KEY)).toBe(false); // the gate said 401 → not available
        expect(isToolKeyAvailable(tool, keys)).toBe(false);
        vi.stubGlobal('fetch', vi.fn(async () => json({ system: {} })));
        expect(await probeComfyReachableNow(KEY)).toBe(true);
        expect(isToolKeyAvailable(tool, keys)).toBe(true);
        expect(calls.every(c => c.auth === `Bearer ${TOKEN}`)).toBe(true);
    });
});

describe('every route that can run a GPU recipe installs the server hooks (no "needs server hooks" throw)', () => {
    it.each(['generate-video', 'route-video', 'route-perf-transfer', 'route-upscale-video', 'generate-image', 'bible-auto-roll', 'studio-bridge'])('%s', (r) => {
        expect(read(`src/app/api/${r}/route.ts`)).toContain("import '@/lib/studio-bridge/manifests/comfyui-server-wiring'");
    });
});
