// GPU KIT BY LINK + DISK SPACE LOCK (owner, live Step 4, 2026-11-14). RunPod refused every rent with 413 ("Request body
// exceeds the 102400 byte limit") because the ~150 KB kit rode in the pod's env. Now: the kit lives in OUR storage named
// by its sha256; the pod env carries only KIT_URL + KIT_SHA256 and the pod refuses a kit that doesn't match. A 413 is
// said as OUR bug (never "the network"), and the AD never retries a rent that a retry can't fix. Disk space is ONE
// setting (default 350, min 300) sent as RunPod v2's `disk` and read back after the pod is made.
// Mocked RunPod + storage; NO real rent.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('@/lib/usageStore', () => ({ recordUsageEvent: vi.fn(), setGpuShareWords: vi.fn() }));
vi.mock('@/lib/providerStore', async (orig) => {
  const real = await orig<typeof import('@/lib/providerStore')>();
  let mem: import('@/lib/providerStore').UserProviderConfig = {};
  return { ...real, getProviderConfig: () => mem, saveProviderConfig: (c: typeof mem) => { mem = c; } };
});
// Our storage, faked: `bucket` = what is stored; `noBucket` = the migration hasn't run.
const store = vi.hoisted(() => ({ bucket: new Map<string, Uint8Array>(), noBucket: false, uploads: 0 }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ storage: { from: () => ({
    createSignedUrl: async (path: string, ttl: number) => store.bucket.has(path)
      ? { data: { signedUrl: `https://proj.supabase.co/storage/v1/object/sign/gpu-kit/${path}?token=${'x'.repeat(400)}&ttl=${ttl}` }, error: null }
      : { data: null, error: { message: 'Object not found' } },
    upload: async (path: string, blob: Blob) => {
      if (store.noBucket) return { data: null, error: { message: 'Bucket not found' } };
      store.uploads++;
      store.bucket.set(path, new Uint8Array(await blob.arrayBuffer()));
      return { data: { path }, error: null };
    },
  }) } }),
}));

import { rentPod, podBody, ENTRYPOINT, RentFail, MAX_POD_BODY_BYTES, TOO_LARGE_LINE } from '@/lib/cloud-gpu/runpod';
import { GPU_KIT_B64, GPU_KIT_SHA256, GPU_KIT_FETCH_SH } from '@/lib/cloud-gpu/gpu-kit.generated';
import { KIT_PATH } from '@/lib/cloud-gpu/kit-store';
import { rentCloudGpu, rentCardLine, useCloudGpuStore, cloudGpuStatus } from '@/lib/cloud-gpu/cloud-gpu';
import { DEFAULT_POD_DISK_GB, MIN_POD_DISK_GB } from '@/lib/cloud-gpu/providers';
import { getProviderConfig, saveProviderConfig } from '@/lib/providerStore';
import { setPersonaAccount } from '@/lib/assistant-director/ad-persona-switch';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { failureNoteLine } from '@/lib/assistant-director/ad-errors';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';

const A100 = 'NVIDIA A100-SXM4-80GB';
type Call = { url: string; method: string; body?: any };
let calls: Call[] = [];
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });

/** A fake RunPod v2: `post` overrides the POST /pods answer; `disk` = what GET /pods/{id} says it gave. */
function runpod(o: { post?: () => Response; disk?: number } = {}) {
  let deleted = false;
  return async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    calls.push({ url: u.pathname, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    if (u.pathname === '/v2/catalog/gpus') return json({ gpus: [{ id: A100, name: 'A100 SXM', manufacturer: 'Nvidia', memory: 80, secure: true, price: { secure: 1.79 } }] });
    if (u.pathname === '/v2/account/secrets') return json({ secrets: [{ name: 'hf_token' }] });
    if (u.pathname === '/v2/pods' && init.method === 'POST') {
      if (o.post) return o.post();
      const b = JSON.parse(String(init.body));
      return json({ id: 'podabc123', cost: 1.79, gpu: { id: b.gpu.id }, disk: b.disk });
    }
    if (u.pathname === '/v2/pods/podabc123' && init.method === 'DELETE') { deleted = true; return new Response(null, { status: 204 }); }
    if (u.pathname === '/v2/pods/podabc123') return deleted ? json({}, 404) : json({ id: 'podabc123', status: 'RUNNING', cost: 1.79, disk: o.disk ?? 350 });
    return json({ error: 'nope' }, 500);
  };
}
const req = { maxPricePerHour: 2.5, maxHours: 3, gpu: A100, profile: 'render' as const, hfSecretName: 'hf_token', origins: ['https://storytown.us'], diskGb: 350 };
const failOf = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return e as RentFail; } };
const posts = () => calls.filter((c) => c.url === '/v2/pods' && c.method === 'POST');

