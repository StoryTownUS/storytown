// @vitest-environment jsdom
/* gpu-setup-steps (owner 2026-11-20: "if not, it's like having faith"): the cloud GPU's setup shows the pod's REAL steps
   (gate `steps`/`now`/`download`/`quiet_s`/`log_tail`, gpu-pod/progress.sh), "Last activity: N s ago", and a loud amber
   "No progress for 10 min — it may be stuck" with the log under Details and Stop right there. An old pod (no `steps`)
   keeps today's one line. Pod side: gpu-pod/gate/test_gate.py (g) + gpu-pod/test-boot-order.sh. */
import React from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

vi.mock('@/lib/usageStore', () => ({ recordUsageEvent: vi.fn(), setGpuShareWords: vi.fn() }));
vi.mock('@/lib/plans', async (orig) => ({ ...(await orig<typeof import('@/lib/plans')>()), planFor: () => ({ id: 'pro', name: 'Pro', features: new Proxy({}, { get: () => true }) }) }));

import {
  cloudGpuStatus, lastActivityLine, setupProgressPatch, setupStepLines, setupStuckLine, useCloudGpuStore, canRentGpu, type Rental,
} from '@/lib/cloud-gpu/cloud-gpu';
import RentGpuPanel from '@/components/settings/RentGpuPanel';

const T0 = 1_800_000_000; // pod clock, unix s
const STEPS = [
  { id: 'comfyui', label: 'Getting ComfyUI', state: 'done', started: T0, ended: T0 + 180 },
  { id: 'models', label: 'Downloading LTX models', state: 'running', started: T0 + 60, ended: null },
  { id: 'addons', label: 'Installing add-ons', state: 'running', started: T0 + 180, ended: null },
  { id: 'check', label: 'Checking everything works', state: 'pending', started: null, ended: null },
];
const GATE = { phase: 'setup', ok: true, steps: STEPS, now: 'Installing add-on 7 of 9: ComfyUI-KJNodes', quiet_s: 20,
  download: { done_gb: 12.4, total_gb: 61, files_done: 8, files_total: 58 }, log_tail: 'uv pip install …\nResolved 40 packages' };
const rental = (o: Partial<Rental> = {}): Rental => ({ podId: 'p1', url: 'https://p1-8888.proxy.runpod.net', token: 'T'.repeat(64), gpu: 'NVIDIA A100-SXM4-80GB',
  costPerHr: 2, maxHours: 3, profile: 'render', rentedAt: new Date(Date.now() - 20 * 60_000).toISOString(), phase: 'booting',
  detail: 'setting up — installing the GPU software', minutesLeft: 170, busyWith: [], idleSince: null, idleWarned: false, lastChecked: 0, ...o });
const realFetch = globalThis.fetch;
const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
const pod = (gate: unknown) => { globalThis.fetch = vi.fn(async (url: string) => url === '/api/cloud-gpu/status'
  ? json({ ok: true, state: { exists: true, status: 'RUNNING' } }) : url.endsWith('/gate/status') ? json(gate) : json({})) as unknown as typeof fetch; };
beforeEach(() => localStorage.clear());
afterEach(() => { globalThis.fetch = realFetch; useCloudGpuStore.setState({ rental: null, lastError: null }); });

describe('status parsing', () => {
  it('a new pod: steps, now, download, last activity (pod clock never compared to the browser clock)', () => {
    const p = setupProgressPatch(GATE, 1_000_000);
    expect(p.steps!.map((s) => `${s.id}=${s.state}`)).toEqual(['comfyui=done', 'models=running', 'addons=running', 'check=pending']);
    expect(p.stepNow).toBe(GATE.now);
    expect(p.download).toEqual(GATE.download);
    expect(p.lastOutputAt).toBe(1_000_000 - 20_000);
    expect(p.logTail).toBe(GATE.log_tail);
  });
  it('an old pod (no steps) or junk → nothing (it keeps the one line); bad rows are dropped, never crash', () => {
    expect(setupProgressPatch({ phase: 'setup', ok: true })).toEqual({});
    expect(setupProgressPatch({ steps: 'x' })).toEqual({});
    expect(setupProgressPatch({ steps: [null, { id: 1 }, { id: 'a', label: 'A', state: 'weird' }] })).toEqual({});
    expect(setupProgressPatch({ steps: STEPS, download: { done_gb: 'x' } }).download).toBeUndefined();
  });
  it('lines: ✓ done with minutes · ● running with now / GB · ○ pending · ✗ failed', () => {
    const r = setupProgressPatch(GATE);
    expect(setupStepLines(r, (T0 + 600) * 1000)).toEqual([
      '✓ Getting ComfyUI · 3 min',
      '● Downloading LTX models · 12.4 of 61 GB · 8 of 58 files · 9 min so far',
      '● Installing add-ons · Installing add-on 7 of 9: ComfyUI-KJNodes · 7 min so far',
      '○ Checking everything works',
    ]);
    expect(setupStepLines({ steps: [{ id: 'trainer', label: 'Installing the trainer', state: 'failed', started: T0, ended: T0 + 120 }] }))
      .toEqual(['✗ Installing the trainer · failed after 2 min']);
  });
});

