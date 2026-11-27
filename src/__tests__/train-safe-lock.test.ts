// LONG TRAININGS ARE SAFE + VISIBLE (owner 2026-11-19) — LOCKS.md rows: resume = Lightricks load_checkpoint and the
// resume set leaves the pod every save · never start a training the rental lifetime kills · one training line reader.
// Pod side: gpu-pod/gate/test_train_api.py (resume-upload, continue) + gpu-pod/train/test_make_config.py (Lightricks' checker).
import { readFileSync } from 'fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/training/training-storage', () => ({
  uploadClip: vi.fn(async () => 'u1/d1/clips/x.mp4'),
  clipDownloadUrls: vi.fn(async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://store.example/${p}?sig`]))),
  versionUploadUrl: vi.fn(async (_d: string, step: number) => ({ path: `u1/d1/versions/step_${step}.safetensors`, url: `https://store.example/up/${step}` })),
  resumeUploadUrls: vi.fn(async (_d: string, step: number) => {
    const files = ['weights.safetensors', 'state.pt', 'metadata.json'];
    return { paths: Object.fromEntries(files.map((f) => [f, `u1/d1/resume/step_${step}/${f}`])),
      urls: Object.fromEntries(files.map((f) => [f, `https://store.example/up/resume/${step}/${f}`])) };
  }),
  removeStored: vi.fn(async () => undefined),
  storedSize: vi.fn(async () => 1000),
}));
vi.mock('@/lib/providerStore', async (orig) => ({
  ...(await orig<typeof import('@/lib/providerStore')>()),
  getProviderConfig: () => ({ comfyMachines: { cloud: { url: 'https://pod-8888.proxy.runpod.net', token: 't'.repeat(40) } } }),
}));

import { DEFAULT_SEC_PER_STEP, fitCheck, pauseWarning, runEstimate, trainingLine } from '@/lib/training/training-time';
import { trainingLines } from '@/lib/training/training-report';
import type { TrainStatus } from '@/lib/training/training-gate';
import { useTrainingStore, canContinue, type StudioClip, type TrainJob } from '@/stores/training-store';
import { setPersonaAccount } from '@/lib/assistant-director/ad-persona-switch';
import { useCloudGpuStore } from '@/lib/cloud-gpu/cloud-gpu';
import { useErrorLogStore } from '@/stores/error-log-store';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import * as storage from '@/lib/training/training-storage';

const read = (f: string) => readFileSync(f, 'utf8');
const st = (o: Partial<TrainStatus> = {}): TrainStatus => ({ jobId: 'job-1', phase: 'training', step: 800, total: 2000, metrics: { loss: 0.123 },
  s_per_step: 74.9, wall_s_per_step: 5, previews: [], checkpoints: [750], resumable: [750], error: null, started: 0, ...o });
const POD = 'https://pod-8888.proxy.runpod.net';

describe('2. the hours check (pure)', () => {
  it('a run that does not fit says so plainly and offers Add N hours', () => {
    const est = runEstimate({ steps: 2000, measured: null });
    expect(est).toEqual({ minutes: Math.ceil(20 + (2000 * DEFAULT_SEC_PER_STEP) / 60), measured: false });
    const f = fitCheck(est.minutes, 120, est.measured);
    expect(f.fits).toBe(false);
    if (!f.fits) {
      expect(f.addHours).toBe(Math.ceil((est.minutes + 10 - 120) / 60));
      expect(f.line).toMatch(/unknown — the first run measures it/);
      expect(f.line).toMatch(/stops itself in 2 h\. Add \d+ hours first/);
    }
    expect(fitCheck(100, null, true).fits).toBe(true); // no time limit on the GPU
    expect(fitCheck(100, 110, true).fits).toBe(true); // exactly the 10-min room
    expect(fitCheck(101, 110, true).fits).toBe(false);
  });
  it('a continued run counts only the steps left; measured numbers replace the default', () => {
    expect(runEstimate({ steps: 2000, fromStep: 1250, measured: { secPerStep: 6, prepMin: 4 } }).minutes).toBe(Math.ceil(4 + (750 * 6) / 60));
  });
  it('while training: GPU time < next save + 10 min → the owner\'s words, said with the last saved step', () => {
    // step 800, save every 250 → next save 1000 = 200 steps × 5 s = 16.7 min; 25 min left < 26.7
    const w = pauseWarning(st({ checkpoints: [250, 500, 750] }), 25, 250, 1000);
    expect(w?.line).toBe('The GPU stops in 25 min — add 2 hours or the training pauses at step 750 (you can continue later).');
    expect(pauseWarning(st(), 60, 250, 1000)).toBeNull();
    expect(pauseWarning(st(), null, 250, 1000)).toBeNull();
  });
});