beforeEach(() => { calls = []; store.bucket.clear(); store.noBucket = false; store.uploads = 0; vi.unstubAllGlobals();
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://proj.supabase.co'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'; });

describe('the kit travels by link, never in the request', () => {
  it('the whole POST /pods body stays under 90 KB even with the longest token, secret name, origins and link', () => {
    const longest = { ...req, hfSecretName: 'h'.repeat(64), origins: ['https://' + 'a'.repeat(240) + '.storytown.us', 'http://localhost:3000'] };
    const body = podBody('f'.repeat(64), longest, { url: 'https://proj.supabase.co/storage/v1/object/sign/gpu-kit/' + 'x'.repeat(4000), sha256: GPU_KIT_SHA256 });
    expect(Buffer.byteLength(JSON.stringify(body))).toBeLessThan(MAX_POD_BODY_BYTES);
    expect(MAX_POD_BODY_BYTES).toBeLessThanOrEqual(90_000);
  });
  it('rent: env has KIT_URL (our storage, signed) + KIT_SHA256 = the kit’s real sha256 — no kit bytes; the kit is uploaded once', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod()));
    await rentPod('k', req);
    await rentPod('k', req);
    const env = posts()[0].body.env as Record<string, string>;
    expect(env.KIT_SHA256).toBe(GPU_KIT_SHA256);
    expect(env.KIT_URL).toContain(`/gpu-kit/${KIT_PATH}?token=`);
    expect(Object.keys(env).some((k) => k.startsWith('STORYTOWN_KIT'))).toBe(false);
    expect(JSON.stringify(posts()[0].body)).not.toContain(GPU_KIT_B64.slice(0, 200));
    expect(Buffer.byteLength(JSON.stringify(posts()[0].body))).toBeLessThan(90_000);
    expect(store.uploads).toBe(1); // second rent: already there, only a new link
    const stored = store.bucket.get(KIT_PATH)!;
    expect(createHash('sha256').update(stored).digest('hex')).toBe(GPU_KIT_SHA256);
  });
  it('GPU_KIT_SHA256 is the sha256 of the kit bytes, and the kit module is what the repo files make', () => {
    expect(createHash('sha256').update(Buffer.from(GPU_KIT_B64, 'base64')).digest('hex')).toBe(GPU_KIT_SHA256);
    expect(() => execFileSync('node', ['scripts/build-gpu-kit.mjs', '--check'], { stdio: 'pipe' })).not.toThrow();
    expect(ENTRYPOINT).toEqual(['bash', '-c', GPU_KIT_FETCH_SH]);
  });
  it('no storage place yet → the plain "isn\'t uploaded yet" line, nothing rented ($0)', async () => {
    store.noBucket = true;
    vi.stubGlobal('fetch', vi.fn(runpod()));
    const e = await failOf(rentPod('k', req));
    expect(e?.kind).toBe('kit-missing');
    expect(e?.message).toMatch(/^The GPU setup package isn't uploaded yet — .*027_gpu_kit_bucket\.sql.*\$0/);
    expect(posts()).toHaveLength(0);
  });
});