describe('the stuck rule', () => {
  it('"Last activity: 20 s ago"; quiet < 10 min → no alarm; ≥ 10 min → loud amber line; old pod / not booting → never', () => {
    const now = Date.now();
    expect(lastActivityLine({ lastOutputAt: now - 20_000 }, now)).toBe('Last activity: 20 s ago');
    expect(lastActivityLine({ lastOutputAt: now - 12 * 60_000 }, now)).toBe('Last activity: 12 min ago');
    expect(setupStuckLine({ phase: 'booting', lastOutputAt: now - 9 * 60_000 }, now)).toBeNull();
    expect(setupStuckLine({ phase: 'booting', lastOutputAt: now - 10 * 60_000 }, now)).toBe('No progress for 10 min — it may be stuck');
    expect(setupStuckLine({ phase: 'booting' }, now)).toBeNull();
    expect(setupStuckLine({ phase: 'ready', lastOutputAt: now - 60 * 60_000 }, now)).toBeNull();
  });
});

describe('cloudGpuStatus + the rental card', () => {
  it('a new pod: the detail names the running step in the pod\'s words; an old pod keeps today\'s line', async () => {
    useCloudGpuStore.setState({ rental: rental() });
    pod(GATE);
    const r = (await cloudGpuStatus())!;
    expect(r.detail).toBe('setting up — Installing add-ons: Installing add-on 7 of 9: ComfyUI-KJNodes');
    expect(r.steps).toHaveLength(4);
    useCloudGpuStore.setState({ rental: rental() });
    pod({ phase: 'setup', ok: true });
    const old = (await cloudGpuStatus())!;
    expect(old.detail).toBe('setting up — installing the GPU software');
    expect(old.steps).toBeUndefined();
  });

  const render = () => {
    const el = document.createElement('div');
    act(() => { createRoot(el).render(<RentGpuPanel config={{}} onChange={() => {}} />); });
    return el;
  };
  it('the card shows the step list + last activity; quiet 12 min → the amber alarm with the log under Details and Stop', () => {
    expect(canRentGpu()).toBe(true);
    const p = setupProgressPatch(GATE);
    useCloudGpuStore.setState({ rental: rental({ ...p }) });
    let el = render();
    expect(el.querySelector('[data-testid="gpu-setup-steps"]')!.textContent).toContain('● Downloading LTX models · 12.4 of 61 GB');
    expect(el.querySelector('[data-testid="gpu-last-activity"]')!.textContent).toMatch(/^Last activity: \d+ s ago$/);
    expect(el.querySelector('[data-testid="gpu-setup-stuck"]')).toBeNull();
    useCloudGpuStore.setState({ rental: rental({ ...p, lastOutputAt: Date.now() - 12 * 60_000 }) });
    el = render();
    const stuck = el.querySelector('[data-testid="gpu-setup-stuck"]')!;
    expect(stuck.textContent).toContain('No progress for 12 min — it may be stuck');
    expect(stuck.querySelector('details:not([open]) pre')!.textContent).toContain('Resolved 40 packages');
    expect([...el.querySelectorAll('button')].some((b) => b.textContent === 'Stop the GPU' && !b.disabled)).toBe(true);
  });
  it('the TRAINING GPU shows the same block, with the train profile\'s own steps (boot.sh PROFILE=train)', () => {
    const plan = readFileSync('gpu-pod/boot.sh', 'utf8').match(/train\)\s+_progress plan ([^;]+);;/)![1];
    const steps = [...plan.matchAll(/"(\w+)\|([^"]+)"/g)].map(([, id, label], i) => ({ id, label, state: i ? 'pending' : 'running', started: i ? null : Date.now() / 1000 - 60, ended: null }));
    expect(steps.map((x) => x.id)).toEqual(['models', 'trainer', 'check']);
    const p = setupProgressPatch({ ...GATE, steps, quiet_s: 11 * 60 });
    useCloudGpuStore.setState({ rental: null, training: rental({ podId: 'train1', profile: 'train', ...p }) });
    const card = render().querySelector('[data-testid="gpu-setup-steps"]')!.closest('div')!;
    expect(card.querySelector('[data-testid="gpu-setup-steps"]')!.textContent).toContain('○ Installing the trainer');
    expect(card.querySelector('[data-testid="gpu-setup-steps"]')!.textContent).not.toContain('ComfyUI');
    expect(card.querySelector('[data-testid="gpu-last-activity"]')!.textContent).toBe('Last activity: 11 min ago');
    expect(card.querySelector('[data-testid="gpu-setup-stuck"]')!.textContent).toContain('No progress for 11 min');
    expect([...card.querySelectorAll('button')].some((b) => b.textContent === 'Stop the training GPU')).toBe(true);
    useCloudGpuStore.setState({ training: null });
  });
  it('an old pod: the one line, no list, no crash', () => {
    useCloudGpuStore.setState({ rental: rental() });
    const el = render();
    expect(el.querySelector('[data-testid="gpu-setup-steps"]')).toBeNull();
    expect(el.textContent).toContain('setting up — installing the GPU software');
  });
});
