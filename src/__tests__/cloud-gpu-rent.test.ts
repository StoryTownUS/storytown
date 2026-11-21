// CLOUD GPU RENT LOCK (Stage 2–4, owner 2026-11-13). The rent button and the AD use ONE set of actions; refusals happen
// before any spend; picked GPU = run GPU; stop is "gone" only when RunPod says so; ready → the app's GPU machine; Usage
// gets one row per rental (failed boots too); the pod token never lands in Usage; Pro only; the kit fits the pod's env.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';

vi.mock('@/lib/usageStore', () => ({ recordUsageEvent: vi.fn(), setGpuShareWords: vi.fn() }));
// Our storage (the kit's home since 2026-11-14): mocked — no Supabase in tests.
vi.mock('@/lib/cloud-gpu/kit-store', () => ({ kitForPod: vi.fn(async () => ({ url: 'https://x.supabase.co/storage/v1/object/sign/gpu-kit/kit.tar.gz?token=t', sha256: 'a'.repeat(64) })) }));
// Settings live in the browser's storage; here, in memory (the pure machine helpers stay the real ones).
vi.mock('@/lib/providerStore', async (orig) => {
  const real = await orig<typeof import('@/lib/providerStore')>();
  let mem: import('@/lib/providerStore').UserProviderConfig = {};
  return { ...real, getProviderConfig: () => mem, saveProviderConfig: (c: typeof mem) => { mem = c; } };
});

import { rentPod, terminatePod, podEnv, ENTRYPOINT, RentFail, gpuCatalog } from '@/lib/cloud-gpu/runpod';
import { GPU_KIT_FETCH_SH } from '@/lib/cloud-gpu/gpu-kit.generated';
import {
  rentCloudGpu, cloudGpuStatus, stopCloudGpu, idleDecision, useCloudGpuStore, rentCardLine, GpuError, type Rental,
} from '@/lib/cloud-gpu/cloud-gpu';
import { setPersonaAccount } from '@/lib/assistant-director/ad-persona-switch';
import { getProviderConfig, saveProviderConfig, getComfyMachines } from '@/lib/providerStore';
import { recordUsageEvent } from '@/lib/usageStore';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';

const A100 = 'NVIDIA A100-SXM4-80GB';
const H100 = 'NVIDIA H100 80GB HBM3';
const PRO6000 = 'NVIDIA RTX PRO 6000 Blackwell Server Edition';
type Call = { url: string; method: string; body?: any };
let calls: Call[] = [];
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });

/** A fake RunPod v2. */
function runpod(o: { price?: number; secrets?: string[]; podCost?: number; goneAfterDelete?: boolean } = {}) {
  let deleted = false;
  return async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    calls.push({ url: u.pathname, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    if (u.pathname === '/v2/catalog/gpus') return json({ gpus: [ // shaped like RunPod's live v2 catalog (read 2026-11-13)
      { id: A100, name: 'A100 SXM', manufacturer: 'Nvidia', memory: 80, secure: true, price: { secure: o.price ?? 1.79 } },
      { id: H100, name: 'H100 SXM', manufacturer: 'Nvidia', memory: 80, secure: true, price: { secure: 3.99 } },
      { id: PRO6000, name: 'RTX PRO 6000', manufacturer: 'Nvidia', memory: 96, secure: true, price: { secure: 2.49 } },
      { id: 'NVIDIA L40S', name: 'L40S', manufacturer: 'Nvidia', memory: 48, secure: true, price: { secure: 1.09 } },
      { id: 'AMD Instinct MI300X OAM', name: 'MI300X', manufacturer: 'AMD', memory: 192, secure: true, price: { secure: 2.39 } },
      { id: 'NVIDIA RTX 3070', name: 'RTX 3070', manufacturer: 'Nvidia', memory: 8, secure: false, price: { secure: 0 } },
    ] });
    if (u.pathname === '/v2/account/secrets') return json({ secrets: (o.secrets ?? ['hf_token']).map((name) => ({ name })) });
    if (u.pathname === '/v2/pods' && init.method === 'POST') { const id = JSON.parse(String(init.body)).gpu.id; return json({ id: 'podabc123', cost: o.podCost ?? (id === A100 ? (o.price ?? 1.79) : id === H100 ? 3.99 : 2.49), gpu: { id } }); }
    if (u.pathname === '/v2/pods/podabc123' && init.method === 'DELETE') { deleted = true; return new Response(null, { status: 204 }); }
    if (u.pathname === '/v2/pods/podabc123') return deleted && (o.goneAfterDelete ?? true) ? json({}, 404) : json({ id: 'podabc123', status: 'RUNNING', cost: 1.79, disk: 350 });
    return json({ error: 'nope' }, 500);
  };
}
const req = { maxPricePerHour: 2.5, maxHours: 3, gpu: A100, profile: 'render' as const, hfSecretName: 'hf_token', origins: ['https://app.storytown.us'], diskGb: 350 };
const kindOf = async (p: Promise<unknown>) => { try { await p; return 'ok'; } catch (e) { return (e as RentFail).kind; } };

beforeEach(() => { calls = []; vi.useRealTimers(); });
afterEach(() => vi.unstubAllGlobals());

describe('server: refusals before any spend', () => {
  it.each([
    ['no key', '', req, 'no-key'],
    ['no price cap', 'k', { ...req, maxPricePerHour: 0 }, 'bad-input'],
    ['more than 12 hours', 'k', { ...req, maxHours: 13 }, 'bad-input'],
    ['an unknown profile', 'k', { ...req, profile: 'both' as never }, 'bad-input'], // gpu split 2026-11-20: 'train' is real now, 'both' is gone
  ])('%s → %s, RunPod never called', async (_n, key, r, kind) => {
    vi.stubGlobal('fetch', vi.fn(runpod()));
    expect(await kindOf(rentPod(key, r))).toBe(kind);
    expect(calls).toHaveLength(0);
  });
  it('the GPU costs more than the cap → over-cap, no pod created', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod({ price: 3.99 })));
    expect(await kindOf(rentPod('k', req))).toBe('over-cap');
    expect(calls.some((c) => c.url === '/v2/pods')).toBe(false);
  });
  it('no RunPod Secret for the Hugging Face token → no-key, no pod created', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod({ secrets: ['other'] })));
    expect(await kindOf(rentPod('k', req))).toBe('no-key');
    expect(calls.some((c) => c.url === '/v2/pods')).toBe(false);
  });
});