describe('the pod checks the kit before running ANY of it (fetch-kit.sh = the entrypoint)', () => {
  const T = mkdtempSync(join(tmpdir(), 'fetch-kit-'));
  mkdirSync(join(T, 'src/gpu-pod'), { recursive: true });
  writeFileSync(join(T, 'src/gpu-pod/boot.sh'), 'echo BOOTED "$KIT_FILE"\n');
  execFileSync('tar', ['czf', join(T, 'kit.tar.gz'), '-C', join(T, 'src'), 'gpu-pod/boot.sh']);
  const sha = createHash('sha256').update(execFileSync('cat', [join(T, 'kit.tar.gz')])).digest('hex');
  const run = (kitSha: string, dir: string) => spawnSync('bash', ['-c', GPU_KIT_FETCH_SH], { encoding: 'utf8', env: { PATH: process.env.PATH,
    KIT_URL: `file://${join(T, 'kit.tar.gz')}`, KIT_SHA256: kitSha, BOOT_KIT_FILE: join(T, `got-${dir}.tar.gz`), BOOT_KIT_DIR: join(T, dir), BOOT_NO_SERVE: '1' } });
  it('a wrong hash → non-zero, a plain message, boot.sh never runs', () => {
    const r = run('0'.repeat(64), 'bad');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('did not match its fingerprint');
    expect(r.stdout).not.toContain('BOOTED');
  });
  it('no hash → refused too', () => {
    const r = run('', 'none');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('KIT_SHA256');
  });
  it('the right hash → boot.sh runs with the verified file', () => {
    const r = run(sha, 'good');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`BOOTED ${join(T, 'got-good.tar.gz')}`);
  });
});

describe('RunPod 4xx → the plain truth (never "the network")', () => {
  it('413 → app-bug: "too large for RunPod — this is our bug; nothing was rented or charged"', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod({ post: () => json({ error: 'Request body exceeds the 102400 byte limit' }, 413) })));
    const e = await failOf(rentPod('k', req));
    expect(e?.kind).toBe('app-bug');
    expect(e?.message).toBe(TOO_LARGE_LINE);
    expect(TOO_LARGE_LINE).toBe("Story Town's setup package is too large for RunPod — this is our bug; nothing was rented or charged.");
  });
  it('another 4xx → RunPod\'s own reason, plain (kind refused); a 5xx stays a provider (network) failure', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod({ post: () => json({ error: 'There are no longer any instances available with the requested specifications.' }, 400) })));
    const e = await failOf(rentPod('k', req));
    expect(e?.kind).toBe('refused');
    expect(e?.message).toBe('RunPod refused it: There are no longer any instances available with the requested specifications. Nothing was rented.');
    vi.stubGlobal('fetch', vi.fn(runpod({ post: () => json({ error: 'upstream' }, 503) })));
    expect((await failOf(rentPod('k', req)))?.kind).toBe('provider');
  });
});

