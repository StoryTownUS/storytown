// @vitest-environment jsdom
/* gpu-stop-honest (owner 2026-11-21): a rented A100 was auto-stopped at a fixed 90 min while still installing the
   trainer (52 min in that step), and its setup log died with the pod. Now:
   1. the setup stop rule is ACTIVITY, not a clock — quiet ≥ 30 min, or past the 180 min safety cap (amber stays at 10);
   2. before any auto-stop the pod's last word (step · now · last activity · log tail) is in the rental's record, and
      the Usage row + Bell say "it was at: <step> · last activity N min ago" with the lines under Details;
   3. the line names the rule that stopped it and the money billed. */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const usage = vi.hoisted(() => vi.fn());
const bell = vi.hoisted(() => vi.fn());
vi.mock('@/lib/usageStore', () => ({ recordUsageEvent: usage, setGpuShareWords: vi.fn() }));
vi.mock('@/stores/error-log-store', async (orig) => ({ ...(await orig<Record<string, unknown>>()), bell, sayInADChat: vi.fn() }));

import {
  cloudGpuStatus, gpuEndLine, announceGpuEnd, setupStopRule, setupStuckLine, stopCloudGpu, useCloudGpuStore,
  SETUP_QUIET_STOP_MIN, SETUP_CAP_MIN, SETUP_QUIET_MIN, type Rental,
} from '@/lib/cloud-gpu/cloud-gpu';

const MIN = 60_000;
const NOW = Date.parse('2026-11-21T12:00:00Z');
const STEPS = [
  { id: 'setup', label: 'Installing the GPU software', state: 'done', started: 1, ended: 2 },
  { id: 'trainer', label: 'Installing the trainer', state: 'running', started: 2, ended: null },
];
const rental = (o: Partial<Rental> = {}): Rental => ({ podId: 'p1', url: 'https://p1-8888.proxy.runpod.net', token: 'T', gpu: 'NVIDIA A100-SXM4-80GB',
  costPerHr: 2, maxHours: 3, profile: 'train', rentedAt: new Date(NOW - 100 * MIN).toISOString(), phase: 'booting', detail: 'setting up',
  minutesLeft: 80, busyWith: [], idleSince: null, idleWarned: false, lastChecked: 0, ...o });
const realFetch = globalThis.fetch;
const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
const pod = (gate: unknown) => { globalThis.fetch = vi.fn(async (url: string) => url === '/api/cloud-gpu/status'
  ? json({ ok: true, state: { exists: true } }) : url === '/api/cloud-gpu/stop' ? json({ ok: true, gone: true })
  : url.endsWith('/gate/status') ? json(gate) : json({})) as unknown as typeof fetch; };
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); usage.mockClear(); bell.mockClear(); });
afterEach(() => { vi.useRealTimers(); globalThis.fetch = realFetch; useCloudGpuStore.setState({ rental: null, training: null }); });

describe('THE setup stop rule: activity, not a clock', () => {
  it('a busy setup at 100 min keeps going (the old 90 min killed it); quiet 30 min stops it; 180 min is the cap', () => {
    expect(SETUP_QUIET_STOP_MIN).toBe(30); expect(SETUP_CAP_MIN).toBe(180); expect(SETUP_QUIET_MIN).toBe(10);
    expect(setupStopRule(rental({ lastOutputAt: NOW - 1 * MIN }))).toBeNull();
    expect(setupStopRule(rental({ lastOutputAt: NOW - 29 * MIN }))).toBeNull();
    expect(setupStuckLine(rental({ lastOutputAt: NOW - 12 * MIN }))).toMatch(/may be stuck/); // amber at 10, no stop
    expect(setupStopRule(rental({ lastOutputAt: NOW - 30 * MIN }))).toBe('quiet');
    expect(setupStopRule(rental({ rentedAt: new Date(NOW - 180 * MIN).toISOString(), lastOutputAt: NOW }))).toBe('cap');
    expect(setupStopRule(rental({ rentedAt: new Date(NOW - 31 * MIN).toISOString() }))).toBe('quiet'); // never said a word
    expect(setupStopRule(rental({ phase: 'ready', lastOutputAt: NOW - 99 * MIN }))).toBeNull();
  });
  it('the old fixed limit is gone from the app and the CLI', () => {
    expect(readFileSync('src/lib/cloud-gpu/cloud-gpu.ts', 'utf8')).not.toMatch(/BOOT_TIMEOUT_MIN/);
    const cli = readFileSync('gpu-pod/run/gpu-run.ts', 'utf8');
    expect(cli).not.toMatch(/BOOT_TIMEOUT_MIN/);
    expect(cli).toMatch(/SETUP_QUIET_STOP_MIN = 30/); expect(cli).toMatch(/SETUP_CAP_MIN = 180/);
  });
});

describe('the stop keeps the pod\'s last word and says it', () => {
  const gate = (quietMin: number) => ({ phase: 'trainer', ok: true, steps: STEPS, now: 'uv sync', quiet_s: quietMin * 60, log_tail: 'Resolved 212 packages\nBuilding flash-attn' });
  it('working at 100 min → still booting; quiet 31 min → failed by the no-activity rule, snapshot kept', async () => {
    useCloudGpuStore.setState({ training: rental() });
    pod(gate(2));
    expect((await cloudGpuStatus('training'))!.phase).toBe('booting');
    pod(gate(31));
    const r = (await cloudGpuStatus('training'))!;
    expect(r.phase).toBe('failed');
    expect(r.failStep).toBe('quiet');
    expect(r.logTail).toContain('Building flash-attn');
    const line = gpuEndLine('setup-failed', r);
    expect(line).toContain('no new setup output for 30 min (the no-activity rule)');
    expect(line).toContain('it was at: Installing the trainer: uv sync · last activity 31 min ago');
    expect(line).toContain('billed ≈ $3.33'); // $2/h × 100 min
    // the Usage row carries the same line; the Bell has the steps + log under Details
    await stopCloudGpu('training', line);
    expect(usage.mock.calls.at(-1)![0]).toMatchObject({ task: 'cloud-gpu', success: false, error: line });
    announceGpuEnd('setup-failed', r);
    const [said, kind, details] = bell.mock.calls.at(-1)!;
    expect(said).toBe(line); expect(kind).toBe('error');
    expect(details).toContain('● Installing the trainer'); expect(details).toContain('Building flash-attn');
  });
  it('the cap names itself; an idle stop also says the last activity', () => {
    const capped = rental({ phase: 'failed', failStep: 'cap', steps: STEPS as Rental['steps'], stepNow: 'uv sync', lastOutputAt: NOW - 1 * MIN });
    expect(gpuEndLine('setup-failed', capped)).toMatch(/passed the 180 min safety cap \(it was at: Installing the trainer: uv sync · last activity 60 s ago\)/);
    const idle = rental({ phase: 'ready', idleSince: NOW - 40 * MIN, lastOutputAt: NOW - 41 * MIN });
    expect(gpuEndLine('idle', idle)).toMatch(/idle for 40 min \(last activity 41 min ago\) — it's stopped \(checked: gone\), billed ≈ \$/);
  });
});
