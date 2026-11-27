// THE 3 TEST CLIPS BECOME THE PREVIEWS (train-previews, 2026-11-20) — LOCKS.md row. The held-out clips (pickHoldOut, by id)
// become choices.previews in Lightricks' own sample shapes (make_config.py → validation.samples), reach the pod as `test`
// clips (tests/, never dataset.json), and the job stores which clip each preview row tests. Pod side: test_make_config.py
// ("3 test clips → 3 music samples …") + test_train_api.py ("a test (held-out) clip is on the pod in tests/ …").
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/training/training-storage', () => ({
  clipDownloadUrls: vi.fn(async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://store.example/${p}?sig`]))),
}));
vi.mock('@/lib/providerStore', async (orig) => ({
  ...(await orig<typeof import('@/lib/providerStore')>()),
  getProviderConfig: () => ({ comfyMachines: { cloud: { url: 'https://pod-8888.proxy.runpod.net', token: 't'.repeat(40) } } }),
}));

import { useTrainingStore, type StudioClip } from '@/stores/training-store';
import { setPersonaAccount } from '@/lib/assistant-director/ad-persona-switch';
import { useCloudGpuStore } from '@/lib/cloud-gpu/cloud-gpu';
import { previewsFor, readiness } from '@/lib/training/training-readiness';
import { previewRows } from '@/lib/training/training-live';
import type { TrainPreset } from '@/lib/training/training-choices';

const clip = (i: number, o: Partial<StudioClip> = {}): StudioClip => ({ id: `id-${i}`, name: `take${i}.mp4`, scene: 'S', seconds: 6, hasVoice: true,
  hasSound: true, people: 1, caption: `RAIN, shot ${i}`, captionBy: 'person', reviewed: true, leftOut: false, heldOut: false, uploaded: true,
  storagePath: `u1/d1/clips/take${i}.mp4`, ...o });
let sent: { choices: Record<string, unknown>; clips: { name: string; caption: string; test?: boolean }[] } | null = null;

beforeEach(() => {
  sent = null;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
    if (u.pathname === '/gate/status') return json({ minutes_left: null });
    if (u.pathname === '/gate/train' && init?.method === 'POST') { sent = JSON.parse(String(init.body)); return json({ jobId: 'job-1' }, 201); }
    return json({ error: 'no' }, 404);
  }));
  // gpu split: training talks to the TRAINING rental (training-store connectedPod)
  useCloudGpuStore.setState({ rental: null, training: { podId: 'pod', url: 'https://pod-8888.proxy.runpod.net', token: 't'.repeat(40),
    gpu: 'NVIDIA A100-SXM4-80GB', costPerHr: 2, maxHours: 3, profile: 'train', rentedAt: new Date().toISOString(), phase: 'ready', detail: 'ready to train',
    minutesLeft: null, busyWith: [], idleSince: null, idleWarned: false, lastChecked: 0 } });
  setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });
});

// clips 0 and 1 are not reviewed → never test clips; the hold-out = the first 3 reviewed: ids 2, 3, 4 (not positions 0–2)
const start = async (preset: TrainPreset) => {
  const clips = Array.from({ length: 26 }, (_, i) => clip(i, i < 2 ? { leftOut: true, reviewed: false } : {}));
  useTrainingStore.setState({ target: { kind: 'look', entityId: 'e1', name: 'Rain' }, datasetId: 'd1', consent: true, job: null, measured: null,
    clips, choices: { preset, trigger: 'RAIN' }, kept: {} });
  await useTrainingStore.getState().start();
  return { body: sent!, job: useTrainingStore.getState().job! };
};

describe('Train: the held-out clips become the previews, by id', () => {
  it('the user\'s own test clips win over the auto-pick (Lightricks: reuse user examples), by id, and stay out of training', async () => {
    const clips = Array.from({ length: 26 }, (_, i) => clip(i, { heldOut: [7, 15, 22].includes(i) }));
    useTrainingStore.setState({ target: { kind: 'look', entityId: 'e1', name: 'Rain' }, datasetId: 'd1', consent: true, job: null, measured: null,
      clips, choices: { preset: 'music', trigger: 'RAIN' }, kept: {} });
    await useTrainingStore.getState().start();
    expect(useTrainingStore.getState().job!.tests!.map((t) => t.id)).toEqual(['id-7', 'id-15', 'id-22']);
    expect(sent!.clips.filter((c) => c.test).map((c) => c.name)).toEqual(['take7.mp4', 'take15.mp4', 'take22.mp4']);
    expect(sent!.clips.filter((c) => !c.test).map((c) => c.name)).not.toContain('take7.mp4');
  });
  it('music: a2v_lora.yaml sample {prompt: the approved caption, audio: that clip\'s sound}', async () => {
    const { body, job } = await start('music');
    expect(body.choices.previews).toEqual([2, 3, 4].map((i) => ({ prompt: `shot ${i}`, audio: `tests/take${i}.mp4.wav` })));
    expect(job.tests!.map((t) => t.id)).toEqual(['id-2', 'id-3', 'id-4']);
    expect(body.clips.filter((c) => c.test).map((c) => c.name)).toEqual(['take2.mp4', 'take3.mp4', 'take4.mp4']);
  });
  it('performance: {prompt, reference_video: that clip}; other kinds: the caption string', async () => {
    expect((await start('performance')).body.choices.previews).toEqual([2, 3, 4].map((i) => ({ prompt: `shot ${i}`, reference_video: `tests/take${i}.mp4` })));
    expect((await start('look')).body.choices.previews).toEqual(['shot 2', 'shot 3', 'shot 4']);
  });
  it('held-out clips are NOT training data: only as test clips, never in the trained list or the job\'s clips', async () => {
    const { body, job } = await start('look');
    const trained = body.clips.filter((c) => !c.test).map((c) => c.name);
    expect(trained).toHaveLength(21);
    for (const n of ['take2.mp4', 'take3.mp4', 'take4.mp4']) {
      expect(trained).not.toContain(n);
      expect(job.clips!.map((c) => c.name)).not.toContain(n);
    }
  });
  it('the filmstrip: row N\'s original = the job\'s stored tests[N-1] (by id), not the Nth held-out clip of today', async () => {
    const { job } = await start('music');
    const rows = previewRows({ previews: [] }, job.choices, job.tests);
    expect(rows.map((r) => [r.index, r.clipId, r.clipPath])).toEqual([2, 3, 4].map((i, k) => [k + 1, `id-${i}`, `u1/d1/clips/take${i}.mp4`]));
  });
});

describe('no test clips: Train still works, said plainly', () => {
  it('the Ready panel says "No previews: no test clips set aside" (never a silent no-preview run)', () => {
    const line = readiness([clip(1, { reviewed: false })], { preset: 'music', consent: false, podReady: true }).find((l) => l.id === 'holdout')!;
    expect(line.ok).toBe(true); // never blocks Train
    expect(line.text).toMatch(/^No previews: no test clips set aside/);
    expect(previewsFor('music', [])).toEqual([]);
  });
});
