// TRAINING STUDIO AD LOCK — the AD's training tools are the page's own actions, refuse honestly, and every
// change is read back from the GPU by run id (never the tool's own words). Owner rules 2026-11-12: paid plans only;
// a saved version counts only when it is read back from the user's storage with the same size.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/training/training-storage', () => ({
  uploadClip: vi.fn(async () => 'u1/d1/clips/x.mp4'),
  clipDownloadUrls: vi.fn(async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://store.example/${p}?sig`]))),
  versionUploadUrl: vi.fn(async (_d: string, step: number) => ({ path: `u1/d1/versions/step_${step}.safetensors`, url: `https://store.example/up/${step}` })),
  storedSize: vi.fn(async () => 428_000_000),
}));
vi.mock('@/lib/providerStore', async (orig) => ({
  ...(await orig<typeof import('@/lib/providerStore')>()),
  getProviderConfig: () => ({ comfyMachines: { cloud: { url: 'https://pod-8888.proxy.runpod.net', token: 't'.repeat(40) } } }),
}));

import { getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS, READ_ONLY } from '@/lib/assistant-director/ad-change-check';
import { setPersonaAccount } from '@/lib/assistant-director/ad-persona-switch';
import { useTrainingStore, type StudioClip } from '@/stores/training-store';
import * as storage from '@/lib/training/training-storage';
import { useCloudGpuStore as gpuSplitStore } from '@/lib/cloud-gpu/cloud-gpu';
import { beforeEach as gpuSplitBeforeEach } from 'vitest';
// gpu split (2026-11-20): training talks to the TRAINING rental (training-store connectedPod) — ready at the same pod
gpuSplitBeforeEach(() => gpuSplitStore.setState({ training: { podId: 'pod', url: 'https://pod-8888.proxy.runpod.net', token: 't'.repeat(40),
  gpu: 'NVIDIA A100-SXM4-80GB', costPerHr: 2, maxHours: 3, profile: 'train', rentedAt: new Date().toISOString(), phase: 'ready', detail: 'ready to train',
  minutesLeft: null, busyWith: [], idleSince: null, idleWarned: false, lastChecked: 0 } }));

const clip = (i: number, o: Partial<StudioClip> = {}): StudioClip => ({ id: `c${i}`, name: `take${i}.mp4`, scene: 'Scene 1', seconds: 6,
  hasVoice: true, people: 1, caption: 'ANA_ST, close-up', captionBy: 'person', reviewed: true, leftOut: false, heldOut: false,
  uploaded: true, storagePath: `u1/d1/clips/take${i}.mp4`, ...o });
const podCalls: { path: string; method: string; body?: unknown }[] = [];
let phase = 'training';
let checkpoints: number[] = [];

beforeEach(() => {
  podCalls.length = 0;
  phase = 'training';
  checkpoints = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    podCalls.push({ path: u.pathname, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
    if (u.pathname === '/gate/status') return json({ minutes_left: null }); // the hours check (no time limit here)
    if (u.pathname === '/gate/train' && init?.method === 'POST') return json({ jobId: 'job-1' }, 201);
    if (u.pathname === '/gate/train/job-1') return json({ jobId: 'job-1', phase, step: 10, total: 2000, metrics: { loss: 0.5 }, s_per_step: 74.9,
      previews: [], checkpoints, error: null, started: 0 });
    if (u.pathname === '/gate/train/job-1/stop') { phase = 'stopped'; return json({ jobId: 'job-1', stopping: true }); }
    if (u.pathname === '/gate/train/job-1/publish') return json({ bytes: 428_000_000 });
    return json({ error: 'no' }, 404);
  }));
  useTrainingStore.setState({ target: { kind: 'actor', entityId: 'e1', name: 'Ana', person: true }, datasetId: 'd1', consent: true, job: null,
    clips: Array.from({ length: 25 }, (_, i) => clip(i)), choices: { preset: 'actor', trigger: 'ANA_ST' }, kept: {} });
  setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });
});
afterEach(() => vi.unstubAllGlobals());