describe('disk space: ONE setting, sent as v2 `disk`, read back', () => {
  const pro = () => setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });
  const routeFake = () => vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    return json({ ok: true, pod: { podId: 'podabc123', url: 'https://podabc123-8888.proxy.runpod.net', token: 'T'.repeat(64), gpu: A100, costPerHr: 1.79, maxHours: 3, profile: 'render', rentedAt: new Date().toISOString() } });
  });
  beforeEach(() => { useCloudGpuStore.setState({ rental: null, lastError: null }); pro(); saveProviderConfig({ runpodKey: 'rk' }); });

  it('the request carries `disk` = the setting (default 350; the server sends what it is given)', async () => {
    vi.stubGlobal('fetch', routeFake());
    await rentCloudGpu({ maxHours: 3, maxPricePerHour: 2.5 });
    expect(calls[0].body.diskGb).toBe(DEFAULT_POD_DISK_GB);
    useCloudGpuStore.setState({ rental: null }); calls = [];
    saveProviderConfig({ ...getProviderConfig(), runpodDiskGb: 420 });
    await rentCloudGpu({ maxHours: 3, maxPricePerHour: 2.5 });
    expect(calls[0].body.diskGb).toBe(420);
    expect(rentCardLine({ maxHours: 3 })).toContain('· 420 GB disk ·');
    expect(getADTool('rentCloudGpu')!.ask!({ hours: 3 })).toContain('· 420 GB disk ·'); // the AD's card: the same setting
    calls = [];
    vi.stubGlobal('fetch', vi.fn(runpod({ disk: 420 })));
    await rentPod('k', { ...req, diskGb: 420 });
    expect(posts()[0].body.disk).toBe(420);
  });
  it('under 320 GB → refused with the plain line BEFORE any call (button/AD and server)', async () => {
    saveProviderConfig({ ...getProviderConfig(), runpodDiskGb: 250 });
    const f = vi.fn(runpod());
    vi.stubGlobal('fetch', f);
    await expect(rentCloudGpu({ maxHours: 3, maxPricePerHour: 2.5 })).rejects.toThrow(`The full LTX pack needs at least ${MIN_POD_DISK_GB} GB`);
    const e = await failOf(rentPod('k', { ...req, diskGb: 250 }));
    expect(e?.kind).toBe('bad-input');
    expect(e?.message).toContain('The full LTX pack needs at least 320 GB');
    expect(f).not.toHaveBeenCalled();
  });
  it('RunPod gave less disk than asked → the pod is stopped at once (read back gone) and it says so plainly', async () => {
    vi.stubGlobal('fetch', vi.fn(runpod({ disk: 50 })));
    const e = await failOf(rentPod('k', req));
    expect(calls.some((c) => c.method === 'DELETE' && c.url === '/v2/pods/podabc123')).toBe(true);
    expect(e?.message).toBe('RunPod gave this pod only 50 GB of disk space, not the 350 GB asked — the full LTX pack would not fit. '
      + 'Stopped it at once (checked: gone); you pay only for the seconds it ran.');
  });
});

describe('install space: by REAL free space, never by "the folder exists" (owner 300 GB rule)', () => {
  it('the request asks for NO persistent volume (`mounts`): the space is the container `disk` = the setting', () => {
    const b = podBody('t'.repeat(64), req, { url: 'https://x.supabase.co/k', sha256: 'a'.repeat(64) });
    expect(b).not.toHaveProperty('mounts');
    expect(b.disk).toBe(req.diskGb);
  });
  it('the pod picks its install root by df (gpu-pod/test-pick-root.sh: /workspace 20 + root 350 → root; 400 → workspace; both small → refused)', () => {
    const r = spawnSync('bash', ['gpu-pod/test-pick-root.sh'], { encoding: 'utf8' });
    expect(r.stdout).toContain('INSTALL-ROOT LOCK OK');
    expect(r.status).toBe(0);
  });
  const browserWith = (gateBody: unknown) => vi.fn(async (url: string) => {
    if (url === '/api/cloud-gpu/status') return json({ ok: true, state: { exists: true, status: 'RUNNING' } });
    if (url.endsWith('/gate/status')) return json(gateBody);
    return json({ error: 'no' }, 404);
  });
  const booting = () => useCloudGpuStore.setState({ lastError: null, rental: { podId: 'podabc123', url: 'https://podabc123-8888.proxy.runpod.net', token: 'T'.repeat(64),
    gpu: A100, costPerHr: 1.79, maxHours: 3, profile: 'render', rentedAt: new Date().toISOString(), phase: 'booting', detail: '', minutesLeft: null,
    busyWith: [], idleSince: null, idleWarned: false, lastChecked: 0 } });
  it('the pod’s own free space at boot reaches the clock: "setting up — downloading · 348 GB free"', async () => {
    saveProviderConfig({ runpodKey: 'rk' }); booting();
    vi.stubGlobal('fetch', browserWith({ phase: 'downloading', ok: true, free_gb: 348 }));
    const r = await cloudGpuStatus();
    expect(r!.freeGb).toBe(348);
    expect(r!.detail).toBe('setting up — downloading · 348 GB free');
  });
  it('too little space → failed:disk with the plain reason → phase failed (the clock stops the pod, like a kit refusal)', async () => {
    saveProviderConfig({ runpodKey: 'rk' }); booting();
    const why = 'The GPU has only 20 GB free — the full LTX pack needs 300 GB. Stopped; nothing installed.';
    vi.stubGlobal('fetch', browserWith({ phase: 'failed:disk', ok: false, detail: why }));
    const r = await cloudGpuStatus();
    expect(r!.phase).toBe('failed');
    expect(r!.detail).toContain(why);
  });
});