describe('3. THE training line (one reader: top bar + AD)', () => {
  it('"Training 1:12 · step 800 of 2,000 · about 1 h 40 left" — only while it runs', () => {
    const now = 1_000_000_000;
    const job = { startedAt: now - 72 * 60_000, status: st({ wall_s_per_step: 5 }) };
    expect(trainingLine(job, now)).toBe('Training 1:12 · step 800 of 2,000 · about 1 h 40 left');
    expect(trainingLine({ ...job, status: st({ step: 1700 }) }, now)).toBe('Training 1:12 · step 1,700 of 2,000 · about 25 min left');
    expect(trainingLine({ ...job, status: st({ phase: 'preprocessing', total: null }) }, now)).toBe('Training 1:12 · preparing clips');
    expect(trainingLine({ ...job, status: st({ phase: 'done' }) }, now)).toBeNull();
    expect(trainingLine({ ...job, ended: 'paused' }, now)).toBeNull();
    expect(trainingLine(null)).toBeNull();
  });
  it('the AD report carries the SAME line; the top bar renders it; no prices', () => {
    const job = { jobId: 'job-1', startedAt: Date.now() - 60_000, status: st(), published: {}, publishErrors: {}, resume: { step: 750 } };
    const lines = trainingLines({ target: { kind: 'look', entityId: 'e1', name: 'Rain' }, clips: [], choices: { preset: 'look', trigger: 'RAIN' },
      consent: false, podReady: true, paid: true, job, kept: [] });
    expect(lines).toContain(`  Top bar: ● ${trainingLine(job)}`);
    const clock = read('src/components/TrainingClock.tsx');
    expect(clock).toMatch(/trainingLine\(job\)/);
    expect(clock).toMatch(/from '@\/components\/ui\/dropdown-menu'/);
    expect(clock).toMatch(/askConfirm\(/);
    expect(clock).not.toMatch(/\$\{?[\d.]*\s*\/\s*h|costPerHr|billed|window\.confirm/);
  });
  it('sits right after the GPU clock — LEFT with the page items, before the fixed icon row', () => {
    const h = read('src/components/AppHeader.tsx');
    const at = (s: string) => h.indexOf(s);
    expect(at('<TrainingClock />')).toBeGreaterThan(at('<CloudGpuClock />'));
    expect(at('<TrainingClock />')).toBeLessThan(at('<FilmTopMenu />'));
    expect(at('<TrainingClock />')).toBeLessThan(at('<AssistantDirectorBar />'));
    expect(h.match(/<TrainingClock \/>/g)).toHaveLength(1);
  });
});

// ── the store: start / refresh / continue against a fake pod ──
const clip = (i: number): StudioClip => ({ id: `c${i}`, name: `take${i}.mp4`, scene: 'S', seconds: 6, hasVoice: true, people: 1, caption: 'rain, a street',
  captionBy: 'person', reviewed: true, leftOut: false, heldOut: false, uploaded: true, storagePath: `u1/d1/clips/take${i}.mp4` });
const calls: { path: string; method: string; body?: Record<string, unknown> }[] = [];
let status: Partial<TrainStatus> = {};
let minutesLeft: number | null = null;
let down = false;

beforeEach(() => {
  calls.length = 0;
  status = {};
  minutesLeft = null;
  down = false;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (down) throw new TypeError('Failed to fetch');
    const u = new URL(url);
    calls.push({ path: u.pathname, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
    if (u.pathname === '/gate/status') return json({ minutes_left: minutesLeft });
    if (u.pathname === '/gate/train' && init?.method === 'POST') return json({ jobId: 'job-2' }, 201);
    if (/^\/gate\/train\/job-\d$/.test(u.pathname)) return json(st({ checkpoints: [], resumable: [], ...status }));
    if (u.pathname.endsWith('/resume-upload')) return json({ uploaded: true });
    if (u.pathname.endsWith('/publish')) return json({ bytes: 1000 });
    return json({ error: 'no' }, 404);
  }));
  useTrainingStore.setState({ target: { kind: 'look', entityId: 'e1', name: 'Rain' }, datasetId: 'd1', consent: true, job: null, measured: null,
    clips: Array.from({ length: 25 }, (_, i) => clip(i)), choices: { preset: 'look', trigger: 'RAIN' }, kept: {} });
  // gpu split (2026-11-20): training runs on the TRAINING rental (connectedPod), ready at POD
  useCloudGpuStore.setState({ rental: null, training: { podId: 'pod', url: POD, token: 't'.repeat(40), gpu: 'NVIDIA A100-SXM4-80GB', costPerHr: 2, maxHours: 3,
    profile: 'train', rentedAt: new Date().toISOString(), phase: 'ready', detail: 'ready to train', minutesLeft: null, busyWith: [], idleSince: null, idleWarned: false, lastChecked: 0 } });
  useErrorLogStore.setState({ entries: [] } as never);
  setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });
});
afterEach(() => vi.unstubAllGlobals());

