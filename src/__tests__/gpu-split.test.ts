// @vitest-environment jsdom
/* GPU SPLIT (owner 2026-11-20): a SHOTS GPU and a TRAINING GPU, separate, able to run at the same time.
   1. store migration: the old single rental (render | both) → the shots GPU; no training GPU yet;
   2. the two rentals are independent — stopping / reading one never touches the other;
   3. training uses the TRAINING rental (an old 'both' shots pod only as the fallback, a plain shots pod never);
   4. the training GPU stops itself after the run ends ONLY once every saved version is in storage;
   5. "both" is no longer offered anywhere (Settings, the AD's rent, the server's rent);
   6. "Put on my GPU" after a split run: the version FROM STORAGE onto the SHOTS GPU (gate /gate/loras, signed link);
      no shots GPU → the plain "Rent a shots GPU to use it" (never a silent no-op);
   7. the training GPU rents the disk training needs (boot.sh PROFILE=train, ×2), not the shots 320 GB minimum. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@/lib/usageStore', () => ({ recordUsageEvent: vi.fn(), setGpuShareWords: vi.fn() }));
vi.mock('@/lib/training/training-storage', async (orig) => ({ ...(await orig<typeof import('@/lib/training/training-storage')>()),
  clipDownloadUrls: vi.fn(async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://store.example/signed/${p}?token=s`]))) }));
vi.mock('@/lib/providerStore', async (orig) => {
  const real = await orig<typeof import('@/lib/providerStore')>();
  let mem: import('@/lib/providerStore').UserProviderConfig = {};
  return { ...real, getProviderConfig: () => mem, saveProviderConfig: (c: typeof mem) => { mem = c; } };
});

import { cloudGpuStatus, migrateGpuStore, rentalOf, stopCloudGpu, useCloudGpuStore, type Rental } from '@/lib/cloud-gpu/cloud-gpu';
import { connectedPod, gpuHoldsUnsaved, previewFile, putVersionOnShotsGpu, stopTrainingGpuWhenStored, useTrainingStore, type TrainJob } from '@/stores/training-store';
import { diskRefusal, TRAIN_MODELS_GB, TRAIN_NEED_FREE_GB, TRAIN_POD_DISK_GB } from '@/lib/cloud-gpu/providers';
import { useErrorLogStore } from '@/stores/error-log-store';
import { rentPod } from '@/lib/cloud-gpu/runpod';

const rental = (id: string, o: Partial<Rental> = {}): Rental => ({ podId: id, url: `https://${id}-8888.proxy.runpod.net`, token: 'T'.repeat(64),
  gpu: 'NVIDIA A100-SXM4-80GB', costPerHr: 2, maxHours: 3, profile: 'render', rentedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
  phase: 'ready', detail: 'ready', minutesLeft: 100, busyWith: [], idleSince: null, idleWarned: false, lastChecked: 0, ...o });
const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
const realFetch = globalThis.fetch;
let stopped: string[] = [];
let gateCalls: { url: string; body: Record<string, unknown> }[] = [];
beforeEach(() => {
  stopped = []; gateCalls = [];
  useErrorLogStore.setState({ entries: [], unreadCount: 0 });
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (url === '/api/cloud-gpu/stop') { stopped.push(body.podId); return json({ ok: true, gone: true }); }
    if (url === '/api/cloud-gpu/status') return json({ ok: true, state: { exists: true, status: 'RUNNING' } });
    if (url.endsWith('/gate/loras')) { gateCalls.push({ url, body }); return json({ lora_name: `storytown/${body.name}`, bytes: 9 }); }
    if (url.includes('/gate/train/') && url.endsWith('/install')) { gateCalls.push({ url, body }); return json({ lora_name: 'storytown/train-j1-step250.safetensors', bytes: 9 }); }
    if (url.endsWith('/gate/status')) return json({ phase: 'ready', ok: true, minutes_left: 90, busy: true, busy_with: ['training'] });
    return json({});
  }) as unknown as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; useCloudGpuStore.setState({ rental: null, training: null, lastError: null, trainingLastError: null }); });

describe('1 · migration of the old single rental', () => {
  it('render → shots, both → shots (it still trains), no training GPU; an empty store stays empty', () => {
    const r = rental('old1');
    expect(migrateGpuStore({ rental: r })).toEqual({ rental: r, training: null });
    const b = rental('old2', { profile: 'both' });
    expect(migrateGpuStore({ rental: b })).toEqual({ rental: b, training: null });
    expect(migrateGpuStore(undefined)).toEqual({ rental: null, training: null });
    const opts = (useCloudGpuStore as unknown as { persist: { getOptions: () => { version?: number; migrate?: unknown } } }).persist.getOptions();
    expect(opts.version).toBe(1);
    expect(opts.migrate).toBe(migrateGpuStore);
  });
});

describe('2 · two GPUs, independent', () => {
  it('stopping the training GPU never touches the shots GPU, and the other way round', async () => {
    const shots = rental('shots1'), train = rental('train1', { profile: 'train' });
    useCloudGpuStore.setState({ rental: shots, training: train });
    await stopCloudGpu('training');
    expect(stopped).toEqual(['train1']);
    expect(rentalOf('training')).toBeNull();
    expect(rentalOf('shots')).toEqual(shots);
    useCloudGpuStore.setState({ training: train });
    await stopCloudGpu();
    expect(stopped).toEqual(['train1', 'shots1']);
    expect(rentalOf('shots')).toBeNull();
    expect(rentalOf('training')).toEqual(train);
  });
  it('reading the training GPU moves only its own slot (and never makes it the shots machine)', async () => {
    const shots = rental('shots1', { phase: 'booting', detail: 'setting up' });
    useCloudGpuStore.setState({ rental: shots, training: rental('train1', { profile: 'train', phase: 'booting' }) });
    const t = await cloudGpuStatus('training');
    expect(t?.phase).toBe('ready');
    expect(t?.detail).toMatch(/ready to train · busy: training/);
    expect(rentalOf('shots')).toEqual(shots);
    const { getComfyMachines, getProviderConfig } = await import('@/lib/providerStore');
    expect(getComfyMachines(getProviderConfig()).cloud.url ?? '').not.toBe(t!.url);
  });
});

describe('3 · training uses the training rental', () => {
  it('the ready training GPU; an old both shots pod as fallback; a plain shots pod never', () => {
    useCloudGpuStore.setState({ rental: rental('shots1'), training: rental('train1', { profile: 'train' }) });
    expect(connectedPod().url).toContain('train1');
    useCloudGpuStore.setState({ training: null });
    expect(() => connectedPod()).toThrow(/No training GPU rented/);
    useCloudGpuStore.setState({ rental: rental('both1', { profile: 'both' }) });
    expect(connectedPod().url).toContain('both1');
    useCloudGpuStore.setState({ training: rental('train2', { profile: 'train', phase: 'booting' }) });
    expect(connectedPod().url).toContain('both1'); // still setting up → the old both pod keeps training
    useCloudGpuStore.setState({ rental: null });
    expect(() => connectedPod()).toThrow(/still setting up/);
  });
});

describe('4 · the training GPU stops itself once every version is stored', () => {
  const job = (o: Partial<TrainJob>): TrainJob => ({ jobId: 'j1', datasetId: 'd1', startedAt: 0, published: {}, publishErrors: {},
    podUrl: 'https://train1-8888.proxy.runpod.net', rented: true, ended: 'done', ...o });
  it('a version not in storage keeps it (loud); all stored → stopped and checked gone; the shots GPU stays', async () => {
    useCloudGpuStore.setState({ rental: rental('shots1'), training: rental('train1', { profile: 'train' }) });
    let j = job({ publishErrors: { 500: 'upload refused' }, published: { 250: { step: 250, path: 'p', bytes: 1 } } });
    const patch = (p: Partial<TrainJob>) => { j = { ...j, ...p }; };
    await stopTrainingGpuWhenStored(j, [250, 500], patch);
    expect(stopped).toEqual([]);
    expect(j.gpuKept).toBe(true);
    expect(useErrorLogStore.getState().entries.at(-1)?.message).toMatch(/kept running: version 500 did not reach your storage \(upload refused\)/);
    j = job({ published: { 250: { step: 250, path: 'p', bytes: 1 }, 500: { step: 500, path: 'q', bytes: 1 } } });
    await stopTrainingGpuWhenStored(j, [250, 500], patch);
    expect(stopped).toEqual(['train1']);
    expect(rentalOf('training')).toBeNull();
    expect(rentalOf('shots')?.podId).toBe('shots1');
    await stopTrainingGpuWhenStored(j, [250, 500], patch); // once per run
    expect(stopped).toEqual(['train1']);
  });
  it('a run still going, or paused, never stops it', async () => {
    useCloudGpuStore.setState({ training: rental('train1', { profile: 'train' }) });
    await stopTrainingGpuWhenStored(job({ ended: undefined }), [], () => {});
    await stopTrainingGpuWhenStored(job({ ended: 'paused' }), [], () => {});
    expect(stopped).toEqual([]);
  });
  it('the idle rule may not stop a GPU that holds an unsaved version (run 2, 2026-11-21: 8 versions lost)', () => {
    const url = 'https://train1-8888.proxy.runpod.net';
    const status = { checkpoints: [250, 500] } as unknown as TrainJob['status'];
    useTrainingStore.setState({ job: job({ status, published: { 250: { step: 250, path: 'p', bytes: 1 } }, publishErrors: { 500: 'too large' } }) });
    expect(gpuHoldsUnsaved(url)).toBe(true);
    expect(gpuHoldsUnsaved('https://other-8888.proxy.runpod.net')).toBe(false); // another pod: not this run's
    useTrainingStore.setState({ job: job({ ended: undefined }) });
    expect(gpuHoldsUnsaved(url)).toBe(true); // still training
    useTrainingStore.setState({ job: job({ status, published: { 250: { step: 250, path: 'p', bytes: 1 }, 500: { step: 500, path: 'q', bytes: 1 } } }) });
    expect(gpuHoldsUnsaved(url)).toBe(false); // all stored → the idle rule applies again
    useTrainingStore.setState({ job: null });
  });
  it('previews count too: an unsaved preview keeps the GPU (idle rule + end-of-run stop); saved → it stops', async () => {
    const url = 'https://train1-8888.proxy.runpod.net';
    const rel = '/gate/train/j1/file?path=samples/step_000250_1.mp4';
    expect(previewFile(rel)).toBe('step_000250_1.mp4');
    const stored = { 250: { step: 250, path: 'p', bytes: 1 } };
    const status = { checkpoints: [250], previews: [{ step: 250, index: 1, url: rel }] } as unknown as TrainJob['status'];
    useTrainingStore.setState({ job: job({ status, published: stored }) });
    expect(gpuHoldsUnsaved(url)).toBe(true);
    useCloudGpuStore.setState({ training: rental('train1', { profile: 'train' }) });
    let j = job({ status, published: stored, previewErrors: { 'step_000250_1.mp4': 'storage refused it' } });
    const patch = (p: Partial<TrainJob>) => { j = { ...j, ...p }; };
    await stopTrainingGpuWhenStored(j, [250], patch);
    expect(stopped).toEqual([]);
    expect(useErrorLogStore.getState().entries.at(-1)?.message).toMatch(/1 preview did not reach your storage \(storage refused it\)/);
    j = job({ status, published: stored, previewsSaved: { 'step_000250_1.mp4': { path: 'v', bytes: 9 } } });
    useTrainingStore.setState({ job: j });
    expect(gpuHoldsUnsaved(url)).toBe(false);
    await stopTrainingGpuWhenStored(j, [250], patch);
    expect(stopped).toEqual(['train1']);
    useTrainingStore.setState({ job: null });
  });
  it('the clock checks it before its idle stop', () => {
    const src = readFileSync('src/components/CloudGpuClock.tsx', 'utf8');
    expect(src.indexOf('gpuHoldsUnsaved(r.url)')).toBeGreaterThan(0);
    expect(src.indexOf('gpuHoldsUnsaved(r.url)')).toBeLessThan(src.indexOf("stopNow('idle')"));
  });
});

describe('5 · "both" is no longer offered', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it('not in Settings, not in the AD rent, refused by the server rent', async () => {
    expect(read('src/components/settings/RentGpuPanel.tsx')).not.toMatch(/value="both"|'both'/);
    expect(read('src/lib/assistant-director/ad-cloud-gpu-tools.ts')).not.toMatch(/'both'/);
    await expect(rentPod('k', { maxPricePerHour: 3, maxHours: 2, gpu: 'x', profile: 'both' as never, hfSecretName: 'h', origins: [], diskGb: 350 }))
      .rejects.toThrow(/Profile must be "render" \(shots\) or "train"/);
  });
});

describe('6 · "Put on my GPU" after a split run → the shots GPU, from storage', () => {
  const v = { jobId: 'j1', step: 250, path: 'u1/d1/versions/step_250.safetensors', podUrl: 'https://train1-8888.proxy.runpod.net' };
  it('installs the stored version on the SHOTS GPU through its /gate/loras door with a signed https link', async () => {
    useCloudGpuStore.setState({ rental: rental('shots1'), training: null }); // the training GPU already stopped itself
    expect(await putVersionOnShotsGpu(v)).toBe('storytown/train-j1-step250.safetensors');
    expect(gateCalls).toEqual([{ url: 'https://shots1-8888.proxy.runpod.net/gate/loras',
      body: { name: 'train-j1-step250.safetensors', url: 'https://store.example/signed/u1/d1/versions/step_250.safetensors?token=s' } }]);
  });
  it('no shots GPU → "Rent a shots GPU to use it"; setting up → said; nothing sent', async () => {
    useCloudGpuStore.setState({ rental: null, training: rental('train1', { profile: 'train' }) });
    await expect(putVersionOnShotsGpu(v)).rejects.toThrow(/Rent a shots GPU to use it/);
    useCloudGpuStore.setState({ rental: rental('shots1', { phase: 'booting' }) });
    await expect(putVersionOnShotsGpu(v)).rejects.toThrow(/shots GPU is still setting up/);
    expect(gateCalls).toEqual([]);
  });
  it('a version not in storage is refused plainly; an old both pod that ran the job uses its own install', async () => {
    useCloudGpuStore.setState({ rental: rental('shots1') });
    await expect(putVersionOnShotsGpu({ ...v, path: undefined })).rejects.toThrow(/not in your storage yet/);
    useCloudGpuStore.setState({ rental: rental('both1', { profile: 'both' }) });
    expect(await putVersionOnShotsGpu({ ...v, podUrl: 'https://both1-8888.proxy.runpod.net' })).toBe('storytown/train-j1-step250.safetensors');
    expect(gateCalls.map((c) => c.url)).toEqual(['https://both1-8888.proxy.runpod.net/gate/train/j1/install']);
  });
  it('the Training Studio button and the Bible card both go through it', () => {
    expect(readFileSync('src/stores/training-store.ts', 'utf8')).toMatch(/tryVersion:[\s\S]{0,200}putVersionOnShotsGpu\(/);
    expect(readFileSync('src/lib/project-lora.ts', 'utf8')).toMatch(/putVersionOnShotsGpu\(/);
    expect(readFileSync('src/components/training/ResultStage.tsx', 'utf8')).toContain('Rent a shots GPU to use it');
  });
});

describe('7 · the training GPU disk = what training needs', () => {
  it('4 model files ×… ×2 headroom, the same number boot.sh hands pick-root.sh; train refused under it, shots keep 320', () => {
    expect(TRAIN_MODELS_GB).toBeCloseTo(70.2);
    expect(TRAIN_NEED_FREE_GB).toBeLessThan(300);
    expect(readFileSync('gpu-pod/boot.sh', 'utf8')).toContain(`[[ "$PROFILE" == train ]] && export NEED_GB="\${NEED_GB:-${TRAIN_NEED_FREE_GB}}"`);
    expect(diskRefusal(TRAIN_POD_DISK_GB, 'train')).toBeNull();
    expect(diskRefusal(TRAIN_POD_DISK_GB - 1, 'train')).toMatch(/Training needs at least/);
    expect(diskRefusal(TRAIN_POD_DISK_GB)).toMatch(/full LTX pack/); // the shots minimum is unchanged
  });
  it('the training card line says it', async () => {
    const { rentCardLine } = await import('@/lib/cloud-gpu/cloud-gpu');
    expect(rentCardLine({ maxHours: 3, role: 'training' })).toContain(`${TRAIN_POD_DISK_GB} GB disk`);
    expect(rentCardLine({ maxHours: 3 })).toContain('350 GB disk');
  });
});