describe('AD: one try for a rent a retry can\'t fix; a network failure may retry once', () => {
  const pro = () => setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });
  // The rent tool first reads RunPod's live list (THE pick, cc/gpu-price) — answer it, then the rent route.
  const MARKET = [{ id: 'NVIDIA A100-SXM4-80GB', name: 'A100 SXM', memoryGb: 80, pricePerHour: 2.19, fit: 'proven' }];
  const rentRoute = (answer: () => Response) => vi.fn(async (url: string) => {
    if (url === '/api/cloud-gpu/gpus') return json({ ok: true, gpus: MARKET });
    calls.push({ url, method: 'POST' }); return answer();
  });
  const rentCalls = () => calls.filter((c) => c.url === '/api/cloud-gpu/rent').length;
  beforeEach(() => { useCloudGpuStore.setState({ rental: null, lastError: null }); pro(); saveProviderConfig({ runpodKey: 'rk' }); endADMove(); });

  it('after an app-bug (413) failure: no second rent call, and nothing it says contains "network"', async () => {
    const t = getADTool('rentCloudGpu')!;
    vi.stubGlobal('fetch', rentRoute(() => json({ ok: false, kind: 'app-bug', reason: TOO_LARGE_LINE }, 500)));
    beginADMove();
    expect(await t.precheck!({ hours: 3, capPerHour: 2.5 })).toBeNull();
    const res = await t.run({ hours: 3, capPerHour: 2.5 });
    expect(res.ok).toBe(false);
    expect(res.errorKind).not.toBe('network');
    expect(`${res.message}\n${failureNoteLine(res.errorKind!)}`).not.toMatch(/network/i);
    const again = await t.precheck!({ hours: 3, capPerHour: 2.5 }); // the executor runs precheck before any ask card or run
    expect(again).toMatch(/Not renting again/);
    expect(again).toContain('$0 spent');
    expect(again).not.toMatch(/network/i);
    expect(rentCalls()).toBe(1);
    endADMove(); beginADMove(); // the director's NEXT message may try again
    expect(await t.precheck!({ hours: 3, capPerHour: 2.5 })).toBeNull();
  });
  it.each(['refused', 'kit-missing', 'over-cap', 'no-key', 'bad-input'])('%s → no second try in the same message', async (kind) => {
    const t = getADTool('rentCloudGpu')!;
    vi.stubGlobal('fetch', rentRoute(() => json({ ok: false, kind, reason: 'why' }, 400)));
    beginADMove();
    await t.run({ hours: 3, capPerHour: 2.5 });
    expect(await t.precheck!({ hours: 3, capPerHour: 2.5 })).toMatch(/Not renting again/);
  });
  it('a network failure may retry ONCE, not twice', async () => {
    const t = getADTool('rentCloudGpu')!;
    vi.stubGlobal('fetch', rentRoute(() => json({ ok: false, kind: 'provider', reason: 'Could not reach RunPod: timeout' }, 502)));
    beginADMove();
    await t.run({ hours: 3, capPerHour: 2.5 });
    expect(await t.precheck!({ hours: 3, capPerHour: 2.5 })).toBeNull();
    await t.run({ hours: 3, capPerHour: 2.5 });
    expect(await t.precheck!({ hours: 3, capPerHour: 2.5 })).toMatch(/Not renting again/);
  });
});