const record = (o: Partial<TrainJob> = {}): TrainJob => ({ jobId: 'job-1', datasetId: 'd1', startedAt: Date.now() - 3600_000, published: {}, publishErrors: {},
  choices: { preset: 'look', trigger: 'RAIN' }, clips: [{ name: 'take1.mp4', path: 'u1/d1/clips/take1.mp4', caption: 'rain' }], podUrl: POD, rented: true,
  status: st({ jobId: 'job-1' }), ...o });
const bellLines = () => (useErrorLogStore.getState() as unknown as { entries: { message: string }[] }).entries.map((e) => e.message);

describe('2. never start a training the rental lifetime kills', () => {
  it('Train refuses with Add N hours when the GPU stops too soon — nothing reaches /gate/train', async () => {
    minutesLeft = 30;
    const e = await useTrainingStore.getState().start().catch((x) => x);
    expect(e.kind).toBe('too-long');
    expect(e.addHours).toBeGreaterThan(0);
    expect(e.message).toMatch(/GPU stops itself in 30 min/);
    expect(calls.some((c) => c.path === '/gate/train')).toBe(false);
    minutesLeft = 24 * 60;
    expect(await useTrainingStore.getState().start()).toBe('job-2');
  });
  it('the AD door is the same action: the refusal is the plain words', async () => {
    minutesLeft = 30;
    const r = await getADTool('startTraining')!.run({});
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Add \d+ hours? first/);
  });
});

