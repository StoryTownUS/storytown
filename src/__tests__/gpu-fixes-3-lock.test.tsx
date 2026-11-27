// @vitest-environment jsdom
/* LOCK — gpu-fixes-3 (owner, second GPU rental 2026-11-15; LOCKS.md rows "DIALOGS ABOVE THE AD WINDOW",
   "SETUP = NO POD READS", "READY FOR VIDEO BEFORE THE TRAINING KIT", "SETUP RUNNING LONG").
   1. every ui dialog / sheet / confirm sits on the z-scale's --z-modal, above the AD window's --z-ad-window — the GPU tool
      window opened from the AD drawer's "LTX tools ▾" row is the proof;
   2. a pod still setting up is never asked its queue: "Jobs can start once it's ready.", no fetch;
   3. 'trainer' + ComfyUI answering = ready for VIDEO (machine set, "Ready for video" pill, two boot times recorded);
   4. setup past 2× its usual (video not ready) → "Setup is taking longer than usual (…)" in the menu + ONE amber Bell. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

vi.mock('@/lib/usageStore', () => ({ recordUsageEvent: vi.fn(), setGpuShareWords: vi.fn() }));
vi.mock('@/lib/providerStore', async (orig) => {
  const real = await orig<typeof import('@/lib/providerStore')>();
  let mem: import('@/lib/providerStore').UserProviderConfig = {};
  return { ...real, getProviderConfig: () => mem, saveProviderConfig: (c: typeof mem) => { mem = c; } };
});

import { GpuToolWindow, GPU_TOOL_WINDOW_EVENT } from '@/components/vpb/ltx/GpuToolWindow';
import { cloudGpuStatus, useCloudGpuStore, setupLongLine, VIDEO_READY_WORDS, type Rental } from '@/lib/cloud-gpu/cloud-gpu';
import { gpuPill } from '@/components/CloudGpuClock';
import { readGpuLine } from '@/lib/job-status/gpu-line';
import { ownRuns, SETTING_UP_WORDS } from '@/lib/job-status/gpu-runs';
import { SETUP_OVERRUN_FACTOR } from '@/lib/job-status/gpu-overrun';
import { getProviderConfig, saveProviderConfig, getComfyMachines } from '@/lib/providerStore';
import { useErrorLogStore } from '@/stores/error-log-store';

const read = (p: string) => readFileSync(p, 'utf8');
const zVar = (name: string) => Number(read('src/app/globals.css').match(new RegExp(`--${name}:\\s*(\\d+)`))?.[1]);
const URL0 = 'https://podabc123-8888.proxy.runpod.net';
const A100 = 'NVIDIA A100-SXM4-80GB';
const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
const rental = (min: number, o: Partial<Rental> = {}): Rental => ({ podId: 'podabc123', url: URL0, token: 'T'.repeat(64), gpu: A100, costPerHr: 2,
  maxHours: 3, profile: 'both', rentedAt: new Date(Date.now() - min * 60_000).toISOString(), phase: 'booting', detail: 'setting up — installing the trainer',
  minutesLeft: null, busyWith: [], idleSince: null, idleWarned: false, lastChecked: 0, ...o });
let calls: string[] = [];
// not vi.unstubAllGlobals: that would also drop the suite's in-memory localStorage (muybridge-autosave.setup.ts)
const realFetch = globalThis.fetch;
const setFetch = (f: unknown) => { globalThis.fetch = f as typeof fetch; };
const pod = (gate: unknown) => vi.fn(async (url: string) => {
  calls.push(url);
  if (url === '/api/cloud-gpu/status') return json({ ok: true, state: { exists: true, status: 'RUNNING' } });
  if (url.endsWith('/gate/status')) return json(gate);
  return json({ queue_running: [], queue_pending: [] });
});

beforeEach(() => {
  calls = []; localStorage.clear();
  useErrorLogStore.setState({ entries: [], unreadCount: 0 });
  saveProviderConfig({ comfyMachines: {}, comfyActive: 'local', comfyUrl: undefined, comfyToken: undefined });
});
afterEach(() => { globalThis.fetch = realFetch; useCloudGpuStore.setState({ rental: null, lastError: null }); });

describe('1 · a dialog opened from inside the AD window sits above it', () => {
  it('one z-scale: --z-modal > --z-ad-window; the AD window and every ui dialog primitive use the named layers', () => {
    expect(zVar('z-modal')).toBeGreaterThan(zVar('z-ad-window'));
    expect(read('src/components/assistant-director/AssistantDirectorOverlay.tsx')).toMatch(/zIndex: 'var\(--z-ad-window\)'/);
    for (const f of ['dialog', 'sheet', 'alert-dialog']) {
      const src = read(`src/components/ui/${f}.tsx`);
      expect(src, f).toMatch(/z-\(--z-modal\)/);
      expect(src, `${f}: no magic z number`).not.toMatch(/\bz-\d+\b/);
    }
  });
  it('"LTX tools ▾" row (the drawer\'s) → the GPU tool window renders on the --z-modal layer', async () => {
    const host = document.createElement('div'); document.body.appendChild(host);
    let root: Root;
    act(() => { root = createRoot(host); root.render(<GpuToolWindow />); });
    // the exact event openGpuToolWindow sends for a drawer row (LtxToolsButton runNextStep)
    await act(async () => { window.dispatchEvent(new CustomEvent(GPU_TOOL_WINDOW_EVENT, { detail: { toolId: 'gpu-upscale-x2', clipId: 'c1', takeId: 'v1' } })); });
    const win = document.querySelector('[data-gpu-tool-window]');
    expect(win, 'the window opened').not.toBeNull();
    expect(win!.className).toContain('z-(--z-modal)');
    act(() => root.unmount()); host.remove();
  });
});

describe('2 · setting up: the pod is never asked its queue', () => {
  it('"On your GPU" says jobs start once it is ready — no queue fetch, no timeout words', async () => {
    useCloudGpuStore.setState({ rental: rental(5) });
    saveProviderConfig({ ...getProviderConfig(), comfyActive: 'cloud', comfyUrl: URL0 });
    const f = pod({}); setFetch(f);
    const r = await readGpuLine();
    expect(r?.note).toBe(SETTING_UP_WORDS);
    expect(SETTING_UP_WORDS).toMatch(/Jobs can start once it.s ready\./);
    expect(r?.words.join(' ')).not.toMatch(/Could not ask|timed out/);
    expect(calls.some((u) => u.includes('/queue'))).toBe(false);
  });
  it('the job watcher skips its pod reads while setting up', () => {
    expect(read('src/lib/job-status/comfy-watch.ts')).toMatch(/if \(podSettingUp\(url\)\) return;[^\n]*\n\s*setStuckMinutes/);
  });
});

describe('3 · ready for video while the training kit installs', () => {
  it("gate 'trainer' + ComfyUI answering → ready for video, machine set, video-ready boot recorded; then all-ready recorded", async () => {
    useCloudGpuStore.setState({ rental: rental(20) });
    setFetch(pod({ phase: 'trainer', ok: true, live: { comfy: 'answering', running: 0, pending: 0, models: 'ready' } }));
    const r = (await cloudGpuStatus())!;
    expect(r.phase).toBe('ready');
    expect(r.kitInstalling).toBe(true);
    expect(r.idleSince, 'installing is not idle').toBeNull();
    expect(gpuPill(r)).toEqual({ kind: 'ok', word: 'Ready for video' });
    expect(VIDEO_READY_WORDS).toBe('Ready for video · training kit still installing');
    expect(getComfyMachines(getProviderConfig()).cloud?.url).toBe(URL0);
    expect(ownRuns().map((x) => x.recipe)).toEqual(['boot']);
    // later gate phases ('package' / 'check') keep it ready for video
    setFetch(pod({ phase: 'package', ok: true, live: { comfy: 'answering', running: 0, pending: 0 } }));
    expect((await cloudGpuStatus())!.phase).toBe('ready');
    setFetch(pod({ phase: 'ready', ok: true, live: { comfy: 'answering', running: 0, pending: 0 } }));
    const all = (await cloudGpuStatus())!;
    expect(all.kitInstalling).toBe(false);
    expect(ownRuns().map((x) => x.recipe)).toEqual(['boot', 'boot-all']);
  });
  it('an all-ready pod never flips back to "kit installing" (that would switch off the idle stop)', async () => {
    useCloudGpuStore.setState({ rental: rental(60, { phase: 'ready', kitInstalling: false, idleSince: Date.now() - 60_000 }) });
    setFetch(pod({ phase: 'unknown', ok: false, live: { comfy: 'answering', running: 0, pending: 0 } }));
    expect((await cloudGpuStatus())!.kitInstalling).toBeFalsy();
  });
  it("'trainer' + ComfyUI answering but models NOT confirmed (downloads may still run) stays setting up", async () => {
    useCloudGpuStore.setState({ rental: rental(20) });
    setFetch(pod({ phase: 'trainer', ok: true, live: { comfy: 'answering', running: 0, pending: 0 } }));
    expect((await cloudGpuStatus())!.phase).toBe('booting');
  });
  it("'trainer' with ComfyUI NOT answering stays setting up", async () => {
    useCloudGpuStore.setState({ rental: rental(20) });
    setFetch(pod({ phase: 'trainer', ok: true, live: { comfy: 'not answering', running: null, pending: null } }));
    expect((await cloudGpuStatus())!.phase).toBe('booting');
  });
  it('the smoke runs in the trainer phase when ComfyUI answers, and says the trainer is still installing', () => {
    const s = read('scripts/ltx-recipes/smoke.ts');
    expect(s).toMatch(/gate\.phase === 'trainer' && gate\.live\?\.comfy === 'answering' && gate\.live\?\.models === 'ready'/);
    expect(s).toMatch(/training kit is still installing/);
  });
});

describe('4 · setup running long', () => {
  it(`past ${SETUP_OVERRUN_FACTOR}× the usual (16 min) → the plain line + ONE amber Bell`, async () => {
    expect(setupLongLine(rental(20))).toBeNull();
    expect(setupLongLine(rental(32.5))).toBe('Setup is taking longer than usual (32 min, typical ~16 min) — still installing: installing the trainer');
    useCloudGpuStore.setState({ rental: rental(33) });
    setFetch(pod({ phase: 'trainer', ok: true, live: { comfy: 'not answering', running: null, pending: null } }));
    await cloudGpuStatus(); await cloudGpuStatus();
    const e = useErrorLogStore.getState().entries.filter((x) => /taking longer than usual/.test(x.message));
    expect(e).toHaveLength(1);
    expect(e[0].kind).toBe('warning');
    expect(read('src/components/CloudGpuClock.tsx')).toMatch(/setupLongLine\(rental\)!, tone: 'warn'/);
  });
});