describe('server: the live market (owner 2026-11-13: "offer current market rates, not only the A100")', () => {
  it('lists RunPod\'s secure GPUs cheapest first, each with memory, rate now and whether it runs the pod', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod()));
    const list = await gpuCatalog('k');
    expect(list.map((g) => g.pricePerHour)).toEqual([...list.map((g) => g.pricePerHour)].sort((a, b) => a - b));
    expect(list.find((g) => g.id === A100)?.fit).toBe('proven');
    expect(list.find((g) => g.id === H100)?.fit).toBe('untested');
    expect(list.find((g) => g.id === PRO6000)).toMatchObject({ fit: 'untested', memoryGb: 96, pricePerHour: 2.49 });
    expect(list.find((g) => g.name === 'L40S')?.fit).toBe('too-small');
    expect(list.find((g) => g.name === 'MI300X')?.fit).toBe('not-supported');
    expect(list.some((g) => g.name === 'RTX 3070')).toBe(false); // not on secure cloud
  });
  it('an H100 or RTX PRO 6000 can be rented (picked = run); a 48 GB card or an AMD card is refused before any pod', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod()));
    expect((await rentPod('k', { ...req, gpu: PRO6000, maxPricePerHour: 3 })).gpuName).toBe('RTX PRO 6000');
    calls = [];
    expect(await kindOf(rentPod('k', { ...req, gpu: 'NVIDIA L40S' }))).toBe('bad-input');
    expect(await kindOf(rentPod('k', { ...req, gpu: 'AMD Instinct MI300X OAM', maxPricePerHour: 9 }))).toBe('bad-input');
    expect(calls.some((c) => c.url === '/v2/pods')).toBe(false);
  });
  it('over the user\'s own limit → refused, saying the rate now and the limit', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod()));
    await expect(rentPod('k', { ...req, gpu: H100, maxPricePerHour: 2.5 })).rejects.toThrow('$3.99/h right now — over your limit of $2.5/h');
  });
});