describe('honesty buckets', () => {
  it('reading tools are look-only; start/stop are read back from the GPU', () => {
    expect(READ_ONLY.has('readTrainingStudio') && READ_ONLY.has('explainTrainingSetting')).toBe(true);
    expect('startTraining' in CONFIRMS && 'stopTraining' in CONFIRMS).toBe(true);
    expect(getADTool('startTraining')?.classification).toBe('costly'); // asks first
  });
});

describe('paid plans only', () => {
  it('a free account: the AD reads it plainly and start refuses', async () => {
    setPersonaAccount({ userId: 'u1', tier: 'free', proStorageGb: null, savedPick: null });
    expect((await getADTool('readTrainingStudio')!.run({})).message).toContain('Pro only');
    expect(await getADTool('startTraining')!.precheck!({})).toContain('not on this plan');
    const r = await getADTool('startTraining')!.run({});
    expect(r.ok).toBe(false);
    expect(r.errorKind).toBe('permission-denied');
    expect(podCalls).toHaveLength(0); // nothing reached the GPU
  });
});

describe('startTraining', () => {
  it('refuses with the checklist reason until a PERSON approved every caption', async () => {
    useTrainingStore.setState({ clips: Array.from({ length: 25 }, (_, i) => clip(i, { reviewed: false, captionBy: 'ai' })) });
    expect(await getADTool('startTraining')!.precheck!({})).toContain('not reviewed by a person');
    expect(podCalls).toHaveLength(0);
  });
  it('sends the clips (minus 3 held back) with signed links, and the read-back asks the GPU by run id', async () => {
    const t = getADTool('startTraining')!;
    expect(await t.precheck!({})).toBeNull();
    const r = await t.run({});
    expect(r.ok, r.message).toBe(true);
    const sent = podCalls.find((c) => c.path === '/gate/train')!.body as { clips: { url: string; test?: boolean }[] };
    expect(sent.clips.filter((c) => !c.test)).toHaveLength(22); // the 3 held back go as test clips (previews only)
    expect(sent.clips.filter((c) => c.test)).toHaveLength(3);
    expect(sent.clips.every((c) => c.url.startsWith('https://'))).toBe(true);
    const v = await CONFIRMS.startTraining({}, r, { changes: [] });
    expect(v.ok).toBe(true);
    expect(podCalls.at(-1)?.path).toBe('/gate/train/job-1');
  });
  it('the read-back fails loudly when the GPU says the run failed', async () => {
    const r = await getADTool('startTraining')!.run({});
    phase = 'failed';
    expect((await CONFIRMS.startTraining({}, r, { changes: [] })).ok).toBe(false);
  });
});

describe('saved versions (owner item 1)', () => {
  it('a version counts as saved only after storage is read back with a size', async () => {
    await getADTool('startTraining')!.run({});
    checkpoints = [250];
    vi.mocked(storage.storedSize).mockResolvedValueOnce(null); // upload "finished" but nothing is there
    await useTrainingStore.getState().refresh();
    expect(useTrainingStore.getState().job!.published[250]).toBeUndefined();
    expect(useTrainingStore.getState().job!.publishErrors[250]).toContain('not in storage');
  });
  it('keeping a version re-reads its size; a mismatch is refused', async () => {
    await getADTool('startTraining')!.run({});
    checkpoints = [500];
    await useTrainingStore.getState().refresh();
    expect(useTrainingStore.getState().job!.published[500]?.bytes).toBe(428_000_000);
    vi.mocked(storage.storedSize).mockResolvedValueOnce(1);
    await expect(useTrainingStore.getState().keepVersion(500, 'Ana v1')).rejects.toThrow('does not match');
    const kept = await useTrainingStore.getState().keepVersion(500, 'Ana v1');
    expect(kept.consent).toBe(true);
  });
});

describe('stopTraining', () => {
  it('stops on the GPU and the read-back sees "stopped"', async () => {
    await getADTool('startTraining')!.run({});
    const r = await getADTool('stopTraining')!.run({});
    expect(r.ok).toBe(true);
    const v = await CONFIRMS.stopTraining({}, r, { changes: [] });
    expect(v.ok && v.checked).toContain('stopped');
  });
});