describe('1. resume: the newest resume set leaves the GPU every save; Continue = Lightricks load_checkpoint', () => {
  it('refresh uploads the newest resumable step, reads all three back, deletes the older set', async () => {
    const old = { step: 250, paths: { 'weights.safetensors': 'o/w', 'state.pt': 'o/s', 'metadata.json': 'o/m' }, bytes: 3 };
    useTrainingStore.setState({ job: record({ resume: old }) });
    status = { jobId: 'job-1', checkpoints: [250, 500], resumable: [250, 500] };
    await useTrainingStore.getState().refresh();
    const up = calls.find((c) => c.path === '/gate/train/job-1/resume-upload')!;
    expect(up.body!.step).toBe(500);
    expect(Object.keys(up.body!.urls as object).sort()).toEqual(['metadata.json', 'state.pt', 'weights.safetensors']);
    expect(useTrainingStore.getState().job!.resume).toMatchObject({ step: 500, bytes: 3000 });
    expect(storage.removeStored).toHaveBeenCalledWith(['o/w', 'o/s', 'o/m']);
  });
  it('a resume file missing in storage is NOT counted (loud, the older set stays)', async () => {
    useTrainingStore.setState({ job: record() });
    status = { jobId: 'job-1', checkpoints: [500], resumable: [500] };
    vi.mocked(storage.storedSize).mockResolvedValueOnce(1000).mockResolvedValueOnce(1000).mockResolvedValueOnce(null); // version · weights · state.pt
    await useTrainingStore.getState().refresh();
    expect(useTrainingStore.getState().job!.resume).toBeUndefined();
    expect(useTrainingStore.getState().job!.resumeError).toMatch(/state\.pt is not in storage/);
  });
  it('the GPU went away → paused, said ONCE (Bell), and "Continue from step N" is offered after a reload', async () => {
    const resume = { step: 1250, paths: { 'weights.safetensors': 'r/w', 'state.pt': 'r/s', 'metadata.json': 'r/m' }, bytes: 3 };
    useTrainingStore.setState({ job: record({ resume }) });
    useCloudGpuStore.setState({ training: null }); // the app's training rental is gone
    down = true;
    await expect(useTrainingStore.getState().refresh()).rejects.toThrow();
    await expect(useTrainingStore.getState().refresh()).rejects.toThrow();
    expect(useTrainingStore.getState().job!.ended).toBe('paused');
    expect(bellLines().filter((l) => l.includes('Training paused at step 1,250'))).toHaveLength(1);
    expect(canContinue(useTrainingStore.getState().job)).toBe(true);
    // the run record is in the persisted part of the store (a reload / a new day keeps it)
    expect(read('src/stores/training-store.ts')).toMatch(/partialize: \(s\) => \(\{[^}]*job: s\.job/);
  });
  it('Continue re-sends the SAME settings + clips with the resume set; steps stay the total', async () => {
    const resume = { step: 1250, paths: { 'weights.safetensors': 'r/w', 'state.pt': 'r/s', 'metadata.json': 'r/m' }, bytes: 3 };
    useTrainingStore.setState({ job: record({ resume, ended: 'paused' }) });
    useTrainingStore.setState({ choices: { preset: 'look', trigger: 'RAIN', rank: 64 } });
    const e = await useTrainingStore.getState().continueTraining().catch((x) => x);
    expect(e.kind).toBe('settings-changed');
    expect(calls.some((c) => c.path === '/gate/train')).toBe(false);
    useTrainingStore.setState({ choices: { preset: 'look', trigger: 'RAIN' } });
    const r = await getADTool('continueTraining')!.run({}); // the AD door = the same action
    expect(r.ok, r.message).toBe(true);
    const sent = calls.find((c) => c.path === '/gate/train')!.body!;
    expect(sent.choices).toEqual({ preset: 'look', trigger: 'RAIN' });
    expect(sent.resume).toEqual({ step: 1250, files: { 'weights.safetensors': 'https://store.example/r/w?sig', 'state.pt': 'https://store.example/r/s?sig',
      'metadata.json': 'https://store.example/r/m?sig' } });
    expect((sent.clips as { name: string }[]).map((c) => c.name)).toEqual(['take1.mp4']);
    expect(useTrainingStore.getState().job).toMatchObject({ jobId: 'job-2', continuedFrom: 1250, resume });
    expect((await CONFIRMS.continueTraining({}, r, { changes: [] })).ok).toBe(true);
  });
  it('Continue checks the hours too (only the steps left)', async () => {
    const resume = { step: 1900, paths: { 'weights.safetensors': 'r/w', 'state.pt': 'r/s', 'metadata.json': 'r/m' }, bytes: 3 };
    useTrainingStore.setState({ job: record({ resume, ended: 'paused' }) });
    minutesLeft = 20 + 10 + Math.ceil((100 * DEFAULT_SEC_PER_STEP) / 60); // exactly enough for 100 steps left
    expect(await useTrainingStore.getState().continueTraining()).toBe('job-2');
  });
  it('the pod follows Lightricks (source comments + the settings lock)', () => {
    const mc = read('gpu-pod/train/make_config.py');
    expect(mc).toMatch(/"save_training_state": "minimal"/);
    expect(mc).toMatch(/"load_checkpoint": str\(job_dir \/ c\["resume"\]\)/);
    expect(mc).toMatch(/github\.com\/Lightricks\/LTX-2\/blob\/main\/packages\/ltx-trainer\/docs\/training-guide\.md#resume-training/);
    expect(read('gpu-pod/train/run_train.py')).toMatch(/did not continue from step/);
    expect(read('gpu-pod/gate/train_api.py')).toMatch(/\/resume-upload/);
  });
});

describe('4. credits', () => {
  it('REFERENCES.md lists Lightricks (Apache-2.0) and Ostris AI Toolkit (MIT) with links', () => {
    const r = read('docs/training/REFERENCES.md');
    expect(r).toMatch(/github\.com\/Lightricks\/LTX-2/);
    expect(r).toMatch(/Apache-2\.0/);
    expect(r).toMatch(/github\.com\/ostris\/ai-toolkit/);
    expect(r).toMatch(/MIT/);
  });
  it('Settings → Training says it plainly at the bottom, with both links', () => {
    const t = read('src/components/settings/TrainingTab.tsx');
    expect(t).toMatch(/Training runs Lightricks’ LTX Trainer\. Studio ideas from Ostris AI Toolkit\./);
    expect(t).toMatch(/href="https:\/\/github\.com\/Lightricks\/LTX-2\/tree\/main\/packages\/ltx-trainer"/);
    expect(t).toMatch(/href="https:\/\/github\.com\/ostris\/ai-toolkit"/);
  });
});