describe('server: rent', () => {
  it('ONE named GPU, the kit by signed link + sha256 (never its bytes), a fresh 64-hex token, the lifetime and the app origin', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod()));
    const r = await rentPod('k', req);
    const body = calls.find((c) => c.url === '/v2/pods')!.body;
    expect(body.gpu).toEqual({ id: A100, count: 1 });
    expect(Object.keys(body.env).some((k) => k.startsWith('STORYTOWN_KIT'))).toBe(false);
    expect(body.env.KIT_URL).toMatch(/^https:\/\//);
    expect(body.env.KIT_SHA256).toMatch(/^[0-9a-f]{64}$/);
    expect(body.env.STORYTOWN_GPU_TOKEN).toMatch(/^[0-9a-f]{64}$/);
    expect(body.env.MAX_HOURS).toBe('3');
    expect(body.env.GATE_ALLOWED_ORIGINS).toBe('https://app.storytown.us');
    expect(body.env.HF_TOKEN).toBe('{{ RUNPOD_SECRET_hf_token }}');
    expect(ENTRYPOINT[2]).toBe(GPU_KIT_FETCH_SH);
    expect(r).toMatchObject({ podId: 'podabc123', url: 'https://podabc123-8888.proxy.runpod.net', gpu: A100, costPerHr: 1.79 });
  });
  it('RunPod answers with a price over the cap → the pod is terminated at once (picked = run)', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod({ podCost: 9.99 })));
    expect(await kindOf(rentPod('k', req))).toBe('over-cap');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
  });
  it('every env value is under Linux’s 128 KB per-variable cap', () => {
    for (const v of Object.values(podEnv('t'.repeat(64), req, { url: 'https://x', sha256: 'a'.repeat(64) }))) expect(v.length).toBeLessThan(131072);
  });
  it('the kit module is exactly what the repo files make (never stale)', () => {
    expect(() => execFileSync('node', ['scripts/build-gpu-kit.mjs', '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});

describe('server: stop reads back GONE', () => {
  it('RunPod 404 after the delete → gone', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod()));
    expect(await terminatePod('k', 'podabc123', 2)).toEqual({ gone: true });
  });
  it('still listed → gone:false (never a green "stopped")', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod({ goneAfterDelete: false })));
    vi.useFakeTimers();
    const p = terminatePod('k', 'podabc123', 2);
    await vi.runAllTimersAsync();
    expect(await p).toEqual({ gone: false });
  });
});

/** The browser side: our own routes + the pod's gate, faked. */
function browser(o: { gate?: any; exists?: boolean; gone?: boolean } = {}) {
  return async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    if (url === '/api/cloud-gpu/rent') return json({ ok: true, pod: { podId: 'podabc123', url: 'https://podabc123-8888.proxy.runpod.net', token: 'T'.repeat(64),
      gpu: A100, costPerHr: 2, maxHours: 3, profile: 'render', rentedAt: new Date(Date.now() - 30 * 60_000).toISOString() } });
    if (url === '/api/cloud-gpu/status') return json({ ok: true, state: { exists: o.exists ?? true, status: 'RUNNING' } });
    if (url === '/api/cloud-gpu/stop') return json({ ok: o.gone ?? true, gone: o.gone ?? true, reason: o.gone === false ? 'RunPod still lists the pod' : undefined }, o.gone === false ? 502 : 200);
    if (url.endsWith('/gate/status')) return json(o.gate ?? { phase: 'package', ok: false });
    return json({ error: 'no' }, 404);
  };
}
const pro = () => setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });

describe('browser: one set of actions (button + AD)', () => {
  beforeEach(() => {
    useCloudGpuStore.setState({ rental: null, lastError: null });
    saveProviderConfig({ ...getProviderConfig(), runpodKey: 'rk', comfyMachines: {}, comfyActive: 'local', comfyUrl: undefined, comfyToken: undefined });
    vi.mocked(recordUsageEvent).mockClear();
  });
  it('Free plan → refused before any call', async () => {
    setPersonaAccount({ userId: 'u1', tier: 'free', proStorageGb: null, savedPick: null });
    vi.stubGlobal('fetch', vi.fn(browser()));
    await expect(rentCloudGpu({ maxHours: 3, maxPricePerHour: 2.5 })).rejects.toMatchObject({ kind: 'not-paid' });
    expect(calls).toHaveLength(0);
  });
  it('rent → setting up; ready → the app’s Cloud GPU machine is this pod and active', async () => {
    pro();
    vi.stubGlobal('fetch', vi.fn(browser({ gate: { phase: 'ready', ok: true, minutes_left: 150, busy: false } })));
    const r = await rentCloudGpu({ maxHours: 3, maxPricePerHour: 2.5 });
    expect(r.phase).toBe('booting');
    const s = await cloudGpuStatus();
    expect(s!.phase).toBe('ready');
    const cfg = getProviderConfig();
    expect(getComfyMachines(cfg).cloud).toEqual({ url: 'https://podabc123-8888.proxy.runpod.net', token: 'T'.repeat(64) });
    expect(cfg.comfyActive).toBe('cloud');
  });
  it('stop → gone: ONE Usage row (GPU that ran, cost by time), the token cleared, never in Usage', async () => {
    pro();
    vi.stubGlobal('fetch', vi.fn(browser({ gate: { phase: 'ready', ok: true, minutes_left: 150, busy: false } })));
    await rentCloudGpu({ maxHours: 3, maxPricePerHour: 2.5 });
    await cloudGpuStatus();
    await stopCloudGpu();
    expect(recordUsageEvent).toHaveBeenCalledTimes(1);
    const row = vi.mocked(recordUsageEvent).mock.calls[0][0];
    expect(row).toMatchObject({ task: 'cloud-gpu', provider: 'runpod', model: A100 });
    expect(row.estimatedCost).toBeCloseTo(1, 1); // 30 min × $2/h
    expect(JSON.stringify(row)).not.toContain('T'.repeat(64));
    expect(getComfyMachines(getProviderConfig()).cloud.token ?? '').toBe('');
    expect(useCloudGpuStore.getState().rental).toBeNull();
  });
  it('stop but RunPod still lists it → loud not-gone, the rental stays shown, no Usage row yet', async () => {
    pro();
    vi.stubGlobal('fetch', vi.fn(browser({ gone: false })));
    await rentCloudGpu({ maxHours: 3, maxPricePerHour: 2.5 });
    await expect(stopCloudGpu()).rejects.toBeInstanceOf(GpuError);
    expect(useCloudGpuStore.getState().rental?.detail).toContain('STILL RUNNING');
    expect(recordUsageEvent).not.toHaveBeenCalled();
  });
  it('a failed setup is billed too: status says failed (the clock then stops it)', async () => {
    pro();
    vi.stubGlobal('fetch', vi.fn(browser({ gate: { phase: 'failed:package', ok: false, detail: 'download failed' } })));
    await rentCloudGpu({ maxHours: 3, maxPricePerHour: 2.5 });
    expect((await cloudGpuStatus())!.phase).toBe('failed');
    await stopCloudGpu();
    expect(vi.mocked(recordUsageEvent).mock.calls[0][0]).toMatchObject({ success: false });
  });
  it('the idle rule reads the pod’s own busy answer: warn at 20 min, stop at 40', () => {
    const r = { phase: 'ready', idleSince: 0 } as Rental;
    expect(idleDecision(r, 19 * 60_000)).toBe('none');
    expect(idleDecision(r, 20 * 60_000)).toBe('warn');
    expect(idleDecision(r, 40 * 60_000)).toBe('stop');
    expect(idleDecision({ ...r, idleSince: null }, 99 * 60_000)).toBe('none');
  });
  it('the ask card names GPU · RunPod · hours · setup time — never a price', () => {
    const line = rentCardLine({ maxHours: 3 });
    expect(line).toBe('A100 SXM 80GB · RunPod · up to 3 h · 350 GB disk · about 16 min to set up (typical on an A100) · Billing starts when it is rented (setup time is billed too).');
    // a GPU never rented: every GPU's boots (setup is mostly downloads) — said as typical on the GPU it was measured on
    expect(rentCardLine({ gpu: H100, gpuName: 'H100 SXM', maxHours: 2 })).toBe('H100 SXM · RunPod · up to 2 h · 350 GB disk · about 16 min to set up (typical on an A100) · Billing starts when it is rented (setup time is billed too).');
    expect(line).not.toMatch(/\$|USD|price/i);
  });
});

describe('AD: the same actions, read back by id', () => {
  beforeEach(() => { useCloudGpuStore.setState({ rental: null }); pro(); });
  it('rentCloudGpu asks first; the ask card has no price; Free is refused in precheck', async () => {
    const t = getADTool('rentCloudGpu')!;
    expect(t.classification).toBe('costly');
    expect(t.ask!({ hours: 2 })).not.toMatch(/\$|price/i);
    setPersonaAccount({ userId: 'u1', tier: 'free', proStorageGb: null, savedPick: null });
    expect(await t.precheck!({})).toContain('Pro');
  });
  it('stopCloudGpu is confirmed only when RunPod no longer lists the pod', async () => {
    vi.stubGlobal('fetch', vi.fn(browser({ exists: false })));
    expect((await CONFIRMS.stopCloudGpu({}, { ok: true, message: '', data: { podId: 'podabc123' } }, { changes: [] })).ok).toBe(true);
    vi.stubGlobal('fetch', vi.fn(browser({ exists: true })));
    expect((await CONFIRMS.stopCloudGpu({}, { ok: true, message: '', data: { podId: 'podabc123' } }, { changes: [] })).ok).toBe(false);
  });
});
